import { useRef, useState } from 'react';
import {
  FolderUp,
  Globe,
  Lock,
  UploadCloud,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { uploadService } from '@/services/upload.service';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import { normalizeFolderPath } from '@/utils/format';
import type { FileVisibility } from '@/types/storage';

export function QuickUploadDialog({
  open,
  onOpenChange,
  initialFolder = '/',
  initialVisibility,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialFolder?: string;
  initialVisibility?: FileVisibility;
}) {
  const { t } = useTranslation();
  const repositories = useStorageStore((s) => s.repositories);
  const defaultVis = useSettingsStore((s) => s.settings.defaultUploadVisibility);

  const [visibility, setVisibility] = useState<FileVisibility>(
    initialVisibility || defaultVis
  );
  const [selectedRepo, setSelectedRepo] = useState<string>('');
  const [targetFolder, setTargetFolder] = useState<string>(initialFolder);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const matchingRepos = repositories.filter((r) => r.visibility === visibility);
  const activeRepo =
    matchingRepos.find((r) => r.fullName === selectedRepo)?.fullName ||
    matchingRepos.find((r) => r.isDefault)?.fullName ||
    matchingRepos[0]?.fullName ||
    '';

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!activeRepo) {
      toast.error(
        visibility === 'private'
          ? 'Chưa cấu hình Repository Private. Vui lòng thêm trong mục Kho lưu trữ.'
          : 'Chưa cấu hình Repository Public. Vui lòng thêm trong mục Kho lưu trữ.'
      );
      return;
    }
    try {
      const count = await uploadService.queueFileList({
        files,
        baseFolder: normalizeFolderPath(targetFolder),
        visibility,
        repository: activeRepo,
      });
      toast.success(`Đã đưa ${count} file vào hàng đợi tải lên (${activeRepo})`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Không thể thêm file');
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!activeRepo) {
      toast.error('Vui lòng cấu hình Repository lưu trữ cho chế độ này trước.');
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
        toast.success(`Đã đưa ${count} file vào hàng đợi tải lên (${activeRepo})`);
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi đọc dữ liệu kéo thả');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.common.upload}</DialogTitle>
          <DialogDescription>{t.upload.dropzoneSub}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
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
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  visibility === 'private'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-border hover:bg-accent'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                {t.common.privateShort}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVisibility('public');
                  setSelectedRepo('');
                }}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  visibility === 'public'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-border hover:bg-accent'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                {t.common.publicShort}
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
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {matchingRepos.length === 0 ? (
                <option value="">-- No {visibility} repo configured --</option>
              ) : (
                matchingRepos.map((r) => (
                  <option key={r.fullName} value={r.fullName}>
                    {r.fullName} {r.isDefault ? '(Default)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>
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

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-border bg-muted/20 hover:border-primary/50'
          }`}
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UploadCloud className="h-6 w-6" />
          </div>
          <p className="text-sm font-medium">{t.upload.dropzoneTitle}</p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {visibility === 'private'
              ? 'File sẽ được lưu bảo mật vào GitHub Releases của Repository Private. Không tạo link công khai.'
              : 'File sẽ được tải vào GitHub Releases của Repository Public và cấp link tải trực tiếp.'}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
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
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!activeRepo}
            >
              <UploadCloud className="h-4 w-4" />
              {t.upload.selectFiles}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => folderInputRef.current?.click()}
              disabled={!activeRepo}
            >
              <FolderUp className="h-4 w-4" />
              {t.upload.selectFolder}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
