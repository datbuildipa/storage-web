export const APP_NAME = 'GitHub Storage Manager';
export const APP_VERSION = '1.0.0';

export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_UPLOADS_BASE = 'https://uploads.github.com';
export const GITHUB_API_VERSION = '2022-11-28';

// GitHub Release Asset limits (official GitHub documentation)
export const MAX_RELEASE_ASSETS = 1000;
// Soft safety threshold for new batch allocation when nearing 1000
export const MAX_ASSET_SIZE_BYTES = 2 * 1024 * 1024 * 1024 - 1; // Strictly under 2 GiB (2,147,483,647 bytes)

// Managed release marker so software releases are never modified or deleted
export const MANAGED_RELEASE_MARKER = '<!-- github-storage-manager:managed-release:v1 -->';
export const DEFAULT_RELEASE_PREFIX = 'storage';

// Metadata path inside each storage repository (private metadata stays strictly in private repo)
export const METADATA_FILE_PATH = '.github-storage/metadata.v1.json';
export const METADATA_SCHEMA_VERSION = 1;

// IndexedDB database constants
export const IDB_NAME = 'github-storage-manager-db';
export const IDB_VERSION = 2;

// Web Crypto Vault PBKDF2 + AES-256-GCM parameters (OWASP recommendation)
export const VAULT_PBKDF2_ITERATIONS = 310_000;
export const VAULT_SALT_BYTES = 16;
export const VAULT_IV_BYTES = 12;

// Chunk size for streaming SHA-256 computation without loading large files into RAM
export const HASH_CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const AUTO_CHECKSUM_MAX_BYTES = 256 * 1024 * 1024; // Compute SHA-256 automatically up to 256 MiB, optional above
