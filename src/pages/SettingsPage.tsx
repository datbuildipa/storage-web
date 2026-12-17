import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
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
import { Switch } from '@/components/ui/primitives';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { dbService } from '@/services/db.service';
import { sanitizeReleasePrefix } from '@/services/release.service';
import { useAuthStore } from '@/stores/auth.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useStorageStore } from '@/stores/storage.store';
import { useTranslation } from '@/hooks/useTranslation';
import type {
  AppLanguage,
  AppTheme,
  DuplicateResolutionStrategy,
  FileVisibility,
  ReleaseRotationStrategy,
} from '@/types/storage';

export function SettingsPage() {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const capabilities = useSettingsStore((s) => s.capabilities);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const probeCapabilities = useSettingsStore((s) => s.probeCapabilities);

  const repositories = useStorageStore((s) => s.repositories);
  const setDefaultRepository = useStorageStore((s) => s.setDefaultRepository);
  const syncAllRepositories = useStorageStore((s) => s.syncAllRepositories);
  const clearAllCacheMemory = useStorageStore((s) => s.clearAllCacheMemory);

  const connectWithToken = useAuthStore((s) => s.connectWithToken);
  const disconnect = useAuthStore((s) => s.disconnect);

  const [prefixDraft, setPrefixDraft] = useState(settings.releasePrefix);
  const [webRepoDraft, setWebRepoDraft] = useState(
    settings.webSourceRepository
  );
  const [relayDraft, setRelayDraft] = useState(settings.customRelayUrl);
  const [isProbing, setIsProbing] = useState(false);
  const [isResyncing, setIsResyncing] = useState(false);

  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [newTokenValue, setNewTokenValue] = useState('');
  const [isUpdatingToken, setIsUpdatingToken] = useState(false);

  const privateRepos = repositories.filter((r) => r.visibility === 'private');
  const publicRepos = repositories.filter((r) => r.visibility === 'public');

  const defaultPrivate =
    privateRepos.find((r) => r.isDefault)?.fullName || '';
  const defaultPublic = publicRepos.find((r) => r.isDefault)?.fullName || '';

  const handleRunDiagnostic = async () => {
    setIsProbing(true);
    try {
      await probeCapabilities(true);
      toast.success('Đã kiểm tra kết nối GitHub API & CORS');
    } finally {
      setIsProbing(false);
    }
  };

  const handleSaveCustomRelay = async () => {
    const trimmed = relayDraft.trim();
    if (trimmed) {
      try {
        const parsed = new URL(trimmed);
        if (
          parsed.protocol !== 'https:' &&
          parsed.hostname !== 'localhost' &&
          parsed.hostname !== '127.0.0.1'
        ) {
          toast.error('URL Relay tự triển khai bắt buộc sử dụng giao thức HTTPS.');
          return;
        }
      } catch {
        toast.error('Định dạng URL không hợp lệ.');
        return;
      }
    }
    await updateSettings({
      customRelayUrl: trimmed,
      transportMode: trimmed ? 'auto' : 'auto',
    });
    toast.success('Đã lưu cấu hình kết nối API');
  };

  const handleClearCache = async () => {
    await dbService.clearMetadataCache();
    clearAllCacheMemory();
    toast.success('Đã xóa bộ nhớ đệm IndexedDB. Đang tải lại từ GitHub...');
    await syncAllRepositories(settings.releasePrefix);
  };

  const handleFullResync = async () => {
    setIsResyncing(true);
    try {
      const summaries = await syncAllRepositories(settings.releasePrefix);
      const total = summaries.reduce((acc, s) => acc + s.totalFiles, 0);
      toast.success(`Đã đồng bộ lại toàn bộ ${total} file từ GitHub!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Đồng bộ thất bại');
    } finally {
      setIsResyncing(false);
    }
  };

  const handleChangeToken = async () => {
    if (!newTokenValue.trim()) return;
    setIsUpdatingToken(true);
    try {
      await connectWithToken(newTokenValue);
      setNewTokenValue('');
      setTokenModalOpen(false);
      toast.success('Đã cập nhật GitHub Personal Access Token mới trong phiên RAM!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Token không hợp lệ');
    } finally {
      setIsUpdatingToken(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {t.settings.title}
        </h1>
        <p className="text-sm text-muted-foreground">{t.settings.subtitle}</p>
      </div>

      {/* 1. Storage Repositories & Default Privacy */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t.settings.storageSection}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.auth.privateRepoLabel}
              </label>
              <select
                value={defaultPrivate}
                onChange={(e) =>
                  e.target.value &&
                  void setDefaultRepository(e.target.value, 'private')
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {privateRepos.length === 0 ? (
                  <option value="">-- Not configured --</option>
                ) : (
                  privateRepos.map((r) => (
                    <option key={r.fullName} value={r.fullName}>
                      {r.fullName}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.auth.publicRepoLabel}
              </label>
              <select
                value={defaultPublic}
                onChange={(e) =>
                  e.target.value &&
                  void setDefaultRepository(e.target.value, 'public')
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {publicRepos.length === 0 ? (
                  <option value="">-- Not configured --</option>
                ) : (
                  publicRepos.map((r) => (
                    <option key={r.fullName} value={r.fullName}>
                      {r.fullName}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settings.defaultVisibilityLabel}
              </label>
              <select
                value={settings.defaultUploadVisibility}
                onChange={(e) =>
                  void updateSettings({
                    defaultUploadVisibility: e.target.value as FileVisibility,
                  })
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="private">Private (Recommended Default)</option>
                <option value="public">Public</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.auth.webRepoLabel}
              </label>
              <div className="flex gap-2">
                <Input
                  value={webRepoDraft}
                  onChange={(e) => setWebRepoDraft(e.target.value)}
                  placeholder="owner/storage-web"
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    void updateSettings({
                      webSourceRepository: webRepoDraft.trim(),
                    });
                    toast.success('Đã lưu Repository loại trừ');
                  }}
                >
                  {t.common.save}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Upload Behavior & Automated Releases */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t.settings.uploadSection}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settings.concurrencyLabel} ({settings.concurrentUploads})
              </label>
              <select
                value={settings.concurrentUploads}
                onChange={(e) =>
                  void updateSettings({
                    concurrentUploads: Number(e.target.value),
                  })
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n} tasks
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settings.duplicateRuleLabel}
              </label>
              <select
                value={settings.duplicateStrategy}
                onChange={(e) =>
                  void updateSettings({
                    duplicateStrategy:
                      e.target.value as DuplicateResolutionStrategy,
                  })
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="ask">Hỏi mỗi khi trùng (Ask)</option>
                <option value="skip">{t.upload.skip}</option>
                <option value="replace">{t.upload.replace}</option>
                <option value="rename">{t.upload.autoRename}</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settings.releasePrefixLabel}
              </label>
              <div className="flex gap-2">
                <Input
                  value={prefixDraft}
                  onChange={(e) => setPrefixDraft(e.target.value)}
                  placeholder="storage"
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    const clean = sanitizeReleasePrefix(prefixDraft);
                    setPrefixDraft(clean);
                    void updateSettings({ releasePrefix: clean });
                    toast.success(`Release prefix: ${clean}`);
                  }}
                >
                  {t.common.save}
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settings.releaseStrategyLabel}
              </label>
              <select
                value={settings.releaseStrategy}
                onChange={(e) =>
                  void updateSettings({
                    releaseStrategy: e.target.value as ReleaseRotationStrategy,
                  })
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="monthly">{t.settings.strategyMonthly}</option>
                <option value="continuous">
                  {t.settings.strategyContinuous}
                </option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <span className="text-xs font-medium">
              {t.settings.checksumLabel}
            </span>
            <Switch
              checked={settings.computeChecksumOnUpload}
              onCheckedChange={(checked) =>
                void updateSettings({ computeChecksumOnUpload: checked })
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* 3. Appearance & Language */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t.settings.interfaceSection}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium">
              {t.settings.languageLabel}
            </label>
            <select
              value={settings.language}
              onChange={(e) =>
                void updateSettings({
                  language: e.target.value as AppLanguage,
                })
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">
              {t.settings.themeLabel}
            </label>
            <select
              value={settings.theme}
              onChange={(e) =>
                void updateSettings({ theme: e.target.value as AppTheme })
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="light">{t.settings.themeLight}</option>
              <option value="dark">{t.settings.themeDark}</option>
              <option value="system">{t.settings.themeSystem}</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* 4. API Transport & Browser CORS Diagnostics */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                {t.settings.transportSection}
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                Kiểm tra trực tiếp khả năng kết nối tới api.github.com và uploads.github.com
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRunDiagnostic()}
              disabled={isProbing}
            >
              <Activity className="h-3.5 w-3.5" />
              {t.settings.runDiagnosticBtn}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span>GitHub REST JSON API (api.github.com CORS):</span>
              <span className="flex items-center gap-1 font-medium">
                {capabilities.directApiReachable ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    Direct Browser CORS Supported
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-destructive" />
                    Offline / Unreachable
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Localhost Vite Streaming Bridge (/__local_gh_uploads):</span>
              <span className="flex items-center gap-1 font-medium">
                {capabilities.localViteRelayAvailable ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    Active (Full 2 GiB Binary Upload & Private Stream Ready)
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Static Hosting Mode (GitHub Pages)
                  </span>
                )}
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">
              {t.settings.customRelayLabel}
            </label>
            <div className="flex gap-2">
              <Input
                value={relayDraft}
                onChange={(e) => setRelayDraft(e.target.value)}
                placeholder="https://my-personal-gh-relay.workers.dev"
                className="font-mono text-xs"
              />
              <Button variant="outline" onClick={() => void handleSaveCustomRelay()}>
                {t.common.save}
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {t.settings.customRelayHint}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* 5. Maintenance & Account */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t.settings.maintenanceSection}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            disabled={isResyncing}
            onClick={() => void handleFullResync()}
          >
            <RefreshCw
              className={`h-4 w-4 ${isResyncing ? 'animate-spin' : ''}`}
            />
            {t.settings.resyncAllBtn}
          </Button>

          <Button variant="outline" onClick={() => void handleClearCache()}>
            <Trash2 className="h-4 w-4" />
            {t.settings.clearCacheBtn}
          </Button>

          <Button variant="secondary" onClick={() => setTokenModalOpen(true)}>
            <KeyRound className="h-4 w-4" />
            {t.settings.changeTokenBtn}
          </Button>

          <Button variant="destructive" onClick={disconnect}>
            <LogOut className="h-4 w-4" />
            {t.common.disconnect}
          </Button>
        </CardContent>
      </Card>

      {/* Change Token Modal */}
      <Dialog open={tokenModalOpen} onOpenChange={setTokenModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.settings.changeTokenBtn}</DialogTitle>
          </DialogHeader>
          <Input
            type="password"
            value={newTokenValue}
            onChange={(e) => setNewTokenValue(e.target.value)}
            placeholder="github_pat_..."
            autoComplete="off"
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setTokenModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={isUpdatingToken || !newTokenValue.trim()}
              onClick={() => void handleChangeToken()}
            >
              {isUpdatingToken && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.common.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
