import type { FileCategory } from '@/types/storage';

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 B/s';
  return `${formatBytes(bps, 1)}/s`;
}

export function formatEta(seconds: number | null, lang: 'vi' | 'en' = 'vi'): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '--';
  if (seconds < 1) return lang === 'vi' ? '< 1 giây' : '< 1s';
  const s = Math.round(seconds);
  if (s < 60) return lang === 'vi' ? `${s} giây` : `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) {
    return lang === 'vi' ? `${m}p ${remS}s` : `${m}m ${remS}s`;
  }
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${remM}m`;
}

export function formatDateTime(iso: string, lang: 'vi' | 'en' = 'vi'): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return iso;
  }
}

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  apk: 'application/vnd.android.package-archive',
  exe: 'application/vnd.microsoft.portable-executable',
  msi: 'application/x-msdownload',
  dmg: 'application/x-apple-diskimage',
  jar: 'application/java-archive',
  iso: 'application/x-iso9660-image',
  js: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/tsx',
  jsx: 'text/jsx',
  py: 'text/x-python',
  java: 'text/x-java-source',
  c: 'text/x-c',
  cpp: 'text/x-c++',
  cs: 'text/x-csharp',
  go: 'text/x-go',
  rs: 'text/x-rust',
  html: 'text/html',
  css: 'text/css',
  sql: 'application/sql',
  sh: 'application/x-sh',
};

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function inferMimeType(filename: string, browserType?: string): string {
  if (browserType && browserType.trim().length > 0 && browserType !== 'application/octet-stream') {
    return browserType;
  }
  const ext = getFileExtension(filename);
  return EXTENSION_MIME_MAP[ext] || browserType || 'application/octet-stream';
}

export function getFileCategory(filename: string, mimeType: string): FileCategory {
  const ext = getFileExtension(filename);
  const mime = mimeType.toLowerCase();

  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mkv', 'mov', 'avi', 'flv', 'wmv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'].includes(ext)) {
    return 'audio';
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'].includes(ext)) {
    return 'archive';
  }
  if (['apk', 'exe', 'msi', 'jar', 'dmg', 'deb', 'rpm', 'appimage'].includes(ext)) {
    return 'executable';
  }
  if (
    ['js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'html', 'css', 'json', 'xml', 'yaml', 'yml', 'sql', 'sh', 'ps1'].includes(ext)
  ) {
    return 'code';
  }
  if (
    mime === 'application/pdf' ||
    ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'rtf', 'odt'].includes(ext)
  ) {
    return 'document';
  }
  return 'other';
}

export function isBrowserPreviewable(filename: string, mimeType: string): boolean {
  const cat = getFileCategory(filename, mimeType);
  const ext = getFileExtension(filename);
  if (cat === 'image' || cat === 'audio') return true;
  if (cat === 'video' && ['mp4', 'webm', 'ogg', 'mov'].includes(ext)) return true;
  if (ext === 'pdf' || mimeType === 'application/pdf') return true;
  if (cat === 'code' || ['txt', 'md', 'csv', 'log'].includes(ext)) return true;
  return false;
}

export function normalizeFolderPath(rawPath: string): string {
  if (!rawPath || rawPath.trim() === '' || rawPath.trim() === '/') return '/';
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  return cleaned.length === 0 ? '/' : `/${cleaned.join('/')}`;
}

export function joinFolderPath(parent: string, childName: string): string {
  const safeChild = childName.replace(/[\\/]/g, '').trim();
  if (!safeChild) return normalizeFolderPath(parent);
  const normParent = normalizeFolderPath(parent);
  return normParent === '/' ? `/${safeChild}` : `${normParent}/${safeChild}`;
}

export function getParentFolderPath(path: string): string {
  const norm = normalizeFolderPath(path);
  if (norm === '/') return '/';
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '/' : norm.slice(0, idx);
}

/**
 * Builds a clean, collision-free GitHub Release Asset name.
 * GitHub Release Assets convert spaces/unicode into dots and disallow duplicates in the same release.
 */
export function buildSafeAssetName(
  originalName: string,
  fileId: string,
  existingAssetNamesInRelease: Set<string>
): string {
  const ext = getFileExtension(originalName);
  const baseRaw = ext ? originalName.slice(0, -(ext.length + 1)) : originalName;
  // Normalize diacritics to ASCII so links look clean and readable
  const asciiBase = baseRaw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'file';
  const safeExt = ext.replace(/[^a-zA-Z0-9]+/g, '');
  const candidate = safeExt ? `${asciiBase}.${safeExt}` : asciiBase;

  if (!existingAssetNamesInRelease.has(candidate.toLowerCase())) {
    return candidate;
  }
  const shortId = fileId.replace(/-/g, '').slice(0, 8);
  return safeExt ? `${asciiBase}-${shortId}.${safeExt}` : `${asciiBase}-${shortId}`;
}

export function generateAutoRenamedFilename(
  originalName: string,
  existingOriginalNamesInFolder: Set<string>
): string {
  if (!existingOriginalNamesInFolder.has(originalName.toLowerCase())) {
    return originalName;
  }
  const ext = getFileExtension(originalName);
  const base = ext ? originalName.slice(0, -(ext.length + 1)) : originalName;
  let counter = 1;
  while (counter < 10000) {
    const candidate = ext ? `${base} (${counter}).${ext}` : `${base} (${counter})`;
    if (!existingOriginalNamesInFolder.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter++;
  }
  return ext ? `${base} (${Date.now()}).${ext}` : `${base} (${Date.now()})`;
}
