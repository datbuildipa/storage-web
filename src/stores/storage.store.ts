import { create } from 'zustand';
import { dbService } from '@/services/db.service';
import {
  metadataService,
  type ReconcileSummary,
} from '@/services/metadata.service';
import { releaseService } from '@/services/release.service';
import type { GitHubRelease } from '@/types/github';
import type {
  FileVisibility,
  StorageFileItem,
  StorageRepoConfig,
  VirtualFolder,
} from '@/types/storage';

export interface RepoReleaseOverview {
  repository: string;
  visibility: FileVisibility;
  managedReleases: GitHubRelease[];
  ignoredSoftwareReleasesCount: number;
}

interface StorageState {
  repositories: StorageRepoConfig[];
  filesByRepo: Record<string, StorageFileItem[]>;
  foldersByRepo: Record<string, VirtualFolder[]>;
  releasesByRepo: Record<string, RepoReleaseOverview>;
  isLoading: boolean;
  isSyncing: boolean;
  lastError: string | null;

  hydrateCachedStorage: () => Promise<void>;
  setRepositories: (repos: StorageRepoConfig[]) => Promise<void>;
  addOrUpdateRepository: (repo: StorageRepoConfig) => Promise<void>;
  removeRepositoryConfig: (fullName: string) => Promise<void>;
  setDefaultRepository: (fullName: string, visibility: FileVisibility) => Promise<void>;
  getDefaultRepository: (visibility: FileVisibility) => StorageRepoConfig | undefined;
  syncAllRepositories: (releasePrefix: string) => Promise<ReconcileSummary[]>;
  syncSingleRepository: (
    fullName: string,
    releasePrefix: string
  ) => Promise<ReconcileSummary | null>;
  refreshReleasesOverview: (releasePrefix: string) => Promise<void>;
  upsertLocalFile: (file: StorageFileItem) => void;
  removeLocalFiles: (repository: string, fileIds: string[]) => void;
  reloadRepoFromCache: (repository: string) => Promise<void>;
  clearAllCacheMemory: () => void;
}

