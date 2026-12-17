import { githubClient, GitHubApiError } from '@/api/github-client';
import {
  METADATA_FILE_PATH,
  METADATA_SCHEMA_VERSION,
} from '@/config/constants';
import { dbService } from '@/services/db.service';
import { releaseService } from '@/services/release.service';
import { splitRepoFullName } from '@/services/repository.service';
import { base64ToUtf8, generateUuid, utf8ToBase64 } from '@/utils/crypto';
import { inferMimeType, normalizeFolderPath } from '@/utils/format';
import type {
  GitHubContentFileResponse,
  GitHubContentWriteResponse,
} from '@/types/github';
import type {
  DeletedTombstone,
  FileVisibility,
  RepositoryMetadataDocument,
  StorageFileItem,
  StorageRepoConfig,
  VirtualFolder,
} from '@/types/storage';

// Per-repository write queue so rapid parallel file uploads serialize metadata commits cleanly
const metadataWriteLocks = new Map<string, Promise<void>>();

async function withMetadataWriteLock<T>(
  repository: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = metadataWriteLocks.get(repository) || Promise.resolve();
  let unlock!: () => void;
  const next = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  metadataWriteLocks.set(repository, prev.then(() => next));

  await prev;
  try {
    return await fn();
  } finally {
    unlock();
  }
}

export function createEmptyMetadataDocument(
  repository: string,
  visibility: FileVisibility
): RepositoryMetadataDocument {
  return {
    schemaVersion: METADATA_SCHEMA_VERSION,
    repository,
    visibility,
    updatedAt: new Date().toISOString(),
    files: [],
    folders: [],
    tombstones: [],
  };
}

/**
 * Deterministic conflict-free merge of two RepositoryMetadataDocument snapshots.
 * Respects deletion tombstones and preserves the newest `updatedAt` per File ID and Folder Path.
 * Strictly enforces privacy sanitation: private file records never keep public download URLs.
 */
export function mergeMetadataDocuments(
  local: RepositoryMetadataDocument,
  remote: RepositoryMetadataDocument,
  enforcedVisibility: FileVisibility
): RepositoryMetadataDocument {
  const tombstoneMap = new Map<string, DeletedTombstone>();
  for (const t of [...(remote.tombstones || []), ...(local.tombstones || [])]) {
    const existing = tombstoneMap.get(t.id);
    if (!existing || t.deletedAt > existing.deletedAt) {
      tombstoneMap.set(t.id, t);
    }
  }

  // Keep tombstones bounded to last 90 days so metadata stays lean
  const cutoffIso = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  const activeTombstones: DeletedTombstone[] = [];
  for (const t of tombstoneMap.values()) {
    if (t.deletedAt >= cutoffIso) {
      activeTombstones.push(t);
    }
  }

  const fileMap = new Map<string, StorageFileItem>();
  for (const item of [...(remote.files || []), ...(local.files || [])]) {
    const tomb = tombstoneMap.get(item.id);
    if (tomb && tomb.deletedAt >= item.updatedAt) {
      continue;
    }
    const existing = fileMap.get(item.id);
    if (!existing || item.updatedAt >= existing.updatedAt) {
      fileMap.set(item.id, {
        ...item,
        visibility: enforcedVisibility,
        // Never allow a publicDownloadUrl inside a private metadata document
        publicDownloadUrl:
          enforcedVisibility === 'public' ? item.publicDownloadUrl : null,
        folderPath: normalizeFolderPath(item.folderPath),
      });
    }
  }

  const folderMap = new Map<string, VirtualFolder>();
  for (const folder of [...(remote.folders || []), ...(local.folders || [])]) {
    const tomb = tombstoneMap.get(folder.id);
    if (tomb && tomb.deletedAt >= folder.updatedAt) {
      continue;
    }
    const key = normalizeFolderPath(folder.path).toLowerCase();
    const existing = folderMap.get(key);
    if (!existing || folder.updatedAt >= existing.updatedAt) {
      folderMap.set(key, {
        ...folder,
        visibility: enforcedVisibility,
        path: normalizeFolderPath(folder.path),
        parentPath: normalizeFolderPath(folder.parentPath),
      });
    }
  }

  return {
    schemaVersion: METADATA_SCHEMA_VERSION,
    repository: local.repository || remote.repository,
    visibility: enforcedVisibility,
    updatedAt: new Date().toISOString(),
    files: Array.from(fileMap.values()),
    folders: Array.from(folderMap.values()),
    tombstones: activeTombstones,
  };
}

export interface ReconcileSummary {
  repository: string;
  recoveredAssets: number;
  removedMissingAssets: number;
  cleanedIncompleteAssets: number;
  totalFiles: number;
}

