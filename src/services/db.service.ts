import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_RELEASE_PREFIX,
  IDB_NAME,
  IDB_VERSION,
} from '@/config/constants';
import type {
  AppSettings,
  EncryptedVaultRecord,
  RepositoryMetadataDocument,
  StorageRepoConfig,
} from '@/types/storage';

interface StorageManagerDB extends DBSchema {
  settings: {
    key: string;
    value: AppSettings;
  };
  repositories: {
    key: string; // owner/repo
    value: StorageRepoConfig;
  };
  metadataCache: {
    key: string; // owner/repo
    value: {
      repository: string;
      sha: string | null;
      cachedAt: string;
      doc: RepositoryMetadataDocument;
    };
  };
  encryptedVault: {
    key: 'primary';
    value: EncryptedVaultRecord;
  };
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  webSourceRepository: '',
  defaultUploadVisibility: 'private', // Strictly Private by default per security requirement
  concurrentUploads: 2,
  duplicateStrategy: 'ask',
  releasePrefix: DEFAULT_RELEASE_PREFIX,
  releaseStrategy: 'monthly',
  language: 'vi',
  theme: 'system',
  computeChecksumOnUpload: true,
  transportMode: 'auto',
  customRelayUrl: '',
  autoLockMinutes: 15,
  shortLink: {
    provider: 'direct',
    domain: '',
    customEndpointUrl: '',
    shortIoUsePublicEndpoint: true,
  },
  secureShareWorkerUrl: '',
};

let dbPromise: Promise<IDBPDatabase<StorageManagerDB>> | null = null;

function getDb(): Promise<IDBPDatabase<StorageManagerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<StorageManagerDB>(IDB_NAME, IDB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('repositories')) {
          db.createObjectStore('repositories', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('metadataCache')) {
          db.createObjectStore('metadataCache', { keyPath: 'repository' });
        }
        if (!db.objectStoreNames.contains('encryptedVault')) {
          db.createObjectStore('encryptedVault', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * IndexedDB Service stores non-sensitive settings, repository configurations,
 * cached metadata, and AES-256-GCM encrypted vault ciphertext.
 * NEVER stores plaintext tokens, plaintext API keys, or plaintext passwords.
 */
export const dbService = {
  async getSettings(): Promise<AppSettings> {
    try {
      const db = await getDb();
      const saved = await db.get('settings', 'app-settings');
      if (!saved) return { ...DEFAULT_APP_SETTINGS };
      return {
        ...DEFAULT_APP_SETTINGS,
        ...saved,
        shortLink: {
          ...DEFAULT_APP_SETTINGS.shortLink,
          ...(saved.shortLink || {}),
        },
      };
    } catch {
      return { ...DEFAULT_APP_SETTINGS };
    }
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await getDb();
    await db.put('settings', settings, 'app-settings');
  },

  async getRepositories(): Promise<StorageRepoConfig[]> {
    try {
      const db = await getDb();
      return await db.getAll('repositories');
    } catch {
      return [];
    }
  },

  async saveRepositories(repos: StorageRepoConfig[]): Promise<void> {
    const db = await getDb();
    const tx = db.transaction('repositories', 'readwrite');
    await tx.store.clear();
    for (const repo of repos) {
      await tx.store.put(repo);
    }
    await tx.done;
  },

  async getCachedMetadata(
    repository: string
  ): Promise<{ sha: string | null; cachedAt: string; doc: RepositoryMetadataDocument } | undefined> {
    try {
      const db = await getDb();
      return await db.get('metadataCache', repository);
    } catch {
      return undefined;
    }
  },

  async setCachedMetadata(
    repository: string,
    sha: string | null,
    doc: RepositoryMetadataDocument
  ): Promise<void> {
    const db = await getDb();
    await db.put('metadataCache', {
      repository,
      sha,
      cachedAt: new Date().toISOString(),
      doc,
    });
  },

  async removeCachedMetadata(repository: string): Promise<void> {
    const db = await getDb();
    await db.delete('metadataCache', repository);
  },

  async clearMetadataCache(): Promise<void> {
    const db = await getDb();
    await db.clear('metadataCache');
  },

  async getEncryptedVault(): Promise<EncryptedVaultRecord | undefined> {
    try {
      const db = await getDb();
      return await db.get('encryptedVault', 'primary');
    } catch {
      return undefined;
    }
  },

  async saveEncryptedVault(record: EncryptedVaultRecord): Promise<void> {
    const db = await getDb();
    await db.put('encryptedVault', record);
  },

  async deleteEncryptedVault(): Promise<void> {
    const db = await getDb();
    await db.delete('encryptedVault', 'primary');
  },

  async clearAllLocalData(): Promise<void> {
    const db = await getDb();
    await db.clear('metadataCache');
    await db.clear('repositories');
    await db.clear('settings');
    await db.clear('encryptedVault');
  },
};
