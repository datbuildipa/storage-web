import {
  Archive,
  Box,
  Code2,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
} from 'lucide-react';
import { getFileCategory, getFileExtension } from '@/utils/format';
import { cn } from '@/utils/cn';

export function FileTypeIcon({
  filename,
  mimeType,
  className,
}: {
  filename: string;
  mimeType: string;
  className?: string;
}) {
  const category = getFileCategory(filename, mimeType);
  const ext = getFileExtension(filename);

  switch (category) {
    case 'image':
      return <FileImage className={cn('text-rose-500', className)} />;
    case 'video':
      return <FileVideo className={cn('text-purple-500', className)} />;
    case 'audio':
      return <FileAudio className={cn('text-amber-500', className)} />;
    case 'archive':
      return <Archive className={cn('text-orange-500', className)} />;
    case 'executable':
      return <Box className={cn('text-emerald-500', className)} />;
    case 'code':
      return <Code2 className={cn('text-sky-500', className)} />;
    case 'document':
      if (['xls', 'xlsx', 'csv'].includes(ext)) {
        return <FileSpreadsheet className={cn('text-green-600', className)} />;
      }
      return <FileText className={cn('text-blue-500', className)} />;
    default:
      return <File className={cn('text-slate-500', className)} />;
  }
}
