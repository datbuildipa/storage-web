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

export type ShortLinkProviderId =
  | 'direct'
  | 'shortio'
  | 'tinyurl'
  | 'bitly'
  | 'dub'
  | 'custom';

export interface ShortLinkSettings {
  provider: ShortLinkProviderId;
  domain: string; // Optional custom branded domain (e.g. for Short.io, Bitly, Dub, TinyURL)
  customEndpointUrl: string; // For 'custom' provider
  shortIoUsePublicEndpoint: boolean; // Uses CORS-friendly api.short.io/links/public when true
}

export interface FileShareMetadata {
  isShared: boolean;
  sharedAt: string;
  shortUrl?: string | null;
  shortProvider?: ShortLinkProviderId | null;
  preferredLinkMode?: 'landing' | 'direct';
}

export interface EncryptedVaultRecord {
  id: 'primary';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  cipher: 'AES-256-GCM';
  iterations: number;
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
  accountLoginHint?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Sensitive secrets decrypted ONLY into volatile RAM, or encrypted via AES-256-GCM in IndexedDB.
 * NEVER stored in plaintext anywhere on disk.
 */
export interface VaultSecretsPayload {
  githubToken: string;
  shortLinkApiKeys: Partial<Record<ShortLinkProviderId, string>>;
  secureShareAdminToken?: string;
}

export interface SecureSharePolicy {
  password?: string;
  expiresInHours?: number | null; // null = no expiration
  maxDownloads?: number | null; // null = unlimited
}

export interface SecureShareLinkRecord {
  shareCode: string;
  shareUrl: string;
  fileId: string;
  fileName: string;
  size: number;
  repository: string;
  assetId: number;
  hasPassword: boolean;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  revoked: boolean;
  createdAt: string;
}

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
  shareInfo?: FileShareMetadata | null;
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
  autoLockMinutes: number; // 0 = manual lock only; >0 = lock RAM session after N minutes idle
  shortLink: ShortLinkSettings; // Non-sensitive provider config (API keys stay strictly in RAM / Encrypted Vault)
  secureShareWorkerUrl: string; // Optional Cloudflare Worker backend for Section 22 Private Secure Share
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
