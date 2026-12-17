import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Cloud,
  Download,
  HardDrive,
  Info,
  Loader2,
  Moon,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { FileTypeIcon } from '@/components/common/FileTypeIcon';
import { GITHUB_API_BASE, GITHUB_API_VERSION } from '@/config/constants';
import { useSettingsStore } from '@/stores/settings.store';
import {
  formatBytes,
  formatDateTime,
  getFileExtension,
  inferMimeType,
} from '@/utils/format';
import type { GitHubReleaseAsset } from '@/types/github';

/**
 * Section 21: Standalone External Public Download Page (`/share?r=owner/repo&a=assetId`).
 * - Strictly isolated from the Admin interface (no Sidebar, no other files, no repo list,
 *   no release list, no Private file info, no GitHub Token, no Shortener API keys).
 * - Makes an UNAUTHENTICATED GitHub REST call (zero Authorization header) so Private assets
 *   can never leak even if opened in the owner's browser, and external visitors require zero login.
 */
export function PublicDownloadPage() {
  const [searchParams] = useSearchParams();
  const repoParam = (searchParams.get('r') || '').trim();
  const assetIdParam = (searchParams.get('a') || '').trim();

  const language = useSettingsStore((s) => s.settings.language);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [asset, setAsset] = useState<GitHubReleaseAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchPublicAssetOnly() {
      setLoading(true);
      setNotFoundError(null);
      setAsset(null);

      const repoParts = repoParam.split('/');
      const assetNum = Number(assetIdParam);
      if (
        repoParts.length !== 2 ||
        !repoParts[0] ||
        !repoParts[1] ||
        !Number.isInteger(assetNum) ||
        assetNum <= 0
      ) {
        setNotFoundError(
          language === 'vi'
            ? 'Đường dẫn chia sẻ không hợp lệ hoặc thiếu tham số định danh file.'
            : 'Invalid share link or missing file identifier.'
        );
        setLoading(false);
        return;
      }

      try {
        // Deliberately omit Authorization header: guarantees 100% public-only access!
        const res = await fetch(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(repoParts[0])}/${encodeURIComponent(
            repoParts[1]
          )}/releases/assets/${assetNum}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': GITHUB_API_VERSION,
            },
            signal: controller.signal,
            cache: 'no-store',
          }
        );

        if (!res.ok) {
          setNotFoundError(
            language === 'vi'
              ? 'File này không tồn tại, đã bị xóa hoặc chủ sở hữu đã ngừng chia sẻ công khai.'
              : 'This file does not exist, was deleted, or is no longer publicly shared.'
          );
          setLoading(false);
          return;
        }

        const data = (await res.json()) as GitHubReleaseAsset;
        if (data.state !== 'uploaded' || !data.browser_download_url) {
          setNotFoundError(
            language === 'vi'
              ? 'File chưa hoàn tất phát hành hoặc không sẵn sàng để tải xuống.'
              : 'File asset is not available for download.'
          );
          setLoading(false);
          return;
        }

        setAsset(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotFoundError(
          language === 'vi'
            ? 'Không thể kết nối tới máy chủ lưu trữ để kiểm tra thông tin file.'
            : 'Unable to reach storage server to verify shared file.'
        );
      } finally {
        setLoading(false);
      }
    }

    void fetchPublicAssetOnly();
    return () => controller.abort();
  }, [repoParam, assetIdParam, language]);

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.contains('dark');
    void updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const ext = asset ? getFileExtension(asset.name).toUpperCase() : '';
  const mime = asset ? inferMimeType(asset.name, asset.content_type) : '';

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Minimal clean public header (zero admin navigation) */}
      <header className="flex items-center justify-between border-b border-border bg-card/70 px-6 py-3.5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Cloud className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight">
            {language === 'vi' ? 'Cổng Tải File Chia sẻ' : 'Shared File Download'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="font-mono text-xs"
            onClick={() =>
              void updateSettings({ language: language === 'vi' ? 'en' : 'vi' })
            }
          >
            {language.toUpperCase()}
          </Button>
          <Button variant="ghost" size="icon" onClick={toggleTheme}>
            <Sun className="h-4 w-4 dark:hidden" />
            <Moon className="hidden h-4 w-4 dark:block" />
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12">
        <Card className="shadow-xl">
          <CardContent className="p-7">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">
                  {language === 'vi'
                    ? 'Đang tải thông tin file được chia sẻ...'
                    : 'Loading shared file details...'}
                </p>
              </div>
            ) : notFoundError || !asset ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                  <AlertCircle className="h-7 w-7" />
                </div>
                <h2 className="text-base font-semibold">
                  {language === 'vi'
                    ? 'Không tìm thấy file chia sẻ'
                    : 'Shared File Unavailable'}
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                  {notFoundError}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-col items-center text-center">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
                    <FileTypeIcon
                      filename={asset.name}
                      mimeType={mime}
                      className="h-9 w-9"
                    />
                  </div>
                  <h1 className="break-all text-lg font-bold tracking-tight">
                    {asset.name}
                  </h1>
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <Badge variant="secondary">{ext || 'FILE'}</Badge>
                    <Badge variant="outline">{mime}</Badge>
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-muted/30 py-3.5 text-center text-xs">
                  <div className="px-2">
                    <div className="flex items-center justify-center gap-1 text-muted-foreground">
                      <HardDrive className="h-3.5 w-3.5" />
                      <span>{language === 'vi' ? 'Dung lượng' : 'Size'}</span>
                    </div>
                    <p className="mt-1 font-semibold text-foreground">
                      {formatBytes(asset.size)}
                    </p>
                  </div>

                  <div className="px-2">
                    <div className="flex items-center justify-center gap-1 text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{language === 'vi' ? 'Cập nhật' : 'Updated'}</span>
                    </div>
                    <p className="mt-1 font-semibold text-foreground">
                      {formatDateTime(asset.updated_at, language)}
                    </p>
                  </div>

                  <div className="px-2">
                    <div className="flex items-center justify-center gap-1 text-muted-foreground">
                      <TrendingUp className="h-3.5 w-3.5" />
                      <span>{language === 'vi' ? 'Lượt tải' : 'Downloads'}</span>
                    </div>
                    <p className="mt-1 font-semibold text-foreground">
                      {asset.download_count.toLocaleString()}
                    </p>
                  </div>
                </div>

                <Button
                  asChild
                  size="lg"
                  className="w-full text-sm font-semibold shadow-md"
                >
                  <a
                    href={asset.browser_download_url}
                    download={asset.name}
                    rel="noopener noreferrer"
                  >
                    <Download className="h-4 w-4" />
                    {language === 'vi' ? 'Tải xuống ngay' : 'Download File'} (
                    {formatBytes(asset.size)})
                  </a>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Honest security distinction required by Section 21 */}
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            {language === 'vi'
              ? 'Minh bạch quyền truy cập: Giao diện trang tải này chỉ hiển thị duy nhất file được chia sẻ và ẩn toàn bộ cấu trúc quản trị. Vì file sử dụng chế độ Public trên GitHub Releases để tải trực tiếp không cần đăng nhập, file không bị ẩn khỏi người truy cập trực tiếp vào trang GitHub công khai.'
              : 'Access transparency: This download page isolates the UI to display only this shared file. Because public files are hosted on public GitHub Releases for zero-login downloading, the underlying asset remains publicly accessible on GitHub.'}
          </span>
        </div>
      </main>
    </div>
  );
}
