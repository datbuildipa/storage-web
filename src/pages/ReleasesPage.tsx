import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Package,
  RefreshCw,
  ShieldCheck,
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
import { Progress } from '@/components/ui/primitives';
import { MAX_RELEASE_ASSETS } from '@/config/constants';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import { formatBytes, formatDateTime } from '@/utils/format';

export function ReleasesPage() {
  const { t, language } = useTranslation();
  const repositories = useStorageStore((s) => s.repositories);
  const releasesByRepo = useStorageStore((s) => s.releasesByRepo);
  const refreshReleasesOverview = useStorageStore(
    (s) => s.refreshReleasesOverview
  );
  const releasePrefix = useSettingsStore((s) => s.settings.releasePrefix);

  const [loading, setLoading] = useState(false);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      await refreshReleasesOverview(releasePrefix);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể tải danh sách Releases'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (Object.keys(releasesByRepo).length === 0 && repositories.length > 0) {
      void handleRefresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repositories.length]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t.releases.title}
          </h1>
          <p className="text-sm text-muted-foreground">{t.releases.subtitle}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => void handleRefresh()}
          disabled={loading}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {t.common.refresh}
        </Button>
      </div>

      {repositories.map((repo) => {
        const info = releasesByRepo[repo.fullName];
        const managed = info?.managedReleases || [];
        const ignoredCount = info?.ignoredSoftwareReleasesCount || 0;

        return (
          <Card key={repo.fullName}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Package className="h-5 w-5 text-primary" />
                  <CardTitle className="font-mono text-base">
                    {repo.fullName}
                  </CardTitle>
                  <Badge variant={repo.visibility}>{repo.visibility}</Badge>
                </div>

                {ignoredCount > 0 && (
                  <div className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>
                      {t.releases.protectedCount.replace(
                        '{count}',
                        String(ignoredCount)
                      )}
                    </span>
                  </div>
                )}
              </div>
              <CardDescription>
                {managed.length} {t.releases.managedTag}
              </CardDescription>
            </CardHeader>

            <CardContent>
              {managed.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  Chưa có Release lưu trữ nào. Hệ thống sẽ tự động khởi tạo Release theo định dạng{' '}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {releasePrefix}-YYYY-MM-001
                  </code>{' '}
                  ngay khi bạn tải file đầu tiên lên.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {managed.map((rel) => {
                    const assetCount = rel.assets.length;
                    const totalReleaseBytes = rel.assets.reduce(
                      (acc, a) => acc + a.size,
                      0
                    );
                    const totalDownloads = rel.assets.reduce(
                      (acc, a) => acc + a.download_count,
                      0
                    );
                    const capacityPercent = Math.min(
                      100,
                      (assetCount / MAX_RELEASE_ASSETS) * 100
                    );

                    return (
                      <div
                        key={rel.id}
                        className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold">
                            {rel.tag_name}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() =>
                              window.open(
                                rel.html_url,
                                '_blank',
                                'noopener,noreferrer'
                              )
                            }
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs text-muted-foreground">
                            <span>
                              {t.releases.capacity.replace(
                                '{count}',
                                String(assetCount)
                              )}
                            </span>
                            <span>{formatBytes(totalReleaseBytes)}</span>
                          </div>
                          <Progress value={capacityPercent} className="h-1.5" />
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>
                            {formatDateTime(rel.created_at, language)}
                          </span>
                          {repo.visibility === 'public' && (
                            <span>{totalDownloads} downloads</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
