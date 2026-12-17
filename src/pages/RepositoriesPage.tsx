import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  RepoCreationPermissionError,
  repositoryService,
  sanitizeRepositoryName,
} from '@/services/repository.service';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import { formatBytes, formatDateTime } from '@/utils/format';
import type { FileVisibility } from '@/types/storage';

export function RepositoriesPage() {
  const { t, language } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const writableRepos = useAuthStore((s) => s.writableRepos);
  const refreshRepositoriesAndRateLimit = useAuthStore(
    (s) => s.refreshRepositoriesAndRateLimit
  );

  const repositories = useStorageStore((s) => s.repositories);
  const filesByRepo = useStorageStore((s) => s.filesByRepo);
  const releasesByRepo = useStorageStore((s) => s.releasesByRepo);
  const addOrUpdateRepository = useStorageStore((s) => s.addOrUpdateRepository);
  const removeRepositoryConfig = useStorageStore(
    (s) => s.removeRepositoryConfig
  );
  const setDefaultRepository = useStorageStore((s) => s.setDefaultRepository);
  const syncSingleRepository = useStorageStore((s) => s.syncSingleRepository);

  const settings = useSettingsStore((s) => s.settings);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'existing' | 'create'>('existing');
  const [selectedFullName, setSelectedFullName] = useState('');

  // New repo creation state
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoVis, setNewRepoVis] = useState<FileVisibility>('private');
  const [createProgressText, setCreateProgressText] = useState<string | null>(
    null
  );
  const [createPermError, setCreatePermError] = useState<string | null>(null);

  const [syncingRepo, setSyncingRepo] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  const configuredSet = new Set(
    repositories.map((r) => r.fullName.toLowerCase())
  );
  const webSourceLower = settings.webSourceRepository.trim().toLowerCase();

  const availableToAdd = writableRepos.filter(
    (r) =>
      !configuredSet.has(r.full_name.toLowerCase()) &&
      r.full_name.toLowerCase() !== webSourceLower
  );

  const handleAddExistingRepository = async () => {
    const repoObj = availableToAdd.find((r) => r.full_name === selectedFullName);
    if (!repoObj) return;

    setIsAdding(true);
    try {
      const visibility = repoObj.private ? 'private' : 'public';
      await repositoryService.bootstrapExistingRepositoryIfNeeded({
        fullName: repoObj.full_name,
        expectedVisibility: visibility,
        releasePrefix: settings.releasePrefix,
        releaseStrategy: settings.releaseStrategy,
        webSourceRepository: settings.webSourceRepository,
      });

      await addOrUpdateRepository({
        id: repoObj.full_name,
        owner: repoObj.owner.login,
        name: repoObj.name,
        fullName: repoObj.full_name,
        visibility,
        isDefault: false,
        defaultBranch: repoObj.default_branch || 'main',
        addedAt: new Date().toISOString(),
      });
      await syncSingleRepository(repoObj.full_name, settings.releasePrefix);
      toast.success(`Đã kết nối và đồng bộ "${repoObj.full_name}"`);
      setAddModalOpen(false);
      setSelectedFullName('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Thêm Repository thất bại');
    } finally {
      setIsAdding(false);
    }
  };

  const handleCreateNewRepository = async () => {
    if (!user) return;
    const cleanName = sanitizeRepositoryName(newRepoName);
    if (!cleanName) {
      toast.error('Vui lòng nhập tên Repository hợp lệ.');
      return;
    }

    setCreatePermError(null);
    setCreateProgressText('Đang kiểm tra và khởi tạo trên GitHub...');
    setIsAdding(true);

    try {
      const { repository, firstRelease } =
        await repositoryService.createAndBootstrapRepository({
          ownerLogin: user.login,
          repoName: cleanName,
          visibility: newRepoVis,
          releasePrefix: settings.releasePrefix,
          releaseStrategy: settings.releaseStrategy,
          webSourceRepository: settings.webSourceRepository,
          onProgress: (p) => setCreateProgressText(p.detail),
        });

      await refreshRepositoriesAndRateLimit();
      await addOrUpdateRepository({
        id: repository.full_name,
        owner: repository.owner.login,
        name: repository.name,
        fullName: repository.full_name,
        visibility: newRepoVis,
        isDefault: false,
        defaultBranch: repository.default_branch || 'main',
        addedAt: new Date().toISOString(),
      });
      await syncSingleRepository(repository.full_name, settings.releasePrefix);

      toast.success(
        `Đã tạo mới "${repository.full_name}" kèm Release "${firstRelease.tag_name}" thành công!`
      );
      setNewRepoName('');
      setCreateProgressText(null);
      setAddModalOpen(false);
    } catch (err) {
      if (err instanceof RepoCreationPermissionError) {
        setCreatePermError(err.message);
      }
      toast.error(
        err instanceof Error ? err.message : 'Tạo Repository mới thất bại'
      );
    } finally {
      setIsAdding(false);
    }
  };

  const handleSyncOne = async (fullName: string) => {
    setSyncingRepo(fullName);
    try {
      const summary = await syncSingleRepository(
        fullName,
        settings.releasePrefix
      );
      if (summary) {
        toast.success(
          `Đồng bộ ${fullName}: ${summary.totalFiles} file (+${summary.recoveredAssets} khôi phục, -${summary.removedMissingAssets} đã xóa)`
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Đồng bộ thất bại');
    } finally {
      setSyncingRepo(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t.repos.title}</h1>
          <p className="text-sm text-muted-foreground">{t.repos.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              void refreshRepositoriesAndRateLimit();
              setModalMode('existing');
              setSelectedFullName(availableToAdd[0]?.full_name || '');
              setCreatePermError(null);
              setAddModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.repos.addRepo}
          </Button>
          <Button
            onClick={() => {
              setModalMode('create');
              setCreatePermError(null);
              setCreateProgressText(null);
              setAddModalOpen(true);
            }}
          >
            <Sparkles className="h-4 w-4" />
            Tạo Repository mới
          </Button>
        </div>
      </div>

      {settings.webSourceRepository && (
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <ShieldAlert className="h-4 w-4 shrink-0 text-primary" />
          <span>
            <strong>{settings.webSourceRepository}</strong>:{' '}
            {t.repos.webRepoWarning}
          </span>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {repositories.map((repo) => {
          const files = filesByRepo[repo.fullName] || [];
          const bytes = files.reduce((acc, f) => acc + f.size, 0);
          const relOverview = releasesByRepo[repo.fullName];
          const isBusy = syncingRepo === repo.fullName;

          return (
            <Card key={repo.fullName}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Database className="h-5 w-5 text-primary" />
                    <div>
                      <CardTitle className="font-mono text-base">
                        {repo.fullName}
                      </CardTitle>
                      <CardDescription className="mt-0.5 text-xs">
                        Branch: {repo.defaultBranch}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={repo.visibility}>
                      {repo.visibility === 'private' ? (
                        <>
                          <Lock className="h-3 w-3" /> Private
                        </>
                      ) : (
                        <>
                          <Globe className="h-3 w-3" /> Public
                        </>
                      )}
                    </Badge>
                    {repo.isDefault && (
                      <Badge variant="default">{t.repos.defaultBadge}</Badge>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-3 text-center text-xs">
                  <div>
                    <p className="text-muted-foreground">Files</p>
                    <p className="mt-0.5 text-sm font-bold">{files.length}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Storage</p>
                    <p className="mt-0.5 text-sm font-bold">
                      {formatBytes(bytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Releases</p>
                    <p className="mt-0.5 text-sm font-bold">
                      {relOverview ? relOverview.managedReleases.length : '--'}
                    </p>
                  </div>
                </div>

                {repo.lastSyncedAt && (
                  <p className="text-[11px] text-muted-foreground">
                    Last synced: {formatDateTime(repo.lastSyncedAt, language)}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleSyncOne(repo.fullName)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`}
                      />
                      {t.repos.syncNow}
                    </Button>

                    {!repo.isDefault && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void setDefaultRepository(
                            repo.fullName,
                            repo.visibility
                          )
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t.repos.setDefault}
                      </Button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() =>
                        window.open(
                          `https://github.com/${repo.fullName}`,
                          '_blank',
                          'noopener,noreferrer'
                        )
                      }
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      disabled={repositories.length <= 1}
                      onClick={() => void removeRepositoryConfig(repo.fullName)}
                      title={t.repos.removeConfig}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog
        open={addModalOpen}
        onOpenChange={(open) => !isAdding && setAddModalOpen(open)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {modalMode === 'create'
                ? 'Tự động tạo Repository lưu trữ mới trên GitHub'
                : t.repos.addRepo}
            </DialogTitle>
          </DialogHeader>

          <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              disabled={isAdding}
              onClick={() => setModalMode('existing')}
              className={`flex-1 rounded-md py-1.5 font-medium ${
                modalMode === 'existing'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Kết nối Repo có sẵn
            </button>
            <button
              type="button"
              disabled={isAdding}
              onClick={() => setModalMode('create')}
              className={`flex-1 rounded-md py-1.5 font-medium ${
                modalMode === 'create'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Tự động tạo Repo mới
            </button>
          </div>

          {modalMode === 'existing' ? (
            availableToAdd.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                Tất cả Repository có quyền Ghi trên tài khoản đã được thêm hoặc đã bị loại trừ. Bạn có thể chuyển sang tab <strong>Tự động tạo Repo mới</strong>.
              </p>
            ) : (
              <select
                value={selectedFullName}
                onChange={(e) => setSelectedFullName(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">-- Select Repository --</option>
                {availableToAdd.map((r) => (
                  <option key={r.id} value={r.full_name}>
                    {r.full_name} ({r.private ? 'Private' : 'Public'})
                  </option>
                ))}
              </select>
            )
          ) : (
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  Tên Repository mới (không ghi đè nếu đã tồn tại)
                </label>
                <div className="flex items-center rounded-md border border-input bg-background px-3">
                  <span className="mr-1 font-mono text-xs text-muted-foreground">
                    {user?.login}/
                  </span>
                  <Input
                    disabled={isAdding}
                    value={newRepoName}
                    onChange={(e) => setNewRepoName(e.target.value)}
                    placeholder="storage-archive-2026"
                    className="border-0 px-0 font-mono text-xs shadow-none focus-visible:ring-0"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  Chế độ riêng tư của Repository mới
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={() => setNewRepoVis('private')}
                    className={`flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium ${
                      newRepoVis === 'private'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-border hover:bg-accent'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" /> Private
                  </button>
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={() => setNewRepoVis('public')}
                    className={`flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium ${
                      newRepoVis === 'public'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-border hover:bg-accent'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" /> Public
                  </button>
                </div>
              </div>

              {createProgressText && (
                <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>{createProgressText}</span>
                </div>
              )}

              {createPermError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{createPermError}</span>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              disabled={isAdding}
              onClick={() => setAddModalOpen(false)}
            >
              {t.common.cancel}
            </Button>
            {modalMode === 'existing' ? (
              <Button
                disabled={isAdding || !selectedFullName}
                onClick={() => void handleAddExistingRepository()}
              >
                {isAdding && <Loader2 className="h-4 w-4 animate-spin" />}
                {t.common.confirm}
              </Button>
            ) : (
              <Button
                disabled={isAdding || !newRepoName.trim()}
                onClick={() => void handleCreateNewRepository()}
              >
                {isAdding && <Loader2 className="h-4 w-4 animate-spin" />}
                Tự động tạo & Khởi tạo Release
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
