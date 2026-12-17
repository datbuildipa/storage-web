import { useUploadStore } from '@/stores/upload.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import {
  extractFilesFromDataTransfer,
  extractFilesFromFileList,
  type ScannedUploadFile,
} from '@/utils/file';
import type { FileVisibility } from '@/types/storage';

export const uploadService = {
  resolveTargetRepository(
    visibility: FileVisibility,
    explicitRepository?: string
  ): string {
    if (explicitRepository) {
      return explicitRepository;
    }
    const defaultRepo = useStorageStore
      .getState()
      .getDefaultRepository(visibility);
    if (!defaultRepo) {
      throw new Error(
        visibility === 'private'
          ? 'No Private storage repository configured. Please select one in Settings or Repositories.'
          : 'No Public storage repository configured. Please select one in Settings or Repositories.'
      );
    }
    return defaultRepo.fullName;
  },

  async queueFileList(params: {
    files: FileList | File[];
    baseFolder: string;
    visibility?: FileVisibility;
    repository?: string;
  }): Promise<number> {
    const vis =
      params.visibility ||
      useSettingsStore.getState().settings.defaultUploadVisibility;
    const repo = this.resolveTargetRepository(vis, params.repository);
    const scanned = extractFilesFromFileList(params.files, params.baseFolder);
    await useUploadStore.getState().enqueueFiles({
      scannedFiles: scanned,
      visibility: vis,
      repository: repo,
    });
    return scanned.length;
  },

  async queueDataTransfer(params: {
    dataTransfer: DataTransfer;
    baseFolder: string;
    visibility?: FileVisibility;
    repository?: string;
  }): Promise<number> {
    const vis =
      params.visibility ||
      useSettingsStore.getState().settings.defaultUploadVisibility;
    const repo = this.resolveTargetRepository(vis, params.repository);
    const scanned: ScannedUploadFile[] = await extractFilesFromDataTransfer(
      params.dataTransfer,
      params.baseFolder
    );
    await useUploadStore.getState().enqueueFiles({
      scannedFiles: scanned,
      visibility: vis,
      repository: repo,
    });
    return scanned.length;
  },
};
