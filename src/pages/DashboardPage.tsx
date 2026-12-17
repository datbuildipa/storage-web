import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Copy,
  Database,
  Download,
  Files,
  Globe,
  HardDrive,
  Info,
  Lock,
  Package,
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
import { Progress, Skeleton } from '@/components/ui/primitives';
import { FileTypeIcon } from '@/components/common/FileTypeIcon';
import { fileManagerService } from '@/services/file-manager.service';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useTranslation } from '@/hooks/useTranslation';
import {
  formatBytes,
  formatDateTime,
  getFileCategory,
} from '@/utils/format';
import type { FileCategory, StorageFileItem } from '@/types/storage';

export function DashboardPage() {
  const { t, language } = useTranslation();
  const navigate = useNavigate();

  const rateLimit = useAuthStore((s) => s.rateLimit);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const repositories = useStorageStore((s) => s.repositories);
  const filesByRepo = useStorageStore((s) => s.filesByRepo);
  const releasesByRepo = useStorageStore((s) => s.releasesByRepo);
  const isSyncing = useStorageStore((s) => s.isSyncing);

  const stats = useMemo(() => {
    const allFiles: StorageFileItem[] = [];
    for (const repo of repositories) {
      const list = filesByRepo[repo.fullName] || [];
      allFiles.push(...list);
    }

    let totalSize = 0;
    let privateCount = 0;
    let privateSize = 0;
    let publicCount = 0;
    let publicSize = 0;
    let totalPublicDownloads = 0;

    const byCategory = new Map<FileCategory, { count: number; bytes: number }>();

    for (const file of allFiles) {
      totalSize += file.size;
      if (file.visibility === 'private') {
        privateCount++;
        privateSize += file.size;
      } else {
        publicCount++;
        publicSize += file.size;
        totalPublicDownloads += file.downloadCount || 0;
      }
      const cat = getFileCategory(file.originalName, file.mimeType);
      const prev = byCategory.get(cat) || { count: 0, bytes: 0 };
      prev.count += 1;
      prev.bytes += file.size;
      byCategory.set(cat, prev);
    }

    let totalManagedReleases = 0;
    for (const repo of repositories) {
      const relInfo = releasesByRepo[repo.fullName];
      if (relInfo) {
        totalManagedReleases += relInfo.managedReleases.length;
      }
    }

    const repoBreakdown = repositories.map((repo) => {
      const list = filesByRepo[repo.fullName] || [];
      const bytes = list.reduce((acc, f) => acc + f.size, 0);
      return {
        repo,
        fileCount: list.length,
        bytes,
        percent: totalSize > 0 ? Math.round((bytes / totalSize) * 100) : 0,
      };
    });

    const categoryBreakdown = Array.from(byCategory.entries())
      .map(([category, val]) => ({
        category,
        count: val.count,
        bytes: val.bytes,
        percent: totalSize > 0 ? Math.round((val.bytes / totalSize) * 100) : 0,
      }))
      .sort((a, b) => b.bytes - a.bytes);

    const recentUploads = [...allFiles]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6);

    const topPublicDownloads = allFiles
      .filter((f) => f.visibility === 'public')
      .sort((a, b) => b.downloadCount - a.downloadCount)
      .slice(0, 6);

    return {
      totalFiles: allFiles.length,
      totalSize,
      privateCount,
      privateSize,
      publicCount,
      publicSize,
      totalManagedReleases,
      totalPublicDownloads,
      repoBreakdown,
      categoryBreakdown,
      recentUploads,
      topPublicDownloads,
    };
  }, [repositories, filesByRepo, releasesByRepo]);

  const rateResetTime = rateLimit
    ? new Date(rateLimit.reset * 1000).toLocaleTimeString(
        language === 'vi' ? 'vi-VN' : 'en-US'
      )
    : '--';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t.dashboard.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t.dashboard.subtitle}
          </p>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>{t.dashboard.totalFiles}</CardDescription>
            <Files className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {isSyncing && stats.totalFiles === 0 ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="text-2xl font-bold">
                {stats.totalFiles.toLocaleString()}
              </div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {stats.privateCount} Private • {stats.publicCount} Public
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>{t.dashboard.totalSize}</CardDescription>
            <HardDrive className="h-4 w-4 text-sky-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatBytes(stats.totalSize)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Private: {formatBytes(stats.privateSize)} • Public:{' '}
              {formatBytes(stats.publicSize)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>
              {t.dashboard.totalRepos} / {t.dashboard.totalReleases}
            </CardDescription>
            <Package className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {repositories.length} / {stats.totalManagedReleases}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t.dashboard.totalDownloads}:{' '}
              <span className="font-semibold text-foreground">
                {stats.totalPublicDownloads.toLocaleString()}
              </span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>{t.dashboard.apiStatus}</CardDescription>
            <Activity className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <Badge variant={sessionExpired ? 'destructive' : 'public'}>
                {sessionExpired ? 'Token Expired' : t.common.connected}
              </Badge>
            </div>
            {rateLimit && (
              <div className="mt-2 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>
                    Rate: {rateLimit.remaining}/{rateLimit.limit}
                  </span>
                  <span>Reset: {rateResetTime}</span>
                </div>
                <Progress
                  value={
                    rateLimit.limit > 0
                      ? (rateLimit.remaining / rateLimit.limit) * 100
                      : 0
                  }
                  className="h-1.5"
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Private vs Public Quick Access Cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card
          className="cursor-pointer transition-colors hover:border-amber-500/50"
          onClick={() => navigate('/files/private')}
        >
          <CardContent className="flex items-center justify-between p-5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">{t.dashboard.privateFiles}</p>
                <p className="text-xs text-muted-foreground">
                  {stats.privateCount} file • {formatBytes(stats.privateSize)}
                </p>
              </div>
            </div>
            <Badge variant="private">Private Releases</Badge>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer transition-colors hover:border-emerald-500/50"
          onClick={() => navigate('/files/public')}
        >
          <CardContent className="flex items-center justify-between p-5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500">
                <Globe className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">{t.dashboard.publicFiles}</p>
                <p className="text-xs text-muted-foreground">
                  {stats.publicCount} file • {formatBytes(stats.publicSize)} •{' '}
                  {stats.totalPublicDownloads} lượt tải
                </p>
              </div>
            </div>
            <Badge variant="public">Direct Link</Badge>
          </CardContent>
        </Card>
      </div>

      {/* Storage by Repo & Format */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" />
              {t.dashboard.storageByRepo}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {stats.repoBreakdown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.common.noData}</p>
            ) : (
              stats.repoBreakdown.map(({ repo, fileCount, bytes, percent }) => (
                <div key={repo.fullName} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 font-medium">
                      <span className="font-mono">{repo.fullName}</span>
                      <Badge variant={repo.visibility}>
                        {repo.visibility}
                      </Badge>
                    </div>
                    <span className="text-muted-foreground">
                      {fileCount} file • {formatBytes(bytes)}
                    </span>
                  </div>
                  <Progress value={Math.max(percent, fileCount > 0 ? 3 : 0)} />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t.dashboard.storageByFormat}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {stats.categoryBreakdown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.common.noData}</p>
            ) : (
              stats.categoryBreakdown.map(({ category, count, bytes, percent }) => (
                <div key={category} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {t.files.categories[category]} ({count})
                    </span>
                    <span className="text-muted-foreground">
                      {formatBytes(bytes)} ({percent}%)
                    </span>
                  </div>
                  <Progress value={Math.max(percent, 3)} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Uploads & Top Downloaded Public Files */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t.dashboard.recentUploads}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stats.recentUploads.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.common.noData}</p>
            ) : (
              <div className="divide-y divide-border">
                {stats.recentUploads.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileTypeIcon
                        filename={file.originalName}
                        mimeType={file.mimeType}
                        className="h-5 w-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {file.originalName}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {formatBytes(file.size)} •{' '}
                          {formatDateTime(file.createdAt, language)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant={file.visibility}>
                        {file.visibility}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() =>
                          void fileManagerService.downloadFile(file)
                        }
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t.dashboard.topDownloads}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stats.topPublicDownloads.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.common.noData}</p>
            ) : (
              <div className="divide-y divide-border">
                {stats.topPublicDownloads.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileTypeIcon
                        filename={file.originalName}
                        mimeType={file.mimeType}
                        className="h-5 w-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {file.originalName}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {file.repository} • {formatBytes(file.size)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant="outline">
                        {file.downloadCount.toLocaleString()} downloads
                      </Badge>
                      {file.publicDownloadUrl && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            void navigator.clipboard.writeText(
                              file.publicDownloadUrl!
                            );
                            toast.success(t.common.copied);
                          }}
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Honest GitHub Storage Policy Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>{t.dashboard.noUnlimitedNote}</span>
      </div>
    </div>
  );
}
