import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  CheckSquare,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Folder,
  FolderInput,
  FolderPlus,
  Globe,
  Grid2X2,
  Home,
  Info,
  List,
  Loader2,
  Lock,
  MoreVertical,
  Pencil,
  Share2,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/primitives';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/menus';
import { FileTypeIcon } from '@/components/common/FileTypeIcon';
import { FilePreviewModal } from '@/features/files/FilePreviewModal';
import { FileDetailsDialog } from '@/features/files/FileDetailsDialog';
import { VisibilityTransferDialog } from '@/features/files/VisibilityTransferDialog';
import { ShareFileDialog } from '@/features/share/ShareFileDialog';
import { QuickUploadDialog } from '@/features/upload/QuickUploadDialog';
import { fileManagerService } from '@/services/file-manager.service';
import { uploadService } from '@/services/upload.service';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import {
  useFilteredFiles,
  type FileViewScope,
} from '@/hooks/useFilteredFiles';
import { useTranslation } from '@/hooks/useTranslation';
import {
  formatBytes,
  formatDateTime,
  isBrowserPreviewable,
  normalizeFolderPath,
} from '@/utils/format';
import type {
  DateFilterRange,
  FileCategory,
  FileFilterState,
  FileVisibility,
  SizeFilterRange,
  SortField,
  StorageFileItem,
  ViewMode,
  VirtualFolder,
} from '@/types/storage';

