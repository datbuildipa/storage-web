import { Copy, Globe, Lock, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatBytes, formatDateTime } from '@/utils/format';
import { useTranslation } from '@/hooks/useTranslation';
import type { StorageFileItem } from '@/types/storage';

export function FileDetailsDialog({
  file,
  onClose,
  onShare,
}: {
  file: StorageFileItem | null;
  onClose: () => void;
  onShare?: (file: StorageFileItem) => void;
}) {
  const { t, language } = useTranslation();
  if (!file) return null;

  const copyValue = (val: string) => {
    void navigator.clipboard.writeText(val);
    toast.success(t.common.copied);
  };

  const rows: Array<{ label: string; value: string; copyable?: boolean }> = [
    { label: 'File ID', value: file.id, copyable: true },
    { label: 'Original Name', value: file.originalName },
    { label: 'GitHub Asset Name', value: file.assetName },
    {
      label: 'Size',
      value: `${formatBytes(file.size)} (${file.size.toLocaleString()} bytes)`,
    },
    { label: 'MIME Type', value: file.mimeType },
    { label: 'Virtual Folder', value: file.folderPath },
    { label: 'Repository', value: file.repository },
    { label: 'Release Tag', value: `${file.releaseTag} (#${file.releaseId})` },
    { label: 'Asset ID', value: String(file.assetId) },
    { label: 'Uploaded At', value: formatDateTime(file.createdAt, language) },
    { label: 'Updated At', value: formatDateTime(file.updatedAt, language) },
    {
      label: 'Public Downloads',
      value:
        file.visibility === 'public'
          ? String(file.downloadCount)
          : 'N/A (Private)',
    },
    {
      label: 'Shared Status',
      value: file.shareInfo?.isShared
        ? `Shared (${file.shareInfo.shortUrl || 'Direct/Landing'})`
        : 'Not listed',
    },
    {
      label: 'SHA-256 Checksum',
      value: file.checksum || 'Not computed',
      copyable: Boolean(file.checksum),
    },
  ];

  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>{t.common.details}</DialogTitle>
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
        </DialogHeader>

        <div className="max-h-[60vh] divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-start justify-between gap-3 px-3.5 py-2.5"
            >
              <span className="shrink-0 font-medium text-muted-foreground">
                {row.label}
              </span>
              <div className="flex min-w-0 items-center gap-1.5 text-right">
                <span className="break-all font-mono text-foreground">
                  {row.value}
                </span>
                {row.copyable && (
                  <button
                    type="button"
                    onClick={() => copyValue(row.value)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {onShare && (
            <Button
              className="flex-1"
              onClick={() => {
                const target = file;
                onClose();
                onShare(target);
              }}
            >
              <Share2 className="h-4 w-4" />
              {t.common.share}
            </Button>
          )}
          {file.visibility === 'public' && file.publicDownloadUrl && (
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => copyValue(file.publicDownloadUrl!)}
            >
              <Copy className="h-4 w-4" />
              {t.common.copyLink}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
