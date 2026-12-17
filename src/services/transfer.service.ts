import { githubClient } from '@/api/github-client';
import { metadataService } from '@/services/metadata.service';
import { releaseService } from '@/services/release.service';
import {
  repositoryService,
  splitRepoFullName,
} from '@/services/repository.service';
import { computeStreamingSha256 } from '@/utils/crypto';
import { buildSafeAssetName, normalizeFolderPath } from '@/utils/format';
import type {
  FileVisibility,
  ReleaseRotationStrategy,
  StorageFileItem,
} from '@/types/storage';

export interface TransferProgressState {
  phase:
    | 'verifying_repos'
    | 'downloading_source'
    | 'verifying_integrity'
    | 'acquiring_release'
    | 'uploading_target'
    | 'updating_metadata'
    | 'deleting_source'
    | 'completed';
  percent: number;
}

export const transferService = {
  /**
   * Atomically converts a single file between Private and Public repositories.
   * Never deletes the source asset until the destination asset and metadata
   * have been uploaded and verified for byte size & SHA-256 integrity.
   */
  async convertFileVisibility(params: {
    file: StorageFileItem;
    targetVisibility: FileVisibility;
    targetRepository: string;
    webSourceRepository: string;
    releasePrefix: string;
    releaseStrategy: ReleaseRotationStrategy;
    signal?: AbortSignal;
    onProgress?: (state: TransferProgressState) => void;
  }): Promise<StorageFileItem> {
    const { file, targetVisibility, targetRepository } = params;

    if (file.visibility === targetVisibility && file.repository === targetRepository) {
      return file;
    }

    // 1. Verify both source and destination repositories live on GitHub
    params.onProgress?.({ phase: 'verifying_repos', percent: 5 });
    await Promise.all([
      repositoryService.verifyRepositoryForStorage({
        fullName: file.repository,
        expectedVisibility: file.visibility,
        webSourceRepository: params.webSourceRepository,
      }),
      repositoryService.verifyRepositoryForStorage({
        fullName: targetRepository,
        expectedVisibility: targetVisibility,
        webSourceRepository: params.webSourceRepository,
      }),
    ]);

    // 2. Stream source file binary from source repository
    const sourceCoords = splitRepoFullName(file.repository);
    params.onProgress?.({ phase: 'downloading_source', percent: 10 });
    const sourceBlob = await githubClient.fetchReleaseAssetBlob({
      owner: sourceCoords.owner,
      repo: sourceCoords.repo,
      assetId: file.assetId,
      mimeType: file.mimeType,
      signal: params.signal,
      onProgress: (loaded, total) => {
        const ratio = total > 0 ? loaded / total : 0;
        params.onProgress?.({
          phase: 'downloading_source',
          percent: Math.min(45, Math.round(10 + ratio * 35)),
        });
      },
    });

    // 3. Verify byte count and SHA-256 checksum integrity before uploading to destination
    params.onProgress?.({ phase: 'verifying_integrity', percent: 48 });
    if (sourceBlob.size !== file.size) {
      throw new Error(
        `Source file size mismatch during transfer: expected ${file.size} bytes, got ${sourceBlob.size} bytes. Transfer aborted; source file untouched.`
      );
    }

    const computedSha = await computeStreamingSha256(sourceBlob, params.signal);
    if (file.checksum && file.checksum !== computedSha) {
      throw new Error(
        `Checksum integrity verification failed: expected ${file.checksum}, computed ${computedSha}. Transfer aborted; source file untouched.`
      );
    }

    // 4. Acquire managed storage release in destination repository
    params.onProgress?.({ phase: 'acquiring_release', percent: 52 });
    const { release, releaseSlot } = await releaseService.acquireWritableRelease({
      fullName: targetRepository,
      prefix: params.releasePrefix,
      strategy: params.releaseStrategy,
    });

    const targetCoords = splitRepoFullName(targetRepository);
    let uploadedAssetId: number | null = null;

    try {
      const existingNames = new Set(
        release.assets.map((a) => a.name.toLowerCase())
      );
      const safeAssetName = buildSafeAssetName(
        file.originalName,
        file.id,
        existingNames
      );

      // 5. Upload binary stream to destination Release
      params.onProgress?.({ phase: 'uploading_target', percent: 55 });
      const uploadedAsset = await githubClient.uploadReleaseAssetBinary({
        owner: targetCoords.owner,
        repo: targetCoords.repo,
        releaseId: release.id,
        assetName: safeAssetName,
        blob: sourceBlob,
        contentType: file.mimeType,
        signal: params.signal,
        onProgress: (loaded, total) => {
          const ratio = total > 0 ? loaded / total : 0;
          params.onProgress?.({
            phase: 'uploading_target',
            percent: Math.min(88, Math.round(55 + ratio * 33)),
          });
        },
      });
      uploadedAssetId = uploadedAsset.id;

      // Verify destination asset on GitHub
      const verifiedAsset = await releaseService.getReleaseAsset(
        targetRepository,
        uploadedAsset.id
      );
      if (verifiedAsset.state !== 'uploaded' || verifiedAsset.size !== sourceBlob.size) {
        throw new Error(
          'Destination asset failed post-upload state/size verification on GitHub.'
        );
      }

      const nowIso = new Date().toISOString();
      const transferredItem: StorageFileItem = {
        ...file,
        assetName: verifiedAsset.name,
        size: verifiedAsset.size,
        visibility: targetVisibility,
        repository: targetRepository,
        releaseId: release.id,
        releaseTag: release.tag_name,
        assetId: verifiedAsset.id,
        publicDownloadUrl:
          targetVisibility === 'public' ? verifiedAsset.browser_download_url : null,
        apiAssetUrl: verifiedAsset.url,
        folderPath: normalizeFolderPath(file.folderPath),
        updatedAt: nowIso,
        checksum: computedSha,
        downloadCount: 0,
      };

      // 6. Commit destination metadata FIRST so new file record is safely persisted
      params.onProgress?.({ phase: 'updating_metadata', percent: 91 });
      await metadataService.mutateAndSyncMetadata(
        targetRepository,
        targetVisibility,
        `feat(storage): import transferred file ${file.id}`,
        (draft) => ({
          ...draft,
          files: [
            ...draft.files.filter((f) => f.id !== transferredItem.id),
            transferredItem,
          ],
          tombstones: draft.tombstones.filter((t) => t.id !== transferredItem.id),
        })
      );

      // 7. Remove record from source repository metadata
      await metadataService.mutateAndSyncMetadata(
        file.repository,
        file.visibility,
        `chore(storage): remove transferred file ${file.id}`,
        (draft) => ({
          ...draft,
          files: draft.files.filter((f) => f.id !== file.id),
          tombstones: [
            ...draft.tombstones.filter((t) => t.id !== file.id),
            { id: file.id, deletedAt: nowIso },
          ],
        })
      );

      // 8. ONLY NOW delete the source asset (invalidating old public download URL if Public -> Private)
      params.onProgress?.({ phase: 'deleting_source', percent: 96 });
      await releaseService.deleteReleaseAsset(file.repository, file.assetId);

      params.onProgress?.({ phase: 'completed', percent: 100 });
      return transferredItem;
    } catch (err) {
      // Rollback partial destination asset if destination upload happened before failure
      if (uploadedAssetId !== null) {
        try {
          await releaseService.deleteReleaseAsset(targetRepository, uploadedAssetId);
        } catch {
          // best-effort rollback
        }
      }
      throw err;
    } finally {
      releaseSlot();
    }
  },
};
