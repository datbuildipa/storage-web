import { describe, expect, it } from 'vitest';
import { dbService } from '@/services/db.service';
import { vaultService } from '@/services/vault.service';
import {
  assertSafePublicUrlForShortener,
  buildExternalDownloadPageUrl,
} from '@/services/shortlink.service';
import type { StorageFileItem } from '@/types/storage';

describe('Web Crypto AES-256-GCM + PBKDF2 Encrypted Vault (Section 18)', () => {
  const sampleSecretToken = 'SAMPLE_SECRET_PAT_VALUE_FOR_VAULT_TEST';
  const sampleShortApiKey = 'SAMPLE_SHORTIO_API_KEY_12345';

  it('encrypts secrets in IndexedDB with zero plaintext leakage, unlocks with password, and rejects wrong password', async () => {
    await vaultService.deleteVault();
    expect(await vaultService.hasSavedVault()).toBe(false);

    // Use lower iteration count in unit test for fast jsdom WebCrypto execution
    await vaultService.encryptAndSaveVault({
      masterPassword: 'CorrectHorseBatteryStaple!',
      secrets: {
        githubToken: sampleSecretToken,
        shortLinkApiKeys: { shortio: sampleShortApiKey },
      },
      accountLoginHint: 'alice',
      iterations: 10_000,
    });

    const rawRecord = await dbService.getEncryptedVault();
    expect(rawRecord).toBeDefined();
    expect(rawRecord?.cipher).toBe('AES-256-GCM');
    expect(rawRecord?.kdf).toBe('PBKDF2-SHA256');

    // Verify ZERO plaintext secret or password exists anywhere in the serialized IndexedDB record
    const serialized = JSON.stringify(rawRecord);
    expect(serialized).not.toContain(sampleSecretToken);
    expect(serialized).not.toContain(sampleShortApiKey);
    expect(serialized).not.toContain('CorrectHorseBatteryStaple!');

    // Wrong password must fail GCM authentication tag verification
    await expect(
      vaultService.unlockVault('WrongPassword123')
    ).rejects.toThrow();

    // Correct password restores exact secrets into memory
    const unlocked = await vaultService.unlockVault(
      'CorrectHorseBatteryStaple!'
    );
    expect(unlocked.githubToken).toBe(sampleSecretToken);
    expect(unlocked.shortLinkApiKeys.shortio).toBe(sampleShortApiKey);
  });

  it('rotates master password with new random salt/IV and invalidates old password', async () => {
    const before = await dbService.getEncryptedVault();
    await vaultService.changeMasterPassword({
      currentPassword: 'CorrectHorseBatteryStaple!',
      newPassword: 'BrandNewVaultPassword99!',
    });

    const after = await dbService.getEncryptedVault();
    expect(after?.saltBase64).not.toBe(before?.saltBase64);
    expect(after?.ivBase64).not.toBe(before?.ivBase64);

    await expect(
      vaultService.unlockVault('CorrectHorseBatteryStaple!')
    ).rejects.toThrow();

    const unlocked = await vaultService.unlockVault('BrandNewVaultPassword99!');
    expect(unlocked.githubToken).toBe(sampleSecretToken);
  });
});

describe('Short Link Service Security Guardrails (Sections 19-21)', () => {
  const mockPublicFile: StorageFileItem = {
    id: 'pub-1',
    originalName: 'guide.pdf',
    assetName: 'guide.pdf',
    size: 2048,
    mimeType: 'application/pdf',
    visibility: 'public',
    repository: 'alice/storage-public',
    releaseId: 1,
    releaseTag: 'storage-2026-12-001',
    assetId: 777,
    publicDownloadUrl:
      'https://github.com/alice/storage-public/releases/download/storage-2026-12-001/guide.pdf',
    apiAssetUrl:
      'https://api.github.com/repos/alice/storage-public/releases/assets/777',
    folderPath: '/',
    createdAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    isFavorite: false,
    checksum: null,
    downloadCount: 5,
  };

  it('blocks Private files from ever being sent to external shorteners', () => {
    expect(() =>
      assertSafePublicUrlForShortener('https://example.com/file.pdf', {
        visibility: 'private',
        originalName: 'private.pdf',
      })
    ).toThrow(/Private/i);
  });

  it('blocks URLs containing tokens or embedded credentials', () => {
    expect(() =>
      assertSafePublicUrlForShortener(
        'https://example.com/download?access_token=secret123',
        mockPublicFile
      )
    ).toThrow();

    expect(() =>
      assertSafePublicUrlForShortener(
        'https://user:secret@example.com/download',
        mockPublicFile
      )
    ).toThrow();
  });

  it('generates clean External Public Download Page URLs without tokens or admin data', () => {
    const landingUrl = buildExternalDownloadPageUrl(mockPublicFile);
    expect(landingUrl).toContain('/share?r=alice%2Fstorage-public&a=777');
    expect(landingUrl).not.toContain('token');
  });
});
