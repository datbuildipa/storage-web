import { create } from 'zustand';
import { githubClient } from '@/api/github-client';
import {
  AUTO_CHECKSUM_MAX_BYTES,
  MAX_ASSET_SIZE_BYTES,
} from '@/config/constants';
import { ensureVirtualFoldersInList } from '@/services/file-manager.service';
import { metadataService } from '@/services/metadata.service';
import { releaseService } from '@/services/release.service';
import {
  repositoryService,
  splitRepoFullName,
} from '@/services/repository.service';
import { useSettingsStore } from '@/stores/settings.store';
import { useStorageStore } from '@/stores/storage.store';
import { computeStreamingSha256, generateUuid } from '@/utils/crypto';
import {
  buildSafeAssetName,
  generateAutoRenamedFilename,
  inferMimeType,
  normalizeFolderPath,
} from '@/utils/format';
import type { ScannedUploadFile } from '@/utils/file';
import type {
  DuplicateResolutionStrategy,
  FileVisibility,
  StorageFileItem,
  UploadTaskItem,
} from '@/types/storage';

export interface DuplicateConflictPrompt {
  fileName: string;
  folderPath: string;
  repository: string;
  existingFile: StorageFileItem;
  resolve: (decision: {
    action: Exclude<DuplicateResolutionStrategy, 'ask'>;
    applyToAll: boolean;
  }) => void;
}

interface UploadStoreState {
  tasks: UploadTaskItem[];
  activeDuplicatePrompt: DuplicateConflictPrompt | null;
  isCorsAlertVisible: boolean;

  enqueueFiles: (params: {
    scannedFiles: ScannedUploadFile[];
    visibility: FileVisibility;
    repository: string;
  }) => Promise<void>;
  cancelTask: (taskId: string) => void;
  cancelAll: () => void;
  retryTask: (taskId: string) => void;
  retryAllFailed: () => void;
  clearCompleted: () => void;
  dismissCorsAlert: () => void;
}

const abortControllers = new Map<string, AbortController>();
let isPumpRunning = false;

