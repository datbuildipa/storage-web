import { githubClient } from '@/api/github-client';
import { metadataService } from '@/services/metadata.service';
import { releaseService } from '@/services/release.service';
import { splitRepoFullName } from '@/services/repository.service';
import { generateUuid } from '@/utils/crypto';
import {
  getParentFolderPath,
  joinFolderPath,
  normalizeFolderPath,
} from '@/utils/format';
import type {
  FileShareMetadata,
  FileVisibility,
  StorageFileItem,
  VirtualFolder,
} from '@/types/storage';

export const fileManagerService = {
  /**
   * Triggers a file download safely respecting Private vs Public visibility rules.
   */
  async downloadFile(file: StorageFileItem): Promise<{ usedFallbackTab: boolean }> {
    if (file.visibility === 'public' && file.publicDownloadUrl) {
      const a = document.createElement('a');
      a.href = file.publicDownloadUrl;
      a.download = file.originalName;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return { usedFallbackTab: false };
    }

    // Private file download: try authenticated binary stream first (works on localhost / self-hosted relay)
    const caps = await githubClient.ensureProbed();
    const { owner, repo } = splitRepoFullName(file.repository);

    if (caps.localViteRelayAvailable || caps.customRelayConfigured) {
      const blob = await githubClient.fetchReleaseAssetBlob({
        owner,
        repo,
        assetId: file.assetId,
        mimeType: file.mimeType,
      });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = file.originalName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
      return { usedFallbackTab: false };
    }

    // Pure static GitHub Pages fallback: open authenticated GitHub Release download path in new tab
    // Requires the user to be signed into github.com in their browser with repo access.
    const authBrowserUrl = `https://github.com/${owner}/${repo}/releases/download/${encodeURIComponent(
      file.releaseTag
    )}/${encodeURIComponent(file.assetName)}`;
    window.open(authBrowserUrl, '_blank', 'noopener,noreferrer');
    return { usedFallbackTab: true };
  },

  async renameFile(file: StorageFileItem, newName: string): Promise<StorageFileItem> {
    const trimmed = newName.trim();
    if (!trimmed) throw new Error('File name cannot be empty');

    const nowIso = new Date().toISOString();
    const updatedFile: StorageFileItem = {
      ...file,
      originalName: trimmed,
      updatedAt: nowIso,
    };

    await metadataService.mutateAndSyncMetadata(
      file.repository,
      file.visibility,
      `chore(storage): rename file ${file.id}`,
      (draft) => ({
        ...draft,
        files: draft.files.map((f) => (f.id === file.id ? updatedFile : f)),
      })
    );

    return updatedFile;
  },

  async updateFileShareInfo(
    file: StorageFileItem,
    shareInfo: FileShareMetadata | null
  ): Promise<StorageFileItem> {
    const nowIso = new Date().toISOString();
    const updatedFile: StorageFileItem = {
      ...file,
      shareInfo,
      updatedAt: nowIso,
    };

    await metadataService.mutateAndSyncMetadata(
      file.repository,
      file.visibility,
      `chore(storage): update share state for ${file.id}`,
      (draft) => ({
        ...draft,
        files: draft.files.map((f) => (f.id === file.id ? updatedFile : f)),
      })
    );

    return updatedFile;
  },

  async toggleFavoriteFiles(
    files: StorageFileItem[],
    isFavorite: boolean
  ): Promise<void> {
    const byRepo = new Map<
      string,
      { visibility: FileVisibility; ids: Set<string> }
    >();
    for (const f of files) {
      const entry = byRepo.get(f.repository) || {
        visibility: f.visibility,
        ids: new Set<string>(),
      };
      entry.ids.add(f.id);
      byRepo.set(f.repository, entry);
    }

    const nowIso = new Date().toISOString();
    for (const [repository, { visibility, ids }] of byRepo.entries()) {
      await metadataService.mutateAndSyncMetadata(
        repository,
        visibility,
        `chore(storage): update favorite status (${ids.size} item(s))`,
        (draft) => ({
          ...draft,
          files: draft.files.map((f) =>
            ids.has(f.id) ? { ...f, isFavorite, updatedAt: nowIso } : f
          ),
        })
      );
    }
  },

  async moveFilesToFolder(
    files: StorageFileItem[],
    destinationFolderPath: string
  ): Promise<void> {
    const normDest = normalizeFolderPath(destinationFolderPath);
    const byRepo = new Map<
      string,
      { visibility: FileVisibility; ids: Set<string> }
    >();
    for (const f of files) {
      const entry = byRepo.get(f.repository) || {
        visibility: f.visibility,
        ids: new Set<string>(),
      };
      entry.ids.add(f.id);
      byRepo.set(f.repository, entry);
    }

    const nowIso = new Date().toISOString();
    for (const [repository, { visibility, ids }] of byRepo.entries()) {
      await metadataService.mutateAndSyncMetadata(
        repository,
        visibility,
        `chore(storage): move ${ids.size} file(s) to ${normDest}`,
        (draft) => {
          const nextFolders = ensureVirtualFoldersInList(
            draft.folders,
            normDest,
            repository,
            visibility,
            nowIso
          );
          return {
            ...draft,
            folders: nextFolders,
            files: draft.files.map((f) =>
              ids.has(f.id) ? { ...f, folderPath: normDest, updatedAt: nowIso } : f
            ),
          };
        }
      );
    }
  },

  async deleteFiles(files: StorageFileItem[]): Promise<void> {
    if (files.length === 0) return;

    const byRepo = new Map<
      string,
      { visibility: FileVisibility; items: StorageFileItem[] }
    >();
    for (const f of files) {
      const entry = byRepo.get(f.repository) || {
        visibility: f.visibility,
        items: [],
      };
      entry.items.push(f);
      byRepo.set(f.repository, entry);
    }

    for (const [repository, { visibility, items }] of byRepo.entries()) {
      // Delete underlying GitHub Release Assets first
      const deletedIds = new Set<string>();
      for (const item of items) {
        await releaseService.deleteReleaseAsset(repository, item.assetId);
        deletedIds.add(item.id);
      }

      const nowIso = new Date().toISOString();
      await metadataService.mutateAndSyncMetadata(
        repository,
        visibility,
        `chore(storage): delete ${deletedIds.size} file(s)`,
        (draft) => ({
          ...draft,
          files: draft.files.filter((f) => !deletedIds.has(f.id)),
          tombstones: [
            ...draft.tombstones,
            ...Array.from(deletedIds).map((id) => ({ id, deletedAt: nowIso })),
          ],
        })
      );
    }
  },

  async createVirtualFolder(params: {
    repository: string;
    visibility: FileVisibility;
    parentPath: string;
    folderName: string;
  }): Promise<VirtualFolder> {
    const cleanName = params.folderName.replace(/[\\/]/g, '').trim();
    if (!cleanName) throw new Error('Folder name cannot be empty');

    const fullPath = joinFolderPath(params.parentPath, cleanName);
    const nowIso = new Date().toISOString();
    let createdFolder!: VirtualFolder;

    await metadataService.mutateAndSyncMetadata(
      params.repository,
      params.visibility,
      `feat(storage): create virtual folder ${fullPath}`,
      (draft) => {
        const nextFolders = ensureVirtualFoldersInList(
          draft.folders,
          fullPath,
          params.repository,
          params.visibility,
          nowIso
        );
        createdFolder =
          nextFolders.find((f) => f.path.toLowerCase() === fullPath.toLowerCase()) || {
            id: generateUuid(),
            name: cleanName,
            path: fullPath,
            parentPath: normalizeFolderPath(params.parentPath),
            repository: params.repository,
            visibility: params.visibility,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
        return {
          ...draft,
          folders: nextFolders,
        };
      }
    );

    return createdFolder;
  },

  async renameVirtualFolder(params: {
    repository: string;
    visibility: FileVisibility;
    oldPath: string;
    newName: string;
  }): Promise<string> {
    const normOld = normalizeFolderPath(params.oldPath);
    if (normOld === '/') throw new Error('Cannot rename root folder');
    const cleanName = params.newName.replace(/[\\/]/g, '').trim();
    if (!cleanName) throw new Error('Folder name cannot be empty');

    const parent = getParentFolderPath(normOld);
    const newPath = joinFolderPath(parent, cleanName);
    const nowIso = new Date().toISOString();

    await metadataService.mutateAndSyncMetadata(
      params.repository,
      params.visibility,
      `chore(storage): rename folder ${normOld} to ${newPath}`,
      (draft) => {
        const remapPath = (p: string) => {
          const norm = normalizeFolderPath(p);
          if (norm === normOld) return newPath;
          if (norm.startsWith(`${normOld}/`)) {
            return `${newPath}${norm.slice(normOld.length)}`;
          }
          return norm;
        };

        const updatedFolders = draft.folders.map((folder) => {
          const nextP = remapPath(folder.path);
          if (nextP === folder.path) return folder;
          const segments = nextP.split('/').filter(Boolean);
          return {
            ...folder,
            name: segments[segments.length - 1] || folder.name,
            path: nextP,
            parentPath: getParentFolderPath(nextP),
            updatedAt: nowIso,
          };
        });

        const updatedFiles = draft.files.map((file) => {
          const nextP = remapPath(file.folderPath);
          return nextP === file.folderPath
            ? file
            : { ...file, folderPath: nextP, updatedAt: nowIso };
        });

        return {
          ...draft,
          folders: updatedFolders,
          files: updatedFiles,
        };
      }
    );

    return newPath;
  },

  async deleteVirtualFolder(params: {
    repository: string;
    visibility: FileVisibility;
    folderPath: string;
    allRepoFiles: StorageFileItem[];
  }): Promise<void> {
    const normPath = normalizeFolderPath(params.folderPath);
    if (normPath === '/') throw new Error('Cannot delete root folder');

    const nestedFiles = params.allRepoFiles.filter(
      (f) =>
        f.repository === params.repository &&
        (f.folderPath === normPath || f.folderPath.startsWith(`${normPath}/`))
    );

    // Delete contained GitHub Release Assets first
    for (const file of nestedFiles) {
      await releaseService.deleteReleaseAsset(params.repository, file.assetId);
    }

    const deletedFileIds = new Set(nestedFiles.map((f) => f.id));
    const nowIso = new Date().toISOString();

    await metadataService.mutateAndSyncMetadata(
      params.repository,
      params.visibility,
      `chore(storage): delete virtual folder ${normPath}`,
      (draft) => {
        const removedFolderIds: string[] = [];
        const remainingFolders = draft.folders.filter((folder) => {
          const isMatch =
            folder.path === normPath || folder.path.startsWith(`${normPath}/`);
          if (isMatch) removedFolderIds.push(folder.id);
          return !isMatch;
        });

        return {
          ...draft,
          folders: remainingFolders,
          files: draft.files.filter((f) => !deletedFileIds.has(f.id)),
          tombstones: [
            ...draft.tombstones,
            ...Array.from(deletedFileIds).map((id) => ({ id, deletedAt: nowIso })),
            ...removedFolderIds.map((id) => ({ id, deletedAt: nowIso })),
          ],
        };
      }
    );
  },
};

export function ensureVirtualFoldersInList(
  existingFolders: VirtualFolder[],
  targetPath: string,
  repository: string,
  visibility: FileVisibility,
  nowIso: string
): VirtualFolder[] {
  const norm = normalizeFolderPath(targetPath);
  if (norm === '/') return existingFolders;

  const result = [...existingFolders];
  const segments = norm.split('/').filter(Boolean);
  let currentPath = '/';

  for (const seg of segments) {
    const parentPath = currentPath;
    currentPath = joinFolderPath(currentPath, seg);
    const exists = result.some(
      (f) => normalizeFolderPath(f.path).toLowerCase() === currentPath.toLowerCase()
    );
    if (!exists) {
      result.push({
        id: generateUuid(),
        name: seg,
        path: currentPath,
        parentPath,
        repository,
        visibility,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return result;
}
