import { useState } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import { formatBytes, formatDateTime } from '@/utils/format';

export function RepositoriesPage() {
  const { t, language } = useTranslation();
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
  const [selectedFullName, setSelectedFullName] = useState('');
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

  const handleAddRepository = async () => {
    const repoObj = availableToAdd.find((r) => r.full_name === selectedFullName);
    if (!repoObj) return;

    setIsAdding(true);
    try {
      const visibility = repoObj.private ? 'private' : 'public';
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
        <Button
          onClick={() => {
            void refreshRepositoriesAndRateLimit();
            setSelectedFullName(availableToAdd[0]?.full_name || '');
            setAddModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          {t.repos.addRepo}
        </Button>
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

      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.repos.addRepo}</DialogTitle>
          </DialogHeader>
          {availableToAdd.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Tất cả Repository có quyền Ghi trên tài khoản đã được thêm hoặc đã bị loại trừ.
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
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={isAdding || !selectedFullName}
              onClick={() => void handleAddRepository()}
            >
              {isAdding && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
