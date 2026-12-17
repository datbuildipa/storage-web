import { describe, expect, it } from 'vitest';
import { computeStreamingSha256 } from '@/utils/crypto';
import {
  createEmptyMetadataDocument,
  mergeMetadataDocuments,
} from '@/services/metadata.service';
import { dbService } from '@/services/db.service';
import type { StorageFileItem } from '@/types/storage';

describe('Streaming SHA-256 Integrity Checksum', () => {
  it('matches standard NIST SHA-256 digest for "abc" in both WebCrypto and Incremental modes', async () => {
    const blob = new Blob(['abc'], { type: 'text/plain' });
    const expected =
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

    const fastDigest = await computeStreamingSha256(blob);
    const streamingDigest = await computeStreamingSha256(
      blob,
      undefined,
      undefined,
      true
    );

    expect(fastDigest).toBe(expected);
    expect(streamingDigest).toBe(expected);
  });
});

describe('Metadata 3-Way Conflict Merge & Strict Private URL Isolation', () => {
  const baseFile: StorageFileItem = {
    id: 'file-1',
    originalName: 'secret.pdf',
    assetName: 'secret.pdf',
    size: 1024,
    mimeType: 'application/pdf',
    visibility: 'private',
    repository: 'alice/storage-private',
    releaseId: 10,
    releaseTag: 'storage-2026-12-001',
    assetId: 99,
    publicDownloadUrl: 'https://should-be-stripped.example/secret.pdf',
    apiAssetUrl: 'https://api.github.com/repos/alice/storage-private/releases/assets/99',
    folderPath: '/Finance',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    isFavorite: false,
    checksum: null,
    downloadCount: 0,
  };

  it('strips publicDownloadUrl to null on private metadata and keeps newest updatedAt', () => {
    const remote = createEmptyMetadataDocument('alice/storage-private', 'private');
    remote.files = [baseFile];

    const local = createEmptyMetadataDocument('alice/storage-private', 'private');
    local.files = [
      {
        ...baseFile,
        originalName: 'secret-renamed.pdf',
        isFavorite: true,
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
    ];

    const merged = mergeMetadataDocuments(local, remote, 'private');
    expect(merged.files).toHaveLength(1);
    expect(merged.files[0].originalName).toBe('secret-renamed.pdf');
    expect(merged.files[0].isFavorite).toBe(true);
    expect(merged.files[0].publicDownloadUrl).toBeNull();
  });

  it('respects deletion tombstones across concurrent sessions', () => {
    const remote = createEmptyMetadataDocument('alice/storage-private', 'private');
    remote.files = [baseFile];

    const local = createEmptyMetadataDocument('alice/storage-private', 'private');
    local.tombstones = [
      { id: 'file-1', deletedAt: '2026-12-12T00:00:00.000Z' },
    ];

    const merged = mergeMetadataDocuments(local, remote, 'private');
    expect(merged.files).toHaveLength(0);
  });

  it('stores non-sensitive settings in IndexedDB with Private as default upload visibility', async () => {
    const defaults = await dbService.getSettings();
    expect(defaults.defaultUploadVisibility).toBe('private');

    await dbService.saveSettings({
      ...defaults,
      concurrentUploads: 4,
    });
    const loaded = await dbService.getSettings();
    expect(loaded.concurrentUploads).toBe(4);
    expect('token' in loaded).toBe(false);
  });
});
