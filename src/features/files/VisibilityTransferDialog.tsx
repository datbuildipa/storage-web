import { useState } from 'react';
import { AlertTriangle, Globe, Loader2, Lock, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/primitives';
import {
  transferService,
  type TransferProgressState,
} from '@/services/transfer.service';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import type { StorageFileItem } from '@/types/storage';

export function VisibilityTransferDialog({
  file,
  onClose,
}: {
  file: StorageFileItem | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const repositories = useStorageStore((s) => s.repositories);
  const reloadRepoFromCache = useStorageStore((s) => s.reloadRepoFromCache);
  const settings = useSettingsStore((s) => s.settings);

  const targetVisibility = file?.visibility === 'private' ? 'public' : 'private';
  const candidateRepos = repositories.filter(
    (r) => r.visibility === targetVisibility
  );
  const [selectedTargetRepo, setSelectedTargetRepo] = useState('');
  const [progress, setProgress] = useState<TransferProgressState | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);

  if (!file) return null;

  const targetRepo =
    candidateRepos.find((r) => r.fullName === selectedTargetRepo)?.fullName ||
    candidateRepos.find((r) => r.isDefault)?.fullName ||
    candidateRepos[0]?.fullName ||
    '';

  const handleConfirmTransfer = async () => {
    if (!targetRepo) {
      toast.error(
        `Chưa cấu hình Repository ${targetVisibility.toUpperCase()} đích trong hệ thống.`
      );
      return;
    }

    setIsTransferring(true);
    try {
      const sourceRepo = file.repository;
      await transferService.convertFileVisibility({
        file,
        targetVisibility,
        targetRepository: targetRepo,
        webSourceRepository: settings.webSourceRepository,
        releasePrefix: settings.releasePrefix,
        releaseStrategy: settings.releaseStrategy,
        onProgress: setProgress,
      });

      await Promise.all([
        reloadRepoFromCache(sourceRepo),
        reloadRepoFromCache(targetRepo),
      ]);

      toast.success(
        `Đã chuyển "${file.originalName}" sang ${targetVisibility.toUpperCase()} (${targetRepo}) thành công!`
      );
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Chuyển đổi quyền truy cập thất bại. File nguồn vẫn được giữ nguyên an toàn.'
      );
    } finally {
      setIsTransferring(false);
      setProgress(null);
    }
  };

  return (
    <Dialog
      open={Boolean(file)}
      onOpenChange={(open) => !open && !isTransferring && onClose()}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2 text-amber-500">
            {targetVisibility === 'public' ? (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            ) : (
              <ShieldAlert className="h-5 w-5 shrink-0" />
            )}
            <DialogTitle>
              {targetVisibility === 'public'
                ? t.files.convertToPublicTitle
                : t.files.convertToPrivateTitle}
            </DialogTitle>
          </div>
          <DialogDescription className="pt-2 leading-relaxed text-foreground/85">
            {targetVisibility === 'public'
              ? t.files.convertToPublicWarning
              : t.files.convertToPrivateWarning}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">File:</span>
            <span className="font-semibold">{file.originalName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Source Repository:</span>
            <span className="font-mono">{file.repository}</span>
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">
              Destination {targetVisibility.toUpperCase()} Repository:
            </label>
            <select
              disabled={isTransferring}
              value={targetRepo}
              onChange={(e) => setSelectedTargetRepo(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {candidateRepos.length === 0 ? (
                <option value="">
                  -- Chưa có Repository {targetVisibility} nào được cấu hình --
                </option>
              ) : (
                candidateRepos.map((r) => (
                  <option key={r.fullName} value={r.fullName}>
                    {r.fullName} {r.isDefault ? '(Default)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {isTransferring && progress && (
          <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
            <div className="flex items-center justify-between font-medium">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                {t.files.convertingProgress}
              </span>
              <span>{progress.percent}%</span>
            </div>
            <Progress value={progress.percent} />
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            disabled={isTransferring}
            onClick={onClose}
          >
            {t.common.cancel}
          </Button>
          <Button
            disabled={isTransferring || !targetRepo}
            variant={targetVisibility === 'public' ? 'destructive' : 'default'}
            onClick={() => void handleConfirmTransfer()}
          >
            {targetVisibility === 'public' ? (
              <Globe className="h-4 w-4" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
            {t.common.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