export function FilesPage({ scope }: { scope: FileViewScope }) {
  const { t, language } = useTranslation();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') || '';

  const repositories = useStorageStore((s) => s.repositories);
  const filesByRepo = useStorageStore((s) => s.filesByRepo);
  const foldersByRepo = useStorageStore((s) => s.foldersByRepo);
  const isSyncing = useStorageStore((s) => s.isSyncing);
  const reloadRepoFromCache = useStorageStore((s) => s.reloadRepoFromCache);
  const defaultUploadVis = useSettingsStore(
    (s) => s.settings.defaultUploadVisibility
  );

  const [currentFolder, setCurrentFolder] = useState<string>('/');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDragOver, setIsDragOver] = useState(false);
  const [isWorking, setIsWorking] = useState(false);

  const [filters, setFilters] = useState<FileFilterState>({
    search: urlQuery,
    category: 'all',
    sizeRange: 'all',
    dateRange: 'all',
    repository: 'all',
    sortField: scope === 'recent' ? 'createdAt' : 'name',
    sortDirection: scope === 'recent' ? 'desc' : 'asc',
  });

  // Sync URL query param -> filter state
  useEffect(() => {
    setFilters((prev) =>
      prev.search === urlQuery ? prev : { ...prev, search: urlQuery }
    );
  }, [urlQuery]);

  // Reset folder & selection when switching sidebar scope
  useEffect(() => {
    setCurrentFolder('/');
    setSelectedIds(new Set());
    setFilters((prev) => ({
      ...prev,
      sortField: scope === 'recent' ? 'createdAt' : 'name',
      sortDirection: scope === 'recent' ? 'desc' : 'asc',
    }));
  }, [scope]);

  // Dialog states
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<StorageFileItem | null>(null);
  const [detailsFile, setDetailsFile] = useState<StorageFileItem | null>(null);
  const [transferFile, setTransferFile] = useState<StorageFileItem | null>(null);
  const [shareFile, setShareFile] = useState<StorageFileItem | null>(null);

  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderRepo, setNewFolderRepo] = useState('');

  const [renameTarget, setRenameTarget] = useState<
    | { kind: 'file'; file: StorageFileItem }
    | { kind: 'folder'; path: string; name: string; repositories: string[] }
    | null
  >(null);
  const [renameValue, setRenameValue] = useState('');

  const [moveFilesTarget, setMoveFilesTarget] = useState<
    StorageFileItem[] | null
  >(null);
  const [moveDestinationPath, setMoveDestinationPath] = useState('/');

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'files'; files: StorageFileItem[] }
    | { kind: 'folder'; path: string; name: string; repositories: string[] }
    | null
  >(null);

  const allFiles = useMemo(() => {
    const out: StorageFileItem[] = [];
    for (const repo of repositories) {
      out.push(...(filesByRepo[repo.fullName] || []));
    }
    return out;
  }, [repositories, filesByRepo]);

  const allFolders = useMemo(() => {
    const out: VirtualFolder[] = [];
    for (const repo of repositories) {
      out.push(...(foldersByRepo[repo.fullName] || []));
    }
    return out;
  }, [repositories, foldersByRepo]);

  const { files: visibleFiles, folders: visibleFolders } = useFilteredFiles({
    allFiles,
    allFolders,
    scope,
    currentFolderPath: currentFolder,
    filters,
  });

  const selectedFiles = useMemo(
    () => visibleFiles.filter((f) => selectedIds.has(f.id)),
    [visibleFiles, selectedIds]
  );

  // Virtualizer for List View so 10,000+ files scroll at 60fps
  const listParentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: visibleFiles.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 56,
    overscan: 12,
    initialRect: { width: 1000, height: 640 },
  });

  const toggleSelectFile = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (
      visibleFiles.length > 0 &&
      selectedIds.size === visibleFiles.length
    ) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleFiles.map((f) => f.id)));
    }
  };

  const breadcrumbs = useMemo(() => {
    const norm = normalizeFolderPath(currentFolder);
    if (norm === '/') return [];
    const parts = norm.split('/').filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: `/${parts.slice(0, idx + 1).join('/')}`,
    }));
  }, [currentFolder]);

  const allAvailableFolderPaths = useMemo(() => {
    const set = new Set<string>(['/']);
    for (const f of allFolders) set.add(normalizeFolderPath(f.path));
    for (const f of allFiles) set.add(normalizeFolderPath(f.folderPath));
    return Array.from(set).sort();
  }, [allFolders, allFiles]);

  const copyPublicLink = (file: StorageFileItem) => {
    if (file.visibility !== 'public' || !file.publicDownloadUrl) {
      toast.info(t.files.privateLinkDisabled);
      return;
    }
    void navigator.clipboard.writeText(file.publicDownloadUrl);
    toast.success(t.common.copied);
  };

  const handleToggleFavorite = async (files: StorageFileItem[]) => {
    if (files.length === 0) return;
    const targetVal = !files.every((f) => f.isFavorite);
    try {
      await fileManagerService.toggleFavoriteFiles(files, targetVal);
      const repos = new Set(files.map((f) => f.repository));
      for (const r of repos) await reloadRepoFromCache(r);
      toast.success(
        targetVal ? 'Đã thêm vào Yêu thích' : 'Đã gỡ khỏi Yêu thích'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Thao tác thất bại');
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    const fallbackVis: FileVisibility =
      scope === 'public'
        ? 'public'
        : scope === 'private'
          ? 'private'
          : defaultUploadVis;
    const matchingRepo =
      repositories.find((r) => r.fullName === newFolderRepo) ||
      repositories.find((r) => r.visibility === fallbackVis && r.isDefault) ||
      repositories[0];

    if (!matchingRepo) {
      toast.error('Chưa có Repository lưu trữ nào được cấu hình.');
      return;
    }

    setIsWorking(true);
    try {
      await fileManagerService.createVirtualFolder({
        repository: matchingRepo.fullName,
        visibility: matchingRepo.visibility,
        parentPath: currentFolder,
        folderName: newFolderName,
      });
      await reloadRepoFromCache(matchingRepo.fullName);
      setNewFolderName('');
      setCreateFolderOpen(false);
      toast.success('Đã tạo thư mục ảo và đồng bộ Metadata');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Không thể tạo thư mục');
    } finally {
      setIsWorking(false);
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    setIsWorking(true);
    try {
      if (renameTarget.kind === 'file') {
        await fileManagerService.renameFile(renameTarget.file, renameValue);
        await reloadRepoFromCache(renameTarget.file.repository);
      } else {
        for (const repoName of renameTarget.repositories) {
          const repoCfg = repositories.find((r) => r.fullName === repoName);
          if (repoCfg) {
            await fileManagerService.renameVirtualFolder({
              repository: repoCfg.fullName,
              visibility: repoCfg.visibility,
              oldPath: renameTarget.path,
              newName: renameValue,
            });
            await reloadRepoFromCache(repoCfg.fullName);
          }
        }
      }
      setRenameTarget(null);
      toast.success('Đã cập nhật tên thành công');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Đổi tên thất bại');
    } finally {
      setIsWorking(false);
    }
  };

  const handleConfirmMove = async () => {
    if (!moveFilesTarget || moveFilesTarget.length === 0) return;
    setIsWorking(true);
    try {
      await fileManagerService.moveFilesToFolder(
        moveFilesTarget,
        moveDestinationPath
      );
      const repos = new Set(moveFilesTarget.map((f) => f.repository));
      for (const r of repos) await reloadRepoFromCache(r);
      setMoveFilesTarget(null);
      setSelectedIds(new Set());
      toast.success('Đã di chuyển file thành công');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Di chuyển thất bại');
    } finally {
      setIsWorking(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsWorking(true);
    try {
      if (deleteTarget.kind === 'files') {
        await fileManagerService.deleteFiles(deleteTarget.files);
        const repos = new Set(deleteTarget.files.map((f) => f.repository));
        for (const r of repos) await reloadRepoFromCache(r);
        setSelectedIds(new Set());
        toast.success(`Đã xóa ${deleteTarget.files.length} file trên GitHub`);
      } else {
        for (const repoName of deleteTarget.repositories) {
          const repoCfg = repositories.find((r) => r.fullName === repoName);
          if (repoCfg) {
            await fileManagerService.deleteVirtualFolder({
              repository: repoCfg.fullName,
              visibility: repoCfg.visibility,
              folderPath: deleteTarget.path,
              allRepoFiles: filesByRepo[repoCfg.fullName] || [],
            });
            await reloadRepoFromCache(repoCfg.fullName);
          }
        }
        toast.success('Đã xóa thư mục và các asset bên trong');
      }
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Xóa thất bại');
    } finally {
      setIsWorking(false);
    }
  };

  const handleDropOnManager = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const vis: FileVisibility =
      scope === 'public'
        ? 'public'
        : scope === 'private'
          ? 'private'
          : defaultUploadVis;
    try {
      const count = await uploadService.queueDataTransfer({
        dataTransfer: e.dataTransfer,
        baseFolder: currentFolder,
        visibility: vis,
      });
      if (count > 0) {
        toast.success(
          `Đã thêm ${count} file vào hàng đợi (${vis.toUpperCase()} -> ${currentFolder})`
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi tải lên kéo thả');
    }
  };

  const pageTitle =
    scope === 'private'
      ? t.nav.privateFiles
      : scope === 'public'
        ? t.nav.publicFiles
        : scope === 'recent'
          ? t.nav.recentFiles
          : scope === 'favorites'
            ? t.nav.favorites
            : scope === 'shared'
              ? t.nav.sharedFiles
              : t.nav.allFiles;

  const renderFileMenuItems = (file: StorageFileItem, isContextMenu: boolean) => {
    const Item = isContextMenu ? ContextMenuItem : DropdownMenuItem;
    const Sep = isContextMenu ? ContextMenuSeparator : DropdownMenuSeparator;
    const previewable = isBrowserPreviewable(file.originalName, file.mimeType);

    return (
      <>
        {previewable && (
          <Item onClick={() => setPreviewFile(file)}>
            <Eye />
            <span>{t.common.preview}</span>
          </Item>
        )}
        <Item onClick={() => setShareFile(file)}>
          <Share2 />
          <span>{t.common.share}</span>
        </Item>
        <Item onClick={() => void fileManagerService.downloadFile(file)}>
          <Download />
          <span>{t.common.download}</span>
        </Item>
        {file.visibility === 'public' && file.publicDownloadUrl && (
          <Item onClick={() => copyPublicLink(file)}>
            <Copy />
            <span>{t.common.copyLink}</span>
          </Item>
        )}
        <Sep />
        <Item onClick={() => void handleToggleFavorite([file])}>
          <Star
            className={file.isFavorite ? 'fill-amber-400 text-amber-400' : ''}
          />
          <span>
            {file.isFavorite ? t.common.unfavorite : t.common.favorite}
          </span>
        </Item>
        <Item
          onClick={() => {
            setRenameTarget({ kind: 'file', file });
            setRenameValue(file.originalName);
          }}
        >
          <Pencil />
          <span>{t.common.rename}</span>
        </Item>
        <Item
          onClick={() => {
            setMoveFilesTarget([file]);
            setMoveDestinationPath(file.folderPath);
          }}
        >
          <FolderInput />
          <span>{t.common.move}</span>
        </Item>
        <Item onClick={() => setTransferFile(file)}>
          {file.visibility === 'private' ? <Globe /> : <Lock />}
          <span>
            {file.visibility === 'private'
              ? 'Chuyển sang Public'
              : 'Chuyển sang Private'}
          </span>
        </Item>
        <Item onClick={() => setDetailsFile(file)}>
          <Info />
          <span>{t.common.details}</span>
        </Item>
        <Sep />
        <Item
          onClick={() => setDeleteTarget({ kind: 'files', files: [file] })}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 />
          <span>{t.common.delete}</span>
        </Item>
      </>
    );
  };

  return (
    <div
      className="relative flex min-h-[calc(100vh-7.5rem)] flex-col space-y-4"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={(e) => void handleDropOnManager(e)}
    >
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px]">
          <div className="rounded-xl bg-card px-6 py-4 text-center shadow-xl">
            <Upload className="mx-auto mb-2 h-8 w-8 text-primary" />
            <p className="text-sm font-semibold">
              Thả file hoặc thư mục để tải lên "{currentFolder}"
            </p>
          </div>
        </div>
      )}

      {/* Header & Folder Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{pageTitle}</h1>
          {!['recent', 'favorites', 'shared'].includes(scope) && (
            <nav className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <button
                type="button"
                onClick={() => setCurrentFolder('/')}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-accent hover:text-foreground"
              >
                <Home className="h-3.5 w-3.5" />
                <span>{t.files.rootFolder}</span>
              </button>
              {breadcrumbs.map((bc) => (
                <div key={bc.path} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5" />
                  <button
                    type="button"
                    onClick={() => setCurrentFolder(bc.path)}
                    className="rounded px-1.5 py-0.5 font-medium hover:bg-accent hover:text-foreground"
                  >
                    {bc.name}
                  </button>
                </div>
              ))}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!['recent', 'favorites', 'shared'].includes(scope) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNewFolderRepo(repositories[0]?.fullName || '');
                setCreateFolderOpen(true);
              }}
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t.common.newFolder}</span>
            </Button>
          )}
          <Button size="sm" onClick={() => setUploadDialogOpen(true)}>
            <Upload className="h-4 w-4" />
            <span>{t.common.upload}</span>
          </Button>
        </div>
      </div>

      {/* Filters, Sort & View Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filters.category}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                category: e.target.value as FileCategory | 'all',
              }))
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            {(
              [
                'all',
                'image',
                'video',
                'audio',
                'document',
                'archive',
                'executable',
                'code',
                'other',
              ] as const
            ).map((cat) => (
              <option key={cat} value={cat}>
                {t.files.categories[cat]}
              </option>
            ))}
          </select>

          <select
            value={filters.sizeRange}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                sizeRange: e.target.value as SizeFilterRange,
              }))
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            {(
              [
                'all',
                'lt1mb',
                '1to10mb',
                '10to100mb',
                '100mbto1gb',
                'gt1gb',
              ] as const
            ).map((sz) => (
              <option key={sz} value={sz}>
                {t.files.sizes[sz]}
              </option>
            ))}
          </select>

          <select
            value={filters.dateRange}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                dateRange: e.target.value as DateFilterRange,
              }))
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            {(
              ['all', 'today', 'last7days', 'last30days', 'thisYear'] as const
            ).map((dt) => (
              <option key={dt} value={dt}>
                {t.files.dates[dt]}
              </option>
            ))}
          </select>

          <select
            value={filters.repository}
            onChange={(e) =>
              setFilters((f) => ({ ...f, repository: e.target.value }))
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            <option value="all">{t.files.filterRepo}: {t.common.all}</option>
            {repositories.map((r) => (
              <option key={r.fullName} value={r.fullName}>
                {r.fullName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filters.sortField}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                sortField: e.target.value as SortField,
              }))
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            <option value="name">{t.files.sortName}</option>
            <option value="size">{t.files.sortSize}</option>
            <option value="createdAt">{t.files.sortCreated}</option>
            <option value="updatedAt">{t.files.sortUpdated}</option>
            <option value="downloadCount">{t.files.sortDownloads}</option>
          </select>

          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() =>
              setFilters((f) => ({
                ...f,
                sortDirection: f.sortDirection === 'asc' ? 'desc' : 'asc',
              }))
            }
            title={filters.sortDirection.toUpperCase()}
          >
            {filters.sortDirection === 'asc' ? (
              <ArrowUpAZ className="h-4 w-4" />
            ) : (
              <ArrowDownAZ className="h-4 w-4" />
            )}
          </Button>

          <div className="flex rounded-md border border-input p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded p-1 ${
                viewMode === 'list'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title={t.files.listView}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded p-1 ${
                viewMode === 'grid'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title={t.files.gridView}
            >
              <Grid2X2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Action Toolbar */}
      {selectedFiles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3 font-medium">
            <CheckSquare className="h-4 w-4 text-primary" />
            <span>
              {t.files.selectedCount.replace(
                '{count}',
                String(selectedFiles.length)
              )}
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-primary underline"
            >
              {t.common.clearSelection}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleToggleFavorite(selectedFiles)}
            >
              <Star className="h-3.5 w-3.5" />
              {t.common.favorite}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setMoveFilesTarget(selectedFiles);
                setMoveDestinationPath(currentFolder);
              }}
            >
              <FolderInput className="h-3.5 w-3.5" />
              {t.common.move}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() =>
                setDeleteTarget({ kind: 'files', files: selectedFiles })
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.common.delete}
            </Button>
          </div>
        </div>
      )}

      {/* Virtual Folders Section */}
      {visibleFolders.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {visibleFolders.map((folder) => {
            const repoList = Array.from(folder.repositories);
            return (
              <ContextMenu key={folder.path}>
                <ContextMenuTrigger asChild>
                  <div
                    onDoubleClick={() => setCurrentFolder(folder.path)}
                    onClick={() => setCurrentFolder(folder.path)}
                    className="group flex cursor-pointer items-center justify-between rounded-xl border border-border bg-card px-3.5 py-3 transition-colors hover:border-primary/50 hover:bg-accent/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Folder className="h-5 w-5 shrink-0 fill-amber-400/20 text-amber-500" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {folder.name}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {repoList.join(', ')}
                        </p>
                      </div>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 opacity-70 group-hover:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenameTarget({
                              kind: 'folder',
                              path: folder.path,
                              name: folder.name,
                              repositories: repoList,
                            });
                            setRenameValue(folder.name);
                          }}
                        >
                          <Pencil />
                          <span>{t.common.rename}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({
                              kind: 'folder',
                              path: folder.path,
                              name: folder.name,
                              repositories: repoList,
                            });
                          }}
                        >
                          <Trash2 />
                          <span>{t.common.delete}</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onClick={() => setCurrentFolder(folder.path)}>
                    <Folder />
                    <span>Open</span>
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => {
                      setRenameTarget({
                        kind: 'folder',
                        path: folder.path,
                        name: folder.name,
                        repositories: repoList,
                      });
                      setRenameValue(folder.name);
                    }}
                  >
                    <Pencil />
                    <span>{t.common.rename}</span>
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'folder',
                        path: folder.path,
                        name: folder.name,
                        repositories: repoList,
                      })
                    }
                  >
                    <Trash2 />
                    <span>{t.common.delete}</span>
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      )}

      {/* Files Content Area */}
      {isSyncing && allFiles.length === 0 ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : visibleFiles.length === 0 && visibleFolders.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Folder className="h-7 w-7 text-muted-foreground" />
          </div>
          <h3 className="text-base font-semibold">{t.files.emptyTitle}</h3>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {t.files.emptyDesc}
          </p>
          <Button
            className="mt-5"
            size="sm"
            onClick={() => setUploadDialogOpen(true)}
          >
            <Upload className="h-4 w-4" />
            {t.common.upload}
          </Button>
        </div>
      ) : visibleFiles.length > 0 && viewMode === 'list' ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {/* Table Header */}
          <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-border bg-muted/40 px-3.5 py-2.5 text-xs font-medium text-muted-foreground lg:grid-cols-[2rem_minmax(12rem,1fr)_5.75rem_5.5rem_8.5rem_5.75rem]">
            <div>
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input accent-primary"
                checked={
                  visibleFiles.length > 0 &&
                  selectedIds.size === visibleFiles.length
                }
                onChange={toggleSelectAll}
              />
            </div>
            <div>{t.files.sortName}</div>
            <div className="hidden lg:block">Visibility</div>
            <div className="hidden lg:block">{t.files.sortSize}</div>
            <div className="hidden lg:block">{t.files.sortCreated}</div>
            <div className="text-right">{t.common.actions}</div>
          </div>

          {/* Virtualized Rows Container */}
          <div
            ref={listParentRef}
            className="max-h-[calc(100vh-19rem)] overflow-y-auto"
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const file = visibleFiles[virtualRow.index];
                if (!file) return null;
                const isSelected = selectedIds.has(file.id);

                return (
                  <ContextMenu key={file.id}>
                    <ContextMenuTrigger asChild>
                      <div
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: `${virtualRow.size}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                        onDoubleClick={() =>
                          isBrowserPreviewable(file.originalName, file.mimeType)
                            ? setPreviewFile(file)
                            : setDetailsFile(file)
                        }
                        className={`grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-border/60 px-3.5 text-sm transition-colors hover:bg-accent/40 lg:grid-cols-[2rem_minmax(12rem,1fr)_5.75rem_5.5rem_8.5rem_5.75rem] ${
                          isSelected ? 'bg-primary/5' : ''
                        }`}
                      >
                        <div>
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-input accent-primary"
                            checked={isSelected}
                            onChange={() => toggleSelectFile(file.id)}
                          />
                        </div>

                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileTypeIcon
                            filename={file.originalName}
                            mimeType={file.mimeType}
                            className="h-5 w-5 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium text-foreground">
                                {file.originalName}
                              </span>
                              {file.isFavorite && (
                                <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                              )}
                            </div>
                            <p className="truncate text-[11px] text-muted-foreground">
                              <span className="lg:hidden">
                                {formatBytes(file.size)} • {file.visibility} •{' '}
                              </span>
                              {file.repository} • {file.folderPath}
                            </p>
                          </div>
                        </div>

                        <div className="hidden lg:block">
                          <Badge variant={file.visibility}>
                            {file.visibility === 'private' ? (
                              <>
                                <Lock className="h-3 w-3" /> Private
                              </>
                            ) : (
                              <>
                                <Globe className="h-3 w-3" /> Public
                              </>
                            )}
                          </Badge>
                        </div>

                        <div className="hidden text-xs text-muted-foreground lg:block">
                          {formatBytes(file.size)}
                        </div>

                        <div className="hidden text-xs text-muted-foreground lg:block">
                          {formatDateTime(file.createdAt, language)}
                        </div>

                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => setShareFile(file)}
                            title={t.common.share}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </Button>
                          {file.visibility === 'public' &&
                            file.publicDownloadUrl && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => copyPublicLink(file)}
                                title={t.common.copyLink}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() =>
                              void fileManagerService.downloadFile(file)
                            }
                            title={t.common.download}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {renderFileMenuItems(file, false)}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      {renderFileMenuItems(file, true)}
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Grid View */
        <div className="grid gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visibleFiles.map((file) => {
            const isSelected = selectedIds.has(file.id);
            return (
              <ContextMenu key={file.id}>
                <ContextMenuTrigger asChild>
                  <div
                    onDoubleClick={() =>
                      isBrowserPreviewable(file.originalName, file.mimeType)
                        ? setPreviewFile(file)
                        : setDetailsFile(file)
                    }
                    className={`group flex flex-col justify-between rounded-xl border bg-card p-3.5 transition-all hover:border-primary/50 hover:shadow-md ${
                      isSelected ? 'border-primary ring-1 ring-primary' : 'border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                        checked={isSelected}
                        onChange={() => toggleSelectFile(file.id)}
                      />
                      <div className="flex items-center gap-1">
                        <Badge variant={file.visibility}>
                          {file.visibility}
                        </Badge>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {renderFileMenuItems(file, false)}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>

                    <div className="my-4 flex flex-col items-center text-center">
                      <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-xl bg-muted/60">
                        <FileTypeIcon
                          filename={file.originalName}
                          mimeType={file.mimeType}
                          className="h-6 w-6"
                        />
                      </div>
                      <p
                        className="line-clamp-2 w-full break-words text-xs font-medium"
                        title={file.originalName}
                      >
                        {file.originalName}
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
                      <span>{formatBytes(file.size)}</span>
                      <div className="flex items-center gap-1">
                        {file.isFavorite && (
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        )}
                        <button
                          type="button"
                          onClick={() => setShareFile(file)}
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                          title={t.common.share}
                        >
                          <Share2 className="h-3 w-3" />
                        </button>
                        {file.visibility === 'public' &&
                          file.publicDownloadUrl && (
                            <button
                              type="button"
                              onClick={() => copyPublicLink(file)}
                              className="rounded p-1 hover:bg-accent hover:text-foreground"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            void fileManagerService.downloadFile(file)
                          }
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  {renderFileMenuItems(file, true)}
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      )}

      {/* Upload Dialog scoped to current virtual folder */}
      <QuickUploadDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        initialFolder={currentFolder}
        initialVisibility={
          scope === 'public'
            ? 'public'
            : scope === 'private'
              ? 'private'
              : undefined
        }
      />

      {/* Preview, Details, Share & Private<->Public Transfer Modals */}
      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
      />
      <FileDetailsDialog
        file={detailsFile}
        onClose={() => setDetailsFile(null)}
        onShare={(f) => setShareFile(f)}
      />
      <VisibilityTransferDialog
        file={transferFile}
        onClose={() => setTransferFile(null)}
      />
      <ShareFileDialog
        file={shareFile}
        onClose={() => setShareFile(null)}
      />

      {/* Create Virtual Folder Dialog */}
      <Dialog open={createFolderOpen} onOpenChange={setCreateFolderOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.files.createFolderTitle}</DialogTitle>
            <DialogDescription>Parent: {currentFolder}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Repository
              </label>
              <select
                value={newFolderRepo}
                onChange={(e) => setNewFolderRepo(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {repositories.map((r) => (
                  <option key={r.fullName} value={r.fullName}>
                    {r.fullName} ({r.visibility})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t.files.folderNameLabel}
              </label>
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t.files.folderNamePlaceholder}
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCreateFolderOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              disabled={isWorking || !newFolderName.trim()}
              onClick={() => void handleCreateFolder()}
            >
              {isWorking && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && setRenameTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.files.renameTitle}</DialogTitle>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={isWorking || !renameValue.trim()}
              onClick={() => void handleConfirmRename()}
            >
              {isWorking && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move to Virtual Folder Dialog */}
      <Dialog
        open={Boolean(moveFilesTarget)}
        onOpenChange={(open) => !open && setMoveFilesTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.files.moveTitle}</DialogTitle>
            <DialogDescription>
              {moveFilesTarget?.length || 0} item(s)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <select
              value={moveDestinationPath}
              onChange={(e) => setMoveDestinationPath(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {allAvailableFolderPaths.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <Input
              value={moveDestinationPath}
              onChange={(e) => setMoveDestinationPath(e.target.value)}
              placeholder="/Custom/Folder/Path"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveFilesTarget(null)}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={isWorking}
              onClick={() => void handleConfirmMove()}
            >
              {isWorking && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.move}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && !isWorking && setDeleteTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {t.files.deleteConfirmTitle}
            </DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              {t.files.deleteConfirmDesc}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isWorking}
              onClick={() => setDeleteTarget(null)}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="destructive"
              disabled={isWorking}
              onClick={() => void handleConfirmDelete()}
            >
              {isWorking && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.delete}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
