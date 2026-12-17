import { useMemo } from 'react';
import { getFileCategory, normalizeFolderPath } from '@/utils/format';
import type {
  FileFilterState,
  FileVisibility,
  StorageFileItem,
  VirtualFolder,
} from '@/types/storage';

export type FileViewScope =
  | 'all'
  | 'private'
  | 'public'
  | 'recent'
  | 'favorites'
  | 'shared';

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

export function useFilteredFiles(params: {
  allFiles: StorageFileItem[];
  allFolders: VirtualFolder[];
  scope: FileViewScope;
  currentFolderPath: string;
  filters: FileFilterState;
}) {
  const { allFiles, allFolders, scope, currentFolderPath, filters } = params;
  const normCurrentFolder = normalizeFolderPath(currentFolderPath);
  const hasActiveSearchOrGlobalFilter =
    filters.search.trim().length > 0 ||
    scope === 'recent' ||
    scope === 'favorites' ||
    scope === 'shared';

  return useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

    const filteredFiles = allFiles.filter((file) => {
      if (scope === 'private' && file.visibility !== 'private') return false;
      if (scope === 'public' && file.visibility !== 'public') return false;
      if (scope === 'favorites' && !file.isFavorite) return false;
      if (scope === 'shared' && !file.shareInfo?.isShared) return false;

      if (filters.repository !== 'all' && file.repository !== filters.repository) {
        return false;
      }

      if (!hasActiveSearchOrGlobalFilter) {
        if (normalizeFolderPath(file.folderPath) !== normCurrentFolder) {
          return false;
        }
      }

      if (query) {
        const matchName = file.originalName.toLowerCase().includes(query);
        const matchPath = file.folderPath.toLowerCase().includes(query);
        if (!matchName && !matchPath) return false;
      }

      if (filters.category !== 'all') {
        const cat = getFileCategory(file.originalName, file.mimeType);
        if (cat !== filters.category) return false;
      }

      if (filters.sizeRange !== 'all') {
        const sz = file.size;
        if (filters.sizeRange === 'lt1mb' && sz >= MB) return false;
        if (filters.sizeRange === '1to10mb' && (sz < MB || sz >= 10 * MB)) return false;
        if (filters.sizeRange === '10to100mb' && (sz < 10 * MB || sz >= 100 * MB)) return false;
        if (filters.sizeRange === '100mbto1gb' && (sz < 100 * MB || sz >= GB)) return false;
        if (filters.sizeRange === 'gt1gb' && sz < GB) return false;
      }

      if (filters.dateRange !== 'all') {
        const ts = new Date(file.createdAt).getTime();
        if (filters.dateRange === 'today' && ts < startOfToday) return false;
        if (filters.dateRange === 'last7days' && ts < Date.now() - 7 * 86400000) return false;
        if (filters.dateRange === 'last30days' && ts < Date.now() - 30 * 86400000) return false;
        if (filters.dateRange === 'thisYear' && ts < startOfYear) return false;
      }

      return true;
    });

    // Sort files
    const effectiveSortField =
      scope === 'recent' && filters.sortField === 'name'
        ? 'createdAt'
        : filters.sortField;
    const dir = filters.sortDirection === 'asc' ? 1 : -1;

    filteredFiles.sort((a, b) => {
      if (effectiveSortField === 'name') {
        return a.originalName.localeCompare(b.originalName) * dir;
      }
      if (effectiveSortField === 'size') {
        return (a.size - b.size) * dir;
      }
      if (effectiveSortField === 'downloadCount') {
        return (a.downloadCount - b.downloadCount) * dir;
      }
      if (effectiveSortField === 'updatedAt') {
        return a.updatedAt.localeCompare(b.updatedAt) * dir;
      }
      return a.createdAt.localeCompare(b.createdAt) * dir;
    });

    // Compute visible subfolders for folder-hierarchical scopes ('all', 'private', 'public')
    const folderMap = new Map<
      string,
      {
        path: string;
        name: string;
        repositories: Set<string>;
        visibilities: Set<FileVisibility>;
        explicitFolders: VirtualFolder[];
      }
    >();

    if (!hasActiveSearchOrGlobalFilter) {
      const acceptVis = (v: FileVisibility) => {
        if (scope === 'private') return v === 'private';
        if (scope === 'public') return v === 'public';
        return true;
      };

      const registerSubfolder = (
        childPath: string,
        repo: string,
        vis: FileVisibility,
        explicit?: VirtualFolder
      ) => {
        const key = childPath.toLowerCase();
        const segments = childPath.split('/').filter(Boolean);
        const name = segments[segments.length - 1] || childPath;
        const existing = folderMap.get(key) || {
          path: childPath,
          name,
          repositories: new Set<string>(),
          visibilities: new Set<FileVisibility>(),
          explicitFolders: [],
        };
        existing.repositories.add(repo);
        existing.visibilities.add(vis);
        if (explicit) existing.explicitFolders.push(explicit);
        folderMap.set(key, existing);
      };

      // 1. From explicit VirtualFolder records
      for (const vf of allFolders) {
        if (!acceptVis(vf.visibility)) continue;
        if (filters.repository !== 'all' && vf.repository !== filters.repository) continue;
        if (normalizeFolderPath(vf.parentPath) === normCurrentFolder) {
          registerSubfolder(normalizeFolderPath(vf.path), vf.repository, vf.visibility, vf);
        }
      }

      // 2. Also synthesize immediate child folders from file paths so uploaded folder trees always render
      const prefix = normCurrentFolder === '/' ? '/' : `${normCurrentFolder}/`;
      for (const f of allFiles) {
        if (!acceptVis(f.visibility)) continue;
        if (filters.repository !== 'all' && f.repository !== filters.repository) continue;
        const fp = normalizeFolderPath(f.folderPath);
        if (fp !== normCurrentFolder && fp.startsWith(prefix)) {
          const remainder = fp.slice(prefix.length);
          const nextSeg = remainder.split('/')[0];
          if (nextSeg) {
            const immediateChildPath =
              normCurrentFolder === '/'
                ? `/${nextSeg}`
                : `${normCurrentFolder}/${nextSeg}`;
            registerSubfolder(immediateChildPath, f.repository, f.visibility);
          }
        }
      }
    }

    const visibleFolders = Array.from(folderMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const finalFiles =
      scope === 'recent' ? filteredFiles.slice(0, 100) : filteredFiles;

    return {
      files: finalFiles,
      folders: visibleFolders,
    };
  }, [
    allFiles,
    allFolders,
    scope,
    normCurrentFolder,
    filters,
    hasActiveSearchOrGlobalFilter,
  ]);
}
