export type FileVisibility = 'private' | 'public';

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'archive'
  | 'executable'
  | 'code'
  | 'other';

export type DuplicateResolutionStrategy = 'ask' | 'skip' | 'replace' | 'rename';

export type ReleaseRotationStrategy = 'monthly' | 'continuous';

export type AppLanguage = 'vi' | 'en';

export type AppTheme = 'light' | 'dark' | 'system';

export type TransportMode = 'auto' | 'direct' | 'custom_relay';

export interface StorageRepoConfig {
  id: string; // owner/repo
  owner: string;
  name: string;
  fullName: string; // owner/repo
  visibility: FileVisibility;
  isDefault: boolean;
  defaultBranch: string;
  addedAt: string;
  lastSyncedAt?: string;
}

export interface StorageFileItem {
  id: string; // UUID v4 independent of filename
  originalName: string;
  assetName: string;
  size: number;
  mimeType: string;
  visibility: FileVisibility;
  repository: string; // owner/repo
  releaseId: number;
  releaseTag: string;
  assetId: number;
  /**
   * Only populated for 'public' files. Strictly null for 'private' files
   * to prevent exposing or generating public URLs for private files.
   */
  publicDownloadUrl: string | null;
  apiAssetUrl: string;
  folderPath: string; // Normalized virtual folder path, e.g. "/" or "/Documents/2026"
  createdAt: string;
  updatedAt: string;
  isFavorite: boolean;
  checksum: string | null; // SHA-256 hex digest when available
  downloadCount: number; // Updated from live GitHub Release Asset data
}

export interface VirtualFolder {
  id: string;
  name: string;
  path: string; // e.g. "/Projects/Design"
  parentPath: string; // e.g. "/Projects"
  repository: string; // owner/repo
  visibility: FileVisibility;
  createdAt: string;
  updatedAt: string;
}

export interface DeletedTombstone {
  id: string;
  deletedAt: string;
}

export interface RepositoryMetadataDocument {
  schemaVersion: number;
  repository: string;
  visibility: FileVisibility;
  updatedAt: string;
  files: StorageFileItem[];
  folders: VirtualFolder[];
  tombstones: DeletedTombstone[];
}

export interface AppSettings {
  webSourceRepository: string; // e.g. owner/storage-web to prevent storing user files there
  defaultUploadVisibility: FileVisibility; // Defaults to 'private'
  concurrentUploads: number; // 1..6
  duplicateStrategy: DuplicateResolutionStrategy;
  releasePrefix: string; // Default: 'storage'
  releaseStrategy: ReleaseRotationStrategy; // Default: 'monthly' -> storage-YYYY-MM-NNN
  language: AppLanguage;
  theme: AppTheme;
  computeChecksumOnUpload: boolean;
  transportMode: TransportMode;
  customRelayUrl: string; // Optional user self-hosted Worker URL (must be https, never 3rd party default)
}

export type UploadTaskStatus =
  | 'queued'
  | 'checking'
  | 'hashing'
  | 'preparing_release'
  | 'uploading'
  | 'syncing_metadata'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface UploadTaskItem {
  id: string;
  file: File;
  originalName: string;
  folderPath: string;
  visibility: FileVisibility;
  repository: string; // owner/repo
  status: UploadTaskStatus;
  bytesUploaded: number;
  totalBytes: number;
  progress: number; // 0..100
  speedBps: number; // Bytes per second
  etaSeconds: number | null;
  errorMessage?: string;
  checksum?: string | null;
  replaceExistingFileId?: string;
  resultFileId?: string;
  startedAt?: number;
  completedAt?: number;
}

export type SortField = 'name' | 'size' | 'createdAt' | 'updatedAt' | 'downloadCount';
export type SortDirection = 'asc' | 'desc';
export type ViewMode = 'grid' | 'list';

export type SizeFilterRange = 'all' | 'lt1mb' | '1to10mb' | '10to100mb' | '100mbto1gb' | 'gt1gb';
export type DateFilterRange = 'all' | 'today' | 'last7days' | 'last30days' | 'thisYear';

export interface FileFilterState {
  search: string;
  category: FileCategory | 'all';
  sizeRange: SizeFilterRange;
  dateRange: DateFilterRange;
  repository: string | 'all';
  sortField: SortField;
  sortDirection: SortDirection;
}

export interface TransportCapabilities {
  localViteRelayAvailable: boolean;
  customRelayConfigured: boolean;
  directApiReachable: boolean;
  directUploadCorsBlocked: boolean;
  checkedAt: string | null;
}
