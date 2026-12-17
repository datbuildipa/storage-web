import {
  VAULT_IV_BYTES,
  VAULT_PBKDF2_ITERATIONS,
  VAULT_SALT_BYTES,
} from '@/config/constants';
import { dbService } from '@/services/db.service';
import type {
  EncryptedVaultRecord,
  VaultSecretsPayload,
} from '@/types/storage';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesGcmKey(
  masterPassword: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  if (!masterPassword || masterPassword.length < 6) {
    throw new Error('Master password must be at least 6 characters.');
  }
  const enc = new TextEncoder();
  const rawPass = enc.encode(masterPassword);
  const passBuf = new ArrayBuffer(rawPass.byteLength);
  new Uint8Array(passBuf).set(rawPass);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    passBuf,
    'PBKDF2',
    false, // non-exportable
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false, // non-exportable CryptoKey
    ['encrypt', 'decrypt']
  );
}

/**
 * Web Crypto AES-256-GCM + PBKDF2 Credential Vault Service.
 * - Never persists plaintext passwords, derived CryptoKeys, or plaintext tokens/API keys.
 * - Generates fresh cryptographically random 16-byte salt and 12-byte GCM IV on every write.
 */
export const vaultService = {
  async hasSavedVault(): Promise<boolean> {
    const rec = await dbService.getEncryptedVault();
    return Boolean(rec);
  },

  async getVaultMetadata(): Promise<
    Pick<EncryptedVaultRecord, 'accountLoginHint' | 'createdAt' | 'updatedAt' | 'iterations'> | null
  > {
    const rec = await dbService.getEncryptedVault();
    if (!rec) return null;
    return {
      accountLoginHint: rec.accountLoginHint,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      iterations: rec.iterations,
    };
  },

  async encryptAndSaveVault(params: {
    masterPassword: string;
    secrets: VaultSecretsPayload;
    accountLoginHint?: string;
    iterations?: number;
  }): Promise<void> {
    const iterations = params.iterations ?? VAULT_PBKDF2_ITERATIONS;
    const saltBuf = new ArrayBuffer(VAULT_SALT_BYTES);
    const salt = new Uint8Array(saltBuf);
    crypto.getRandomValues(salt);

    const ivBuf = new ArrayBuffer(VAULT_IV_BYTES);
    const iv = new Uint8Array(ivBuf);
    crypto.getRandomValues(iv);

    const key = await deriveAesGcmKey(params.masterPassword, salt, iterations);

    const plaintextBytes = new TextEncoder().encode(
      JSON.stringify(params.secrets)
    );
    const plainBuf = new ArrayBuffer(plaintextBytes.byteLength);
    new Uint8Array(plainBuf).set(plaintextBytes);

    const ciphertextBuffer = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
      },
      key,
      plainBuf
    );

    const existing = await dbService.getEncryptedVault();
    const nowIso = new Date().toISOString();

    const record: EncryptedVaultRecord = {
      id: 'primary',
      version: 1,
      kdf: 'PBKDF2-SHA256',
      cipher: 'AES-256-GCM',
      iterations,
      saltBase64: bytesToBase64(salt),
      ivBase64: bytesToBase64(iv),
      ciphertextBase64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
      accountLoginHint: params.accountLoginHint ?? existing?.accountLoginHint,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    await dbService.saveEncryptedVault(record);
  },

  async unlockVault(masterPassword: string): Promise<VaultSecretsPayload> {
    const record = await dbService.getEncryptedVault();
    if (!record) {
      throw new Error('No encrypted vault found on this device.');
    }

    const salt = base64ToBytes(record.saltBase64);
    const iv = base64ToBytes(record.ivBase64);
    const ciphertext = base64ToBytes(record.ciphertextBase64);

    try {
      const key = await deriveAesGcmKey(
        masterPassword,
        salt,
        record.iterations || VAULT_PBKDF2_ITERATIONS
      );

      const decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv,
        },
        key,
        ciphertext
      );

      const jsonText = new TextDecoder().decode(decryptedBuffer);
      const parsed = JSON.parse(jsonText) as VaultSecretsPayload;
      if (!parsed || typeof parsed.githubToken !== 'string') {
        throw new Error('Corrupted vault payload');
      }
      return {
        githubToken: parsed.githubToken,
        shortLinkApiKeys: parsed.shortLinkApiKeys || {},
        secureShareAdminToken: parsed.secureShareAdminToken,
      };
    } catch {
      throw new Error('Mật khẩu mở khóa không chính xác hoặc dữ liệu Vault không hợp lệ.');
    }
  },

  async changeMasterPassword(params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    if (!params.newPassword || params.newPassword.length < 6) {
      throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }
    const secrets = await this.unlockVault(params.currentPassword);
    const existing = await dbService.getEncryptedVault();
    await this.encryptAndSaveVault({
      masterPassword: params.newPassword,
      secrets,
      accountLoginHint: existing?.accountLoginHint,
    });
  },

  async deleteVault(): Promise<void> {
    await dbService.deleteEncryptedVault();
  },
};