export const useStorageStore = create<StorageState>((set, get) => ({
  repositories: [],
  filesByRepo: {},
  foldersByRepo: {},
  releasesByRepo: {},
  isLoading: false,
  isSyncing: false,
  lastError: null,

  async hydrateCachedStorage() {
    set({ isLoading: true });
    try {
      const repos = await dbService.getRepositories();
      const filesByRepo: Record<string, StorageFileItem[]> = {};
      const foldersByRepo: Record<string, VirtualFolder[]> = {};

      for (const repo of repos) {
        const cached = await dbService.getCachedMetadata(repo.fullName);
        if (cached) {
          filesByRepo[repo.fullName] = cached.doc.files;
          foldersByRepo[repo.fullName] = cached.doc.folders;
        } else {
          filesByRepo[repo.fullName] = [];
          foldersByRepo[repo.fullName] = [];
        }
      }

      set({
        repositories: repos,
        filesByRepo,
        foldersByRepo,
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        lastError: err instanceof Error ? err.message : 'Failed to load cache',
      });
    }
  },

  async setRepositories(repos) {
    await dbService.saveRepositories(repos);
    set({ repositories: repos });
  },

  async addOrUpdateRepository(repo) {
    const existing = get().repositories.filter((r) => r.fullName !== repo.fullName);
    const hasSameVisDefault = existing.some(
      (r) => r.visibility === repo.visibility && r.isDefault
    );
    const normalized: StorageRepoConfig = {
      ...repo,
      isDefault: repo.isDefault || !hasSameVisDefault,
    };

    const next = existing.map((r) =>
      normalized.isDefault && r.visibility === normalized.visibility
        ? { ...r, isDefault: false }
        : r
    );
    next.push(normalized);

    await dbService.saveRepositories(next);
    set({ repositories: next });
  },

  async removeRepositoryConfig(fullName) {
    const remaining = get().repositories.filter((r) => r.fullName !== fullName);
    // Ensure each visibility still has a default if one exists
    for (const vis of ['private', 'public'] as const) {
      const visRepos = remaining.filter((r) => r.visibility === vis);
      if (visRepos.length > 0 && !visRepos.some((r) => r.isDefault)) {
        visRepos[0].isDefault = true;
      }
    }
    await dbService.saveRepositories(remaining);
    await dbService.removeCachedMetadata(fullName);

    const nextFiles = { ...get().filesByRepo };
    const nextFolders = { ...get().foldersByRepo };
    const nextReleases = { ...get().releasesByRepo };
    delete nextFiles[fullName];
    delete nextFolders[fullName];
    delete nextReleases[fullName];

    set({
      repositories: remaining,
      filesByRepo: nextFiles,
      foldersByRepo: nextFolders,
      releasesByRepo: nextReleases,
    });
  },

  async setDefaultRepository(fullName, visibility) {
    const next = get().repositories.map((r) =>
      r.visibility === visibility ? { ...r, isDefault: r.fullName === fullName } : r
    );
    await dbService.saveRepositories(next);
    set({ repositories: next });
  },

  getDefaultRepository(visibility) {
    const repos = get().repositories.filter((r) => r.visibility === visibility);
    return repos.find((r) => r.isDefault) || repos[0];
  },

  async syncAllRepositories(releasePrefix) {
    const repos = get().repositories;
    if (repos.length === 0) return [];

    set({ isSyncing: true, lastError: null });
    const summaries: ReconcileSummary[] = [];
    const nextFiles = { ...get().filesByRepo };
    const nextFolders = { ...get().foldersByRepo };
    const nextReleases = { ...get().releasesByRepo };
    const updatedRepos: StorageRepoConfig[] = [];

    try {
      for (const repo of repos) {
        const [{ doc, summary }, relInfo] = await Promise.all([
          metadataService.reconcileRepository(repo, releasePrefix),
          releaseService.listManagedReleases(repo.fullName, releasePrefix),
        ]);
        nextFiles[repo.fullName] = doc.files;
        nextFolders[repo.fullName] = doc.folders;
        nextReleases[repo.fullName] = {
          repository: repo.fullName,
          visibility: repo.visibility,
          managedReleases: relInfo.managed,
          ignoredSoftwareReleasesCount: relInfo.ignoredSoftwareReleasesCount,
        };
        summaries.push(summary);
        updatedRepos.push({
          ...repo,
          lastSyncedAt: new Date().toISOString(),
        });
      }

      await dbService.saveRepositories(updatedRepos);
      set({
        repositories: updatedRepos,
        filesByRepo: nextFiles,
        foldersByRepo: nextFolders,
        releasesByRepo: nextReleases,
        isSyncing: false,
      });
      return summaries;
    } catch (err) {
      set({
        isSyncing: false,
        lastError: err instanceof Error ? err.message : 'Metadata sync failed',
      });
      throw err;
    }
  },

  async syncSingleRepository(fullName, releasePrefix) {
    const repo = get().repositories.find((r) => r.fullName === fullName);
    if (!repo) return null;

    set({ isSyncing: true, lastError: null });
    try {
      const [{ doc, summary }, relInfo] = await Promise.all([
        metadataService.reconcileRepository(repo, releasePrefix),
        releaseService.listManagedReleases(repo.fullName, releasePrefix),
      ]);

      const updatedRepos = get().repositories.map((r) =>
        r.fullName === fullName
          ? { ...r, lastSyncedAt: new Date().toISOString() }
          : r
      );
      await dbService.saveRepositories(updatedRepos);

      set({
        repositories: updatedRepos,
        filesByRepo: { ...get().filesByRepo, [fullName]: doc.files },
        foldersByRepo: { ...get().foldersByRepo, [fullName]: doc.folders },
        releasesByRepo: {
          ...get().releasesByRepo,
          [fullName]: {
            repository: fullName,
            visibility: repo.visibility,
            managedReleases: relInfo.managed,
            ignoredSoftwareReleasesCount: relInfo.ignoredSoftwareReleasesCount,
          },
        },
        isSyncing: false,
      });
      return summary;
    } catch (err) {
      set({
        isSyncing: false,
        lastError: err instanceof Error ? err.message : 'Repository sync failed',
      });
      throw err;
    }
  },

  async refreshReleasesOverview(releasePrefix) {
    const repos = get().repositories;
    const nextReleases: Record<string, RepoReleaseOverview> = {};
    for (const repo of repos) {
      const relInfo = await releaseService.listManagedReleases(
        repo.fullName,
        releasePrefix
      );
      nextReleases[repo.fullName] = {
        repository: repo.fullName,
        visibility: repo.visibility,
        managedReleases: relInfo.managed,
        ignoredSoftwareReleasesCount: relInfo.ignoredSoftwareReleasesCount,
      };
    }
    set({ releasesByRepo: nextReleases });
  },

  upsertLocalFile(file) {
    const repoFiles = get().filesByRepo[file.repository] || [];
    const nextRepoFiles = [
      ...repoFiles.filter((f) => f.id !== file.id),
      file,
    ];
    set({
      filesByRepo: {
        ...get().filesByRepo,
        [file.repository]: nextRepoFiles,
      },
    });
  },

  removeLocalFiles(repository, fileIds) {
    const idSet = new Set(fileIds);
    const repoFiles = get().filesByRepo[repository] || [];
    set({
      filesByRepo: {
        ...get().filesByRepo,
        [repository]: repoFiles.filter((f) => !idSet.has(f.id)),
      },
    });
  },

  async reloadRepoFromCache(repository) {
    const cached = await dbService.getCachedMetadata(repository);
    if (cached) {
      set({
        filesByRepo: {
          ...get().filesByRepo,
          [repository]: cached.doc.files,
        },
        foldersByRepo: {
          ...get().foldersByRepo,
          [repository]: cached.doc.folders,
        },
      });
    }
  },

  clearAllCacheMemory() {
    set({
      filesByRepo: {},
      foldersByRepo: {},
      releasesByRepo: {},
    });
  },
}));
