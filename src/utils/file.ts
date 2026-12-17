import { joinFolderPath, normalizeFolderPath } from '@/utils/format';

export interface ScannedUploadFile {
  file: File;
  relativeFolderPath: string;
}

interface WebkitFileEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (err: DOMException) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebkitFileEntry[]) => void,
      error?: (err: DOMException) => void
    ) => void;
  };
}

/**
 * Extracts files and preserves nested virtual directory paths from a FileList
 * (including `<input webkitdirectory>` uploads).
 */
export function extractFilesFromFileList(
  fileList: FileList | File[],
  baseTargetFolder: string
): ScannedUploadFile[] {
  const normBase = normalizeFolderPath(baseTargetFolder);
  const result: ScannedUploadFile[] = [];
  const files = Array.from(fileList);

  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    if (rel && rel.includes('/')) {
      const segments = rel.split('/').filter(Boolean);
      // Drop the filename itself at the end, keep all folder segments including root folder name
      const dirSegments = segments.slice(0, -1);
      let folder = normBase;
      for (const seg of dirSegments) {
        folder = joinFolderPath(folder, seg);
      }
      result.push({ file, relativeFolderPath: folder });
    } else {
      result.push({ file, relativeFolderPath: normBase });
    }
  }

  return result;
}

async function readEntryRecursively(
  entry: WebkitFileEntry,
  currentFolder: string
): Promise<ScannedUploadFile[]> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file!(resolve, reject);
    });
    return [{ file, relativeFolderPath: currentFolder }];
  }

  if (entry.isDirectory && entry.createReader) {
    const nextFolder = joinFolderPath(currentFolder, entry.name);
    const reader = entry.createReader();
    const allEntries: WebkitFileEntry[] = [];

    // readEntries returns batches of up to 100 entries in Chromium until empty array
    while (true) {
      const batch = await new Promise<WebkitFileEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (!batch || batch.length === 0) break;
      allEntries.push(...batch);
    }

    const nested: ScannedUploadFile[] = [];
    for (const child of allEntries) {
      const childFiles = await readEntryRecursively(child, nextFolder);
      nested.push(...childFiles);
    }
    return nested;
  }

  return [];
}

/**
 * Extracts dropped files and nested directories from a DragEvent DataTransfer.
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer,
  baseTargetFolder: string
): Promise<ScannedUploadFile[]> {
  const normBase = normalizeFolderPath(baseTargetFolder);
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];

  const entries: WebkitFileEntry[] = [];
  for (const item of items) {
    if (item.kind === 'file') {
      const getEntry = (item as DataTransferItem & { webkitGetAsEntry?: () => WebkitFileEntry | null })
        .webkitGetAsEntry;
      if (typeof getEntry === 'function') {
        const entry = getEntry.call(item);
        if (entry) {
          entries.push(entry);
        }
      }
    }
  }

  if (entries.length > 0) {
    const results: ScannedUploadFile[] = [];
    for (const entry of entries) {
      const extracted = await readEntryRecursively(entry, normBase);
      results.push(...extracted);
    }
    return results;
  }

  return extractFilesFromFileList(dataTransfer.files, normBase);
}
