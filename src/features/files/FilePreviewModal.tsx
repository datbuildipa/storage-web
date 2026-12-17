import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { githubClient } from '@/api/github-client';
import { fileManagerService } from '@/services/file-manager.service';
import { splitRepoFullName } from '@/services/repository.service';
import {
  formatBytes,
  getFileCategory,
  getFileExtension,
} from '@/utils/format';
import { useTranslation } from '@/hooks/useTranslation';
import type { StorageFileItem } from '@/types/storage';

export function FilePreviewModal({
  file,
  onClose,
}: {
  file: StorageFileItem | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [corsNotice, setCorsNotice] = useState<string | null>(null);

  useEffect(() => {
    let revokedUrl: string | null = null;
    const controller = new AbortController();

    async function loadPreview() {
      if (!file) return;
      setObjectUrl(null);
      setTextContent(null);
      setCorsNotice(null);

      const category = getFileCategory(file.originalName, file.mimeType);
      const ext = getFileExtension(file.originalName);
      const isTextLike =
        category === 'code' || ['txt', 'md', 'csv', 'log', 'json'].includes(ext);

      // For public media (image/video/audio), direct browser URL renders without CORS XHR!
      if (
        file.visibility === 'public' &&
        file.publicDownloadUrl &&
        ['image', 'video', 'audio'].includes(category)
      ) {
        setObjectUrl(file.publicDownloadUrl);
        return;
      }

      // Otherwise attempt binary stream via githubClient
      if (file.size > 50 * 1024 * 1024) {
        setCorsNotice(
          'File có dung lượng lớn hơn 50 MB. Để tránh tốn RAM trình duyệt, vui lòng tải trực tiếp xuống máy để mở.'
        );
        return;
      }

      setLoading(true);
      try {
        const { owner, repo } = splitRepoFullName(file.repository);
        const blob = await githubClient.fetchReleaseAssetBlob({
          owner,
          repo,
          assetId: file.assetId,
          mimeType: file.mimeType,
          signal: controller.signal,
        });

        if (isTextLike) {
          const text = await blob.text();
          setTextContent(text.slice(0, 200_000));
        } else {
          revokedUrl = URL.createObjectURL(blob);
          setObjectUrl(revokedUrl);
        }
      } catch (err) {
        setCorsNotice(
          err instanceof Error
            ? err.message
            : 'Không thể tải luồng xem trước trực tiếp trong trình duyệt.'
        );
      } finally {
        setLoading(false);
      }
    }

    void loadPreview();

    return () => {
      controller.abort();
      if (revokedUrl) {
        URL.revokeObjectURL(revokedUrl);
      }
    };
  }, [file]);

  if (!file) return null;

  const category = getFileCategory(file.originalName, file.mimeType);
  const ext = getFileExtension(file.originalName);

  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="min-w-0">
              <DialogTitle className="truncate text-base">
                {file.originalName}
              </DialogTitle>
              <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={file.visibility}>
                  {file.visibility === 'private' ? 'Private' : 'Public'}
                </Badge>
                <span>{formatBytes(file.size)}</span>
                <span>•</span>
                <span>{file.repository}</span>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => void fileManagerService.downloadFile(file)}
            >
              <Download className="h-4 w-4" />
              {t.common.download}
            </Button>
          </div>
        </DialogHeader>

        <div className="flex min-h-[20rem] max-h-[70vh] items-center justify-center overflow-auto rounded-lg border border-border bg-muted/30 p-4">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span>{t.common.loading}</span>
            </div>
          ) : corsNotice ? (
            <div className="max-w-md space-y-3 text-center">
              <Lock className="mx-auto h-8 w-8 text-amber-500" />
              <p className="text-sm text-muted-foreground">{corsNotice}</p>
              <Button
                variant="outline"
                onClick={() => void fileManagerService.downloadFile(file)}
              >
                <ExternalLink className="h-4 w-4" />
                {t.common.download}
              </Button>
            </div>
          ) : textContent !== null ? (
            <pre className="h-full w-full overflow-auto rounded-md bg-background p-4 text-left font-mono text-xs leading-relaxed">
              {textContent}
            </pre>
          ) : objectUrl && category === 'image' ? (
            <img
              src={objectUrl}
              alt={file.originalName}
              className="max-h-[62vh] max-w-full rounded object-contain"
            />
          ) : objectUrl && category === 'video' ? (
            <video
              src={objectUrl}
              controls
              className="max-h-[62vh] max-w-full rounded"
            />
          ) : objectUrl && category === 'audio' ? (
            <audio src={objectUrl} controls className="w-full max-w-md" />
          ) : objectUrl && (ext === 'pdf' || file.mimeType === 'application/pdf') ? (
            <iframe
              src={objectUrl}
              title={file.originalName}
              className="h-[62vh] w-full rounded border-0"
            />
          ) : (
            <div className="text-center text-sm text-muted-foreground">
              Định dạng này không hỗ trợ xem trước trực tiếp trên trình duyệt.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
