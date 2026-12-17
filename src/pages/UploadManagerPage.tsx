import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderUp,
  Globe,
  Lock,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/primitives';
import { FileTypeIcon } from '@/components/common/FileTypeIcon';
import { uploadService } from '@/services/upload.service';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useUploadStore } from '@/stores/upload.store';
import { useTranslation } from '@/hooks/useTranslation';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  normalizeFolderPath,
} from '@/utils/format';
import type { FileVisibility } from '@/types/storage';

export function UploadManagerPage() {
  const { t, language } = useTranslation();
  const repositories = useStorageStore((s) => s.repositories);
  const settings = useSettingsStore((s) => s.settings);
  const capabilities = useSettingsStore((s) => s.capabilities);

  const tasks = useUploadStore((s) => s.tasks);
  const isCorsAlertVisible = useUploadStore((s) => s.isCorsAlertVisible);
  const cancelTask = useUploadStore((s) => s.cancelTask);
  const cancelAll = useUploadStore((s) => s.cancelAll);
  const retryTask = useUploadStore((s) => s.retryTask);
  const retryAllFailed = useUploadStore((s) => s.retryAllFailed);
  const clearCompleted = useUploadStore((s) => s.clearCompleted);

  const [visibility, setVisibility] = useState<FileVisibility>(
    settings.defaultUploadVisibility
  );
  const [selectedRepo, setSelectedRepo] = useState('');
  const [targetFolder, setTargetFolder] = useState('/');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const matchingRepos = repositories.filter((r) => r.visibility === visibility);
  const activeRepo =
    matchingRepos.find((r) => r.fullName === selectedRepo)?.fullName ||
    matchingRepos.find((r) => r.isDefault)?.fullName ||
    matchingRepos[0]?.fullName ||
    '';

  const activeTasks = tasks.filter((item) =>
    ['queued', 'checking', 'hashing', 'preparing_release', 'uploading', 'syncing_metadata'].includes(
      item.status
    )
  );
  const failedCount = tasks.filter(
    (item) => item.status === 'failed' || item.status === 'cancelled'
  ).length;
  const totalBytes = tasks.reduce((acc, item) => acc + item.totalBytes, 0);
  const uploadedBytes = tasks.reduce(
    (acc, item) =>
      acc + (item.status === 'completed' ? item.totalBytes : item.bytesUploaded),
    0
  );
  const overallPercent =
    totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 0;
  const totalSpeed = activeTasks.reduce((acc, item) => acc + item.speedBps, 0);
  const overallEta =
    totalSpeed > 0 ? Math.max(0, totalBytes - uploadedBytes) / totalSpeed : null;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeRepo) return;
    try {
      const count = await uploadService.queueFileList({
        files,
        baseFolder: normalizeFolderPath(targetFolder),
        visibility,
        repository: activeRepo,
      });
      toast.success(`Đã thêm ${count} file vào hàng đợi`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload queue error');
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!activeRepo) {
      toast.error('Chưa cấu hình Repository cho chế độ truy cập này.');
      return;
    }
    try {
      const count = await uploadService.queueDataTransfer({
        dataTransfer: e.dataTransfer,
        baseFolder: normalizeFolderPath(targetFolder),
        visibility,
        repository: activeRepo,
      });
      if (count > 0) {
        toast.success(`Đã thêm ${count} file vào hàng đợi`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Drop error');
    }
  };

  const showStaticCorsBanner =
    isCorsAlertVisible ||
    (capabilities.checkedAt !== null && capabilities.directUploadCorsBlocked);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t.upload.title}</h1>
        <p className="text-sm text-muted-foreground">
          Concurrency: {settings.concurrentUploads} parallel tasks • Default:{' '}
          {settings.defaultUploadVisibility.toUpperCase()}
        </p>
      </div>

      {showStaticCorsBanner && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
          <div>
            <p className="font-semibold">{t.upload.corsLimitationTitle}</p>
            <p className="mt-1 opacity-90">{t.upload.corsLimitationDesc}</p>
          </div>
        </div>
      )}

      {/* Upload Config & Dropzone */}
      <Card>
        <CardContent className="space-y-5 p-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                {t.upload.targetVisibility}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setVisibility('private');
                    setSelectedRepo('');
                  }}
                  className={`flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium ${
                    visibility === 'private'
                      ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'border-border hover:bg-accent'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" /> Private
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVisibility('public');
                    setSelectedRepo('');
                  }}
                  className={`flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium ${
                    visibility === 'public'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border hover:bg-accent'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" /> Public
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                {t.upload.targetRepository}
              </label>
              <select
                value={activeRepo}
                onChange={(e) => setSelectedRepo(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {matchingRepos.length === 0 ? (
                  <option value="">-- No {visibility} repository --</option>
                ) : (
                  matchingRepos.map((r) => (
                    <option key={r.fullName} value={r.fullName}>
                      {r.fullName} {r.isDefault ? '(Default)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                {t.upload.targetFolder}
              </label>
              <Input
                value={targetFolder}
                onChange={(e) => setTargetFolder(e.target.value)}
                placeholder="/"
              />
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border bg-muted/20 hover:border-primary/50'
            }`}
          >
            <UploadCloud className="mb-3 h-9 w-9 text-primary" />
            <p className="text-sm font-semibold">{t.upload.dropzoneTitle}</p>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              {t.upload.dropzoneSub}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                webkitdirectory=""
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <Button
                onClick={() => fileInputRef.current?.click()}
                disabled={!activeRepo}
              >
                <UploadCloud className="h-4 w-4" />
                {t.upload.selectFiles}
              </Button>
              <Button
                variant="outline"
                onClick={() => folderInputRef.current?.click()}
                disabled={!activeRepo}
              >
                <FolderUp className="h-4 w-4" />
                {t.upload.selectFolder}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Queue Overview & Tasks */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              {t.upload.queueTitle} ({tasks.length})
            </CardTitle>
            <CardDescription>
              {formatBytes(uploadedBytes)} / {formatBytes(totalBytes)} •{' '}
              {formatSpeed(totalSpeed)} • ETA {formatEta(overallEta, language)}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {failedCount > 0 && (
              <Button variant="outline" size="sm" onClick={retryAllFailed}>
                <RotateCcw className="h-3.5 w-3.5" />
                {t.upload.retryFailed} ({failedCount})
              </Button>
            )}
            {activeTasks.length > 0 && (
              <Button variant="destructive" size="sm" onClick={cancelAll}>
                <X className="h-3.5 w-3.5" />
                {t.upload.cancelAll}
              </Button>
            )}
            {tasks.length > 0 && (
              <Button variant="secondary" size="sm" onClick={clearCompleted}>
                <Trash2 className="h-3.5 w-3.5" />
                {t.upload.clearCompleted}
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {tasks.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium">
                <span>{t.upload.overallProgress}</span>
                <span>{overallPercent}%</span>
              </div>
              <Progress value={overallPercent} />
            </div>
          )}

          {tasks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t.common.noData}
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {tasks.map((task) => (
                <div key={task.id} className="space-y-2 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileTypeIcon
                        filename={task.originalName}
                        mimeType={task.file.type}
                        className="h-5 w-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {task.originalName}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {task.repository} • {task.folderPath} •{' '}
                          {formatBytes(task.totalBytes)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge variant={task.visibility}>
                        {task.visibility}
                      </Badge>
                      <Badge variant="outline">
                        {t.upload.status[task.status]}
                      </Badge>

                      {task.status === 'completed' && (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      )}
                      {task.status === 'failed' && (
                        <XCircle className="h-4 w-4 text-destructive" />
                      )}

                      {['failed', 'cancelled'].includes(task.status) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => retryTask(task.id)}
                          title={t.common.retry}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </Button>
                      )}

                      {[
                        'queued',
                        'checking',
                        'hashing',
                        'preparing_release',
                        'uploading',
                      ].includes(task.status) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => cancelTask(task.id)}
                          title={t.common.cancel}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {['uploading', 'syncing_metadata'].includes(task.status) && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>
                          {formatBytes(task.bytesUploaded)} /{' '}
                          {formatBytes(task.totalBytes)} ({task.progress}%)
                        </span>
                        <span>
                          {formatSpeed(task.speedBps)} • ETA{' '}
                          {formatEta(task.etaSeconds, language)}
                        </span>
                      </div>
                      <Progress value={task.progress} className="h-1.5" />
                    </div>
                  )}

                  {task.errorMessage && (
                    <p className="rounded bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                      {task.errorMessage}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