export const useUploadStore = create<UploadStoreState>((set, get) => {
  const updateTask = (taskId: string, patch: Partial<UploadTaskItem>) => {
    set((state) => ({
      tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
    }));
  };

  const pumpQueue = async () => {
    if (isPumpRunning) return;
    isPumpRunning = true;

    try {
      while (true) {
        const concurrency = Math.max(
          1,
          Math.min(6, useSettingsStore.getState().settings.concurrentUploads || 2)
        );
        const currentTasks = get().tasks;
        const activeCount = currentTasks.filter((t) =>
          [
            'checking',
            'hashing',
            'preparing_release',
            'uploading',
            'syncing_metadata',
          ].includes(t.status)
        ).length;

        if (activeCount >= concurrency) {
          break;
        }

        const nextQueued = currentTasks.find((t) => t.status === 'queued');
        if (!nextQueued) {
          break;
        }

        // Mark checking synchronously before spawning worker promise
        updateTask(nextQueued.id, {
          status: 'checking',
          startedAt: Date.now(),
          errorMessage: undefined,
        });

        void executeSingleUploadTask(nextQueued.id).finally(() => {
          void pumpQueue();
        });
      }
    } finally {
      isPumpRunning = false;
    }
  };

  const executeSingleUploadTask = async (taskId: string) => {
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task) return;

    const controller = new AbortController();
    abortControllers.set(taskId, controller);
    const settings = useSettingsStore.getState().settings;

    try {
      // 1. Pre-flight size validations
      if (task.file.size === 0) {
        throw new Error(
          'GitHub Release Assets does not support 0-byte empty files. Please add content before uploading.'
        );
      }
      if (task.file.size > MAX_ASSET_SIZE_BYTES) {
        throw new Error(
          'File exceeds GitHub Release Asset maximum size limit (< 2 GiB per file).'
        );
      }

      // 2. Verify repository live visibility & permissions before EVERY upload
      await repositoryService.verifyRepositoryForStorage({
        fullName: task.repository,
        expectedVisibility: task.visibility,
        webSourceRepository: settings.webSourceRepository,
      });

      if (controller.signal.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }

      // 3. Optional streaming SHA-256 checksum (chunked 2 MiB slices, safe on memory)
      let checksum: string | null = null;
      if (
        settings.computeChecksumOnUpload &&
        task.file.size <= AUTO_CHECKSUM_MAX_BYTES
      ) {
        updateTask(taskId, { status: 'hashing' });
        checksum = await computeStreamingSha256(task.file, controller.signal);
      }

      // 4. Acquire managed storage release (auto-creates or rotates at 1,000 assets)
      updateTask(taskId, { status: 'preparing_release', checksum });
      const { release, releaseSlot } = await releaseService.acquireWritableRelease({
        fullName: task.repository,
        prefix: settings.releasePrefix,
        strategy: settings.releaseStrategy,
      });

      try {
        const fileId = task.replaceExistingFileId || generateUuid();
        const existingAssetNames = new Set(
          release.assets.map((a) => a.name.toLowerCase())
        );
        const safeAssetName = buildSafeAssetName(
          task.originalName,
          fileId,
          existingAssetNames
        );
        const mimeType = inferMimeType(task.originalName, task.file.type);
        const { owner, repo } = splitRepoFullName(task.repository);

        // 5. Binary stream upload with live speed & ETA tracking
        updateTask(taskId, { status: 'uploading', bytesUploaded: 0, progress: 0 });
        let lastTickTime = Date.now();
        let lastTickBytes = 0;
        let smoothedSpeed = 0;

        const uploadedAsset = await githubClient.uploadReleaseAssetBinary({
          owner,
          repo,
          releaseId: release.id,
          assetName: safeAssetName,
          blob: task.file,
          contentType: mimeType,
          signal: controller.signal,
          onProgress: (loaded, total) => {
            const now = Date.now();
            const dt = (now - lastTickTime) / 1000;
            if (dt >= 0.25 || loaded === total) {
              const instantSpeed = dt > 0 ? (loaded - lastTickBytes) / dt : 0;
              smoothedSpeed =
                smoothedSpeed === 0
                  ? instantSpeed
                  : smoothedSpeed * 0.65 + instantSpeed * 0.35;
              lastTickTime = now;
              lastTickBytes = loaded;
            }
            const remainingBytes = Math.max(0, total - loaded);
            const etaSeconds =
              smoothedSpeed > 0 ? remainingBytes / smoothedSpeed : null;
            const progress =
              total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;

            updateTask(taskId, {
              bytesUploaded: loaded,
              totalBytes: total,
              progress,
              speedBps: smoothedSpeed,
              etaSeconds,
            });
          },
        });

        // 6. Sync metadata to repository (.github-storage/metadata.v1.json)
        updateTask(taskId, { status: 'syncing_metadata', progress: 99 });
        const nowIso = new Date().toISOString();

        // Check if replacing an existing file -> capture old assetId to delete AFTER metadata succeeds
        const existingFilesInRepo =
          useStorageStore.getState().filesByRepo[task.repository] || [];
        const oldFileToReplace = task.replaceExistingFileId
          ? existingFilesInRepo.find((f) => f.id === task.replaceExistingFileId)
          : undefined;

        const newFileRecord: StorageFileItem = {
          id: fileId,
          originalName: task.originalName,
          assetName: uploadedAsset.name,
          size: uploadedAsset.size,
          mimeType,
          visibility: task.visibility,
          repository: task.repository,
          releaseId: release.id,
          releaseTag: release.tag_name,
          assetId: uploadedAsset.id,
          publicDownloadUrl:
            task.visibility === 'public'
              ? uploadedAsset.browser_download_url
              : null,
          apiAssetUrl: uploadedAsset.url,
          folderPath: normalizeFolderPath(task.folderPath),
          createdAt: oldFileToReplace ? oldFileToReplace.createdAt : nowIso,
          updatedAt: nowIso,
          isFavorite: oldFileToReplace ? oldFileToReplace.isFavorite : false,
          checksum,
          downloadCount: 0,
        };

        await metadataService.mutateAndSyncMetadata(
          task.repository,
          task.visibility,
          `feat(storage): upload ${task.originalName}`,
          (draft) => {
            const updatedFolders = ensureVirtualFoldersInList(
              draft.folders,
              newFileRecord.folderPath,
              task.repository,
              task.visibility,
              nowIso
            );
            return {
              ...draft,
              folders: updatedFolders,
              files: [
                ...draft.files.filter((f) => f.id !== newFileRecord.id),
                newFileRecord,
              ],
              tombstones: draft.tombstones.filter((t) => t.id !== newFileRecord.id),
            };
          }
        );

        // If replacing an older asset, delete old GitHub asset ONLY AFTER new asset & metadata succeeded
        if (
          oldFileToReplace &&
          oldFileToReplace.assetId !== uploadedAsset.id
        ) {
          try {
            await releaseService.deleteReleaseAsset(
              task.repository,
              oldFileToReplace.assetId
            );
          } catch {
            // Non-fatal: new asset and metadata are already safely committed
          }
        }

        await useStorageStore.getState().reloadRepoFromCache(task.repository);

        updateTask(taskId, {
          status: 'completed',
          bytesUploaded: task.file.size,
          progress: 100,
          speedBps: 0,
          etaSeconds: 0,
          resultFileId: newFileRecord.id,
          completedAt: Date.now(),
        });
      } finally {
        releaseSlot();
      }
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        controller.signal.aborted
      ) {
        updateTask(taskId, {
          status: 'cancelled',
          speedBps: 0,
          etaSeconds: null,
        });
      } else {
        const message = err instanceof Error ? err.message : 'Upload failed';
        const isCors =
          message.includes('CORS') || message.includes('uploads.github.com');
        if (isCors) {
          set({ isCorsAlertVisible: true });
        }
        updateTask(taskId, {
          status: 'failed',
          speedBps: 0,
          etaSeconds: null,
          errorMessage: message,
        });
      }
    } finally {
      abortControllers.delete(taskId);
    }
  };

  return {
    tasks: [],
    activeDuplicatePrompt: null,
    isCorsAlertVisible: false,

    async enqueueFiles({ scannedFiles, visibility, repository }) {
      if (scannedFiles.length === 0) return;

      const settings = useSettingsStore.getState().settings;
      const existingRepoFiles =
        useStorageStore.getState().filesByRepo[repository] || [];

      // Track names per folder including newly queued tasks so duplicates inside the same batch are also handled
      const folderFilesMap = new Map<string, Map<string, StorageFileItem>>();
      for (const f of existingRepoFiles) {
        const folderKey = normalizeFolderPath(f.folderPath).toLowerCase();
        const nameMap =
          folderFilesMap.get(folderKey) || new Map<string, StorageFileItem>();
        nameMap.set(f.originalName.toLowerCase(), f);
        folderFilesMap.set(folderKey, nameMap);
      }

      const queuedFolderNames = new Map<string, Set<string>>();
      for (const [folderKey, nameMap] of folderFilesMap.entries()) {
        queuedFolderNames.set(folderKey, new Set(nameMap.keys()));
      }
      // Also include currently queued/active tasks for this repo
      for (const t of get().tasks) {
        if (
          t.repository === repository &&
          !['completed', 'cancelled', 'skipped', 'failed'].includes(t.status)
        ) {
          const fk = normalizeFolderPath(t.folderPath).toLowerCase();
          const setNames = queuedFolderNames.get(fk) || new Set<string>();
          setNames.add(t.originalName.toLowerCase());
          queuedFolderNames.set(fk, setNames);
        }
      }

      let batchStrategy: DuplicateResolutionStrategy = settings.duplicateStrategy;
      const newTasks: UploadTaskItem[] = [];

      for (const item of scannedFiles) {
        const normFolder = normalizeFolderPath(item.relativeFolderPath);
        const folderKey = normFolder.toLowerCase();
        const existingInFolder = folderFilesMap.get(folderKey);
        const reservedNames =
          queuedFolderNames.get(folderKey) || new Set<string>();
        queuedFolderNames.set(folderKey, reservedNames);

        let finalName = item.file.name;
        let replaceExistingFileId: string | undefined;

        const conflictExisting = existingInFolder?.get(finalName.toLowerCase());
        const conflictInBatch =
          !conflictExisting && reservedNames.has(finalName.toLowerCase());

        if (conflictExisting) {
          let chosenAction: Exclude<DuplicateResolutionStrategy, 'ask'>;
          if (batchStrategy === 'ask') {
            const decision = await new Promise<{
              action: Exclude<DuplicateResolutionStrategy, 'ask'>;
              applyToAll: boolean;
            }>((resolve) => {
              set({
                activeDuplicatePrompt: {
                  fileName: finalName,
                  folderPath: normFolder,
                  repository,
                  existingFile: conflictExisting,
                  resolve,
                },
              });
            });
            set({ activeDuplicatePrompt: null });
            chosenAction = decision.action;
            if (decision.applyToAll) {
              batchStrategy = decision.action;
            }
          } else {
            chosenAction = batchStrategy;
          }

          if (chosenAction === 'skip') {
            newTasks.push({
              id: generateUuid(),
              file: item.file,
              originalName: finalName,
              folderPath: normFolder,
              visibility,
              repository,
              status: 'skipped',
              bytesUploaded: 0,
              totalBytes: item.file.size,
              progress: 0,
              speedBps: 0,
              etaSeconds: null,
            });
            continue;
          } else if (chosenAction === 'replace') {
            replaceExistingFileId = conflictExisting.id;
          } else if (chosenAction === 'rename') {
            finalName = generateAutoRenamedFilename(finalName, reservedNames);
          }
        } else if (conflictInBatch) {
          finalName = generateAutoRenamedFilename(finalName, reservedNames);
        }

        reservedNames.add(finalName.toLowerCase());

        newTasks.push({
          id: generateUuid(),
          file: item.file,
          originalName: finalName,
          folderPath: normFolder,
          visibility,
          repository,
          status: 'queued',
          bytesUploaded: 0,
          totalBytes: item.file.size,
          progress: 0,
          speedBps: 0,
          etaSeconds: null,
          replaceExistingFileId,
        });
      }

      if (newTasks.length > 0) {
        set((state) => ({
          tasks: [...newTasks, ...state.tasks],
        }));
        void pumpQueue();
      }
    },

    cancelTask(taskId) {
      const controller = abortControllers.get(taskId);
      if (controller) {
        controller.abort();
      } else {
        updateTask(taskId, {
          status: 'cancelled',
          speedBps: 0,
          etaSeconds: null,
        });
      }
    },

    cancelAll() {
      for (const controller of abortControllers.values()) {
        controller.abort();
      }
      set((state) => ({
        tasks: state.tasks.map((t) =>
          ['queued', 'checking', 'hashing', 'preparing_release', 'uploading'].includes(
            t.status
          )
            ? { ...t, status: 'cancelled', speedBps: 0, etaSeconds: null }
            : t
        ),
      }));
    },

    retryTask(taskId) {
      updateTask(taskId, {
        status: 'queued',
        bytesUploaded: 0,
        progress: 0,
        speedBps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      });
      void pumpQueue();
    },

    retryAllFailed() {
      set((state) => ({
        tasks: state.tasks.map((t) =>
          t.status === 'failed' || t.status === 'cancelled'
            ? {
                ...t,
                status: 'queued',
                bytesUploaded: 0,
                progress: 0,
                speedBps: 0,
                etaSeconds: null,
                errorMessage: undefined,
              }
            : t
        ),
      }));
      void pumpQueue();
    },

    clearCompleted() {
      set((state) => ({
        tasks: state.tasks.filter(
          (t) => !['completed', 'skipped', 'cancelled'].includes(t.status)
        ),
      }));
    },

    dismissCorsAlert() {
      set({ isCorsAlertVisible: false });
    },
  };
});
