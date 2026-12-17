import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { Progress } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';
import { useUploadStore } from '@/stores/upload.store';
import { useTranslation } from '@/hooks/useTranslation';
import { formatEta, formatSpeed } from '@/utils/format';

export function FloatingUploadDrawer() {
  const tasks = useUploadStore((s) => s.tasks);
  const cancelTask = useUploadStore((s) => s.cancelTask);
  const clearCompleted = useUploadStore((s) => s.clearCompleted);
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);

  if (tasks.length === 0) return null;

  const activeTasks = tasks.filter((item) =>
    ['queued', 'checking', 'hashing', 'preparing_release', 'uploading', 'syncing_metadata'].includes(
      item.status
    )
  );
  const totalBytes = tasks.reduce((acc, item) => acc + item.totalBytes, 0);
  const uploadedBytes = tasks.reduce(
    (acc, item) =>
      acc + (item.status === 'completed' ? item.totalBytes : item.bytesUploaded),
    0
  );
  const overallPercent =
    totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 0;
  const totalSpeed = activeTasks.reduce((acc, item) => acc + item.speedBps, 0);
  const remainingBytes = Math.max(0, totalBytes - uploadedBytes);
  const overallEta = totalSpeed > 0 ? remainingBytes / totalSpeed : null;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          {activeTasks.length > 0 ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          )}
          <span>
            {activeTasks.length > 0
              ? `${t.common.upload} (${activeTasks.length})`
              : `${tasks.length} file`}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => navigate('/uploads')}
            title={t.nav.uploadManager}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </Button>
          {activeTasks.length === 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={clearCompleted}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {activeTasks.length > 0 && (
        <div className="border-b border-border bg-background/60 px-3.5 py-2 text-xs">
          <div className="mb-1 flex items-center justify-between text-muted-foreground">
            <span>{overallPercent}%</span>
            <span>
              {formatSpeed(totalSpeed)} • ETA {formatEta(overallEta, language)}
            </span>
          </div>
          <Progress value={overallPercent} className="h-1.5" />
        </div>
      )}

      {!collapsed && (
        <div className="max-h-60 divide-y divide-border overflow-y-auto">
          {tasks.slice(0, 12).map((task) => (
            <div key={task.id} className="px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">
                  {task.originalName}
                </span>
                {task.status === 'completed' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : task.status === 'failed' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                ) : ['queued', 'checking', 'hashing', 'preparing_release', 'uploading'].includes(
                    task.status
                  ) ? (
                  <button
                    type="button"
                    onClick={() => cancelTask(task.id)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{t.upload.status[task.status]}</span>
                {task.status === 'uploading' && (
                  <span>
                    {task.progress}% • {formatSpeed(task.speedBps)}
                  </span>
                )}
              </div>
              {task.status === 'uploading' && (
                <Progress value={task.progress} className="mt-1.5 h-1" />
              )}
              {task.errorMessage && (
                <p className="mt-1 line-clamp-2 text-[11px] text-destructive">
                  {task.errorMessage}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