export const metadataService = {
  /**
   * Fetches `.github-storage/metadata.v1.json` from a storage repository.
   * Supports large >1 MB metadata files automatically via Git Blobs API fallback.
   */
  async fetchRemoteMetadata(
    repository: string,
    visibility: FileVisibility
  ): Promise<{ sha: string | null; doc: RepositoryMetadataDocument }> {
    const { owner, repo } = splitRepoFullName(repository);
    const encodedPath = METADATA_FILE_PATH.split('/')
      .map(encodeURIComponent)
      .join('/');

    try {
      const res = await githubClient.request<GitHubContentFileResponse>(
        `/repos/${owner}/${repo}/contents/${encodedPath}`
      );

      let rawJson = '';
      if (res.content && res.encoding === 'base64') {
        rawJson = base64ToUtf8(res.content);
      } else if (res.sha) {
        // Fallback for files > 1 MB where Contents API omits `content`
        const blobRes = await githubClient.request<{
          content: string;
          encoding: string;
        }>(`/repos/${owner}/${repo}/git/blobs/${res.sha}`);
        rawJson = base64ToUtf8(blobRes.content);
      }

      const parsed = JSON.parse(rawJson) as Partial<RepositoryMetadataDocument>;
      const doc: RepositoryMetadataDocument = {
        schemaVersion: parsed.schemaVersion || METADATA_SCHEMA_VERSION,
        repository,
        visibility,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        files: Array.isArray(parsed.files)
          ? parsed.files.map((f) => ({
              ...f,
              visibility,
              publicDownloadUrl: visibility === 'public' ? f.publicDownloadUrl : null,
              folderPath: normalizeFolderPath(f.folderPath),
            }))
          : [],
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        tombstones: Array.isArray(parsed.tombstones) ? parsed.tombstones : [],
      };

      await dbService.setCachedMetadata(repository, res.sha, doc);
      return { sha: res.sha, doc };
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 404) {
        const empty = createEmptyMetadataDocument(repository, visibility);
        await dbService.setCachedMetadata(repository, null, empty);
        return { sha: null, doc: empty };
      }
      throw err;
    }
  },

  /**
   * Atomically mutates and pushes a repository's metadata document to GitHub,
   * automatically resolving 409/422 SHA conflicts via deterministic 3-way merge.
   */
  async mutateAndSyncMetadata(
    repository: string,
    visibility: FileVisibility,
    commitMessage: string,
    mutator: (draft: RepositoryMetadataDocument) => RepositoryMetadataDocument
  ): Promise<RepositoryMetadataDocument> {
    return withMetadataWriteLock(repository, async () => {
      const { owner, repo } = splitRepoFullName(repository);
      const encodedPath = METADATA_FILE_PATH.split('/')
        .map(encodeURIComponent)
        .join('/');

      let cached = await dbService.getCachedMetadata(repository);
      if (!cached) {
        const remote = await this.fetchRemoteMetadata(repository, visibility);
        cached = {
          sha: remote.sha,
          cachedAt: new Date().toISOString(),
          doc: remote.doc,
        };
      }

      let currentSha = cached.sha;
      let candidateDoc = mutator(structuredClone(cached.doc));
      candidateDoc.visibility = visibility;
      candidateDoc.repository = repository;
      candidateDoc.updatedAt = new Date().toISOString();
      if (visibility === 'private') {
        // Double enforce: private repository metadata NEVER contains publicDownloadUrl
        candidateDoc.files = candidateDoc.files.map((f) => ({
          ...f,
          visibility: 'private',
          publicDownloadUrl: null,
        }));
      }

      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const payloadJson = JSON.stringify(candidateDoc, null, 2);
          const body: Record<string, string> = {
            message: commitMessage,
            content: utf8ToBase64(payloadJson),
          };
          if (currentSha) {
            body.sha = currentSha;
          }

          const writeRes = await githubClient.request<GitHubContentWriteResponse>(
            `/repos/${owner}/${repo}/contents/${encodedPath}`,
            {
              method: 'PUT',
              body,
            }
          );

          await dbService.setCachedMetadata(
            repository,
            writeRes.content.sha,
            candidateDoc
          );
          return candidateDoc;
        } catch (err) {
          if (
            err instanceof GitHubApiError &&
            (err.status === 409 || err.status === 422) &&
            attempt < 3
          ) {
            // Remote SHA changed! Pull latest remote metadata, merge, re-apply mutator, retry
            const remote = await this.fetchRemoteMetadata(repository, visibility);
            currentSha = remote.sha;
            const mergedBase = mergeMetadataDocuments(
              candidateDoc,
              remote.doc,
              visibility
            );
            candidateDoc = mutator(mergedBase);
            candidateDoc.updatedAt = new Date().toISOString();
            continue;
          }
          throw err;
        }
      }

      throw new Error(`Failed to sync metadata to "${repository}" after conflict retries.`);
    });
  },

  /**
   * Reconciles a repository's `.github-storage/metadata.v1.json` with live GitHub Release Assets:
   * - Refreshes live download counts (`download_count`)
   * - Cleans up broken `starter` (incomplete) assets
   * - Removes metadata entries whose underlying asset was deleted on GitHub
   * - Recovers orphan uploaded assets inside managed `storage-*` releases so no file is lost
   */
  async reconcileRepository(
    repoConfig: StorageRepoConfig,
    releasePrefix: string
  ): Promise<{
    doc: RepositoryMetadataDocument;
    summary: ReconcileSummary;
  }> {
    const [{ sha, doc: remoteDoc }, { managed }] = await Promise.all([
      this.fetchRemoteMetadata(repoConfig.fullName, repoConfig.visibility),
      releaseService.listManagedReleases(repoConfig.fullName, releasePrefix),
    ]);

    const liveAssetsById = new Map<
      number,
      {
        releaseId: number;
        releaseTag: string;
        assetId: number;
        name: string;
        size: number;
        contentType: string;
        downloadCount: number;
        browserDownloadUrl: string;
        apiUrl: string;
        createdAt: string;
        updatedAt: string;
        state: 'uploaded' | 'starter';
      }
    >();

    let cleanedIncompleteAssets = 0;

    for (const rel of managed) {
      for (const asset of rel.assets) {
        if (asset.state !== 'uploaded') {
          // Asset upload was interrupted previously and left in 'starter' state
          try {
            await releaseService.deleteReleaseAsset(repoConfig.fullName, asset.id);
            cleanedIncompleteAssets++;
          } catch {
            // ignore cleanup failure
          }
          continue;
        }
        liveAssetsById.set(asset.id, {
          releaseId: rel.id,
          releaseTag: rel.tag_name,
          assetId: asset.id,
          name: asset.name,
          size: asset.size,
          contentType: asset.content_type,
          downloadCount: asset.download_count,
          browserDownloadUrl: asset.browser_download_url,
          apiUrl: asset.url,
          createdAt: asset.created_at,
          updatedAt: asset.updated_at,
          state: asset.state,
        });
      }
    }

    const trackedAssetIds = new Set<number>();
    const reconciledFiles: StorageFileItem[] = [];
    let removedMissingAssets = 0;
    let dirty = false;

    for (const file of remoteDoc.files) {
      const live = liveAssetsById.get(file.assetId);
      if (!live) {
        removedMissingAssets++;
        dirty = true;
        continue;
      }
      trackedAssetIds.add(file.assetId);
      const nextDownloadUrl =
        repoConfig.visibility === 'public' ? live.browserDownloadUrl : null;

      if (
        file.downloadCount !== live.downloadCount ||
        file.publicDownloadUrl !== nextDownloadUrl
      ) {
        // Only mark dirty on structural changes, downloadCount updates local cache without spamming git commits
        if (file.publicDownloadUrl !== nextDownloadUrl) {
          dirty = true;
        }
      }

      reconciledFiles.push({
        ...file,
        visibility: repoConfig.visibility,
        size: live.size,
        releaseId: live.releaseId,
        releaseTag: live.releaseTag,
        publicDownloadUrl: nextDownloadUrl,
        apiAssetUrl: live.apiUrl,
        downloadCount: live.downloadCount,
      });
    }

    let recoveredAssets = 0;
    for (const live of liveAssetsById.values()) {
      if (!trackedAssetIds.has(live.assetId)) {
        recoveredAssets++;
        dirty = true;
        reconciledFiles.push({
          id: generateUuid(),
          originalName: live.name,
          assetName: live.name,
          size: live.size,
          mimeType: inferMimeType(live.name, live.contentType),
          visibility: repoConfig.visibility,
          repository: repoConfig.fullName,
          releaseId: live.releaseId,
          releaseTag: live.releaseTag,
          assetId: live.assetId,
          publicDownloadUrl:
            repoConfig.visibility === 'public' ? live.browserDownloadUrl : null,
          apiAssetUrl: live.apiUrl,
          folderPath: '/',
          createdAt: live.createdAt,
          updatedAt: live.updatedAt,
          isFavorite: false,
          checksum: null,
          downloadCount: live.downloadCount,
        });
      }
    }

    let finalDoc: RepositoryMetadataDocument = {
      ...remoteDoc,
      visibility: repoConfig.visibility,
      repository: repoConfig.fullName,
      files: reconciledFiles,
    };

    if (dirty) {
      finalDoc = await this.mutateAndSyncMetadata(
        repoConfig.fullName,
        repoConfig.visibility,
        `chore(storage): reconcile metadata (+${recoveredAssets} recovered, -${removedMissingAssets} missing)`,
        (draft) => ({
          ...draft,
          files: reconciledFiles,
        })
      );
    } else {
      await dbService.setCachedMetadata(repoConfig.fullName, sha, finalDoc);
    }

    return {
      doc: finalDoc,
      summary: {
        repository: repoConfig.fullName,
        recoveredAssets,
        removedMissingAssets,
        cleanedIncompleteAssets,
        totalFiles: finalDoc.files.length,
      },
    };
  },
};
