import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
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
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/primitives';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { dbService } from '@/services/db.service';
import { sanitizeReleasePrefix } from '@/services/release.service';
import {
  SHORT_LINK_PROVIDERS,
  shortLinkService,
} from '@/services/shortlink.service';
import { secureShareService } from '@/services/secure-share.service';
import { vaultService } from '@/services/vault.service';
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
  ShortLinkProviderId,
} from '@/types/storage';

export function SettingsPage() {
  const { t, language } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const capabilities = useSettingsStore((s) => s.capabilities);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const probeCapabilities = useSettingsStore((s) => s.probeCapabilities);

  const repositories = useStorageStore((s) => s.repositories);
  const setDefaultRepository = useStorageStore((s) => s.setDefaultRepository);
  const syncAllRepositories = useStorageStore((s) => s.syncAllRepositories);
  const clearAllCacheMemory = useStorageStore((s) => s.clearAllCacheMemory);

  const hasEncryptedVault = useAuthStore((s) => s.hasEncryptedVault);
  const shortLinkApiKeys = useAuthStore((s) => s.shortLinkApiKeys);
  const secureShareAdminToken = useAuthStore((s) => s.secureShareAdminToken);
  const setShortLinkApiKey = useAuthStore((s) => s.setShortLinkApiKey);
  const setSecureShareAdminToken = useAuthStore(
    (s) => s.setSecureShareAdminToken
  );
  const saveCurrentSecretsToVault = useAuthStore(
    (s) => s.saveCurrentSecretsToVault
  );
  const lockSession = useAuthStore((s) => s.lockSession);
  const wipeSavedVault = useAuthStore((s) => s.wipeSavedVault);
  const connectWithToken = useAuthStore((s) => s.connectWithToken);
  const disconnect = useAuthStore((s) => s.disconnect);

  const [prefixDraft, setPrefixDraft] = useState(settings.releasePrefix);
  const [webRepoDraft, setWebRepoDraft] = useState(
    settings.webSourceRepository
  );
  const [relayDraft, setRelayDraft] = useState(settings.customRelayUrl);
  const [isProbing, setIsProbing] = useState(false);
  const [isResyncing, setIsResyncing] = useState(false);

  // Section 20: Short Link drafts
  const [shortDomainDraft, setShortDomainDraft] = useState(
    settings.shortLink.domain
  );
  const [shortEndpointDraft, setShortEndpointDraft] = useState(
    settings.shortLink.customEndpointUrl
  );
  const activeProvider = settings.shortLink.provider;
  const [shortApiKeyDraft, setShortApiKeyDraft] = useState(
    shortLinkApiKeys[activeProvider] || ''
  );
  const [shortCorsProbeMsg, setShortCorsProbeMsg] = useState<string | null>(
    null
  );
  const [isProbingShortCors, setIsProbingShortCors] = useState(false);

  // Section 22: Secure Share Worker drafts
  const [workerUrlDraft, setWorkerUrlDraft] = useState(
    settings.secureShareWorkerUrl
  );
  const [workerAdminKeyDraft, setWorkerAdminKeyDraft] = useState(
    secureShareAdminToken || ''
  );
  const [workerHealthMsg, setWorkerHealthMsg] = useState<string | null>(null);
  const [isCheckingWorker, setIsCheckingWorker] = useState(false);

  // Section 18: Vault modals
  const [saveVaultModalOpen, setSaveVaultModalOpen] = useState(false);
  const [vaultPassInput, setVaultPassInput] = useState('');
  const [vaultPassConfirm, setVaultPassConfirm] = useState('');
  const [isSavingVault, setIsSavingVault] = useState(false);

  const [changePassModalOpen, setChangePassModalOpen] = useState(false);
  const [oldVaultPass, setOldVaultPass] = useState('');
  const [newVaultPass, setNewVaultPass] = useState('');
  const [newVaultPassConfirm, setNewVaultPassConfirm] = useState('');

  // Token change modal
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
      transportMode: 'auto',
    });
    toast.success('Đã lưu cấu hình kết nối API');
  };

  const handleSaveShortenerSettings = async () => {
    setShortLinkApiKey(activeProvider, shortApiKeyDraft);
    await updateSettings({
      shortLink: {
        ...settings.shortLink,
        domain: shortDomainDraft.trim(),
        customEndpointUrl: shortEndpointDraft.trim(),
      },
    });
    toast.success(
      hasEncryptedVault
        ? 'Đã lưu cấu hình rút gọn link trong RAM (nhấn "Đồng bộ khóa vào Vault" nếu muốn ghi nhớ mã hóa trên thiết bị).'
        : 'Đã lưu cấu hình rút gọn link (API Key được bảo vệ trong bộ nhớ RAM).'
    );
  };

  const handleProbeShortenerCors = async () => {
    setIsProbingShortCors(true);
    try {
      const res = await shortLinkService.probeProviderCors(
        activeProvider,
        shortEndpointDraft
      );
      setShortCorsProbeMsg(res.detail);
    } finally {
      setIsProbingShortCors(false);
    }
  };

  const handleSaveSecureWorker = async () => {
    const cleanUrl = workerUrlDraft.trim();
    setSecureShareAdminToken(workerAdminKeyDraft);
    await updateSettings({ secureShareWorkerUrl: cleanUrl });
    if (!cleanUrl) {
      setWorkerHealthMsg('Đã tắt kết nối Secure Share Backend.');
      toast.success('Đã lưu cài đặt Chia sẻ Bảo mật Nâng cao');
      return;
    }

    setIsCheckingWorker(true);
    try {
      const health = await secureShareService.checkBackendHealth(cleanUrl);
      setWorkerHealthMsg(
        health.available
          ? `Kết nối thành công tới Worker (${health.service || 'active'} ${health.version || ''})`
          : `Chưa phản hồi: ${health.error || 'Unreachable'}`
      );
      toast.success('Đã lưu cấu hình Secure Share Worker');
    } finally {
      setIsCheckingWorker(false);
    }
  };

  const handleSaveSecretsToVault = async () => {
    if (vaultPassInput.length < 6) {
      toast.error('Mật khẩu mã hóa AES-256-GCM phải có ít nhất 6 ký tự.');
      return;
    }
    if (!hasEncryptedVault && vaultPassInput !== vaultPassConfirm) {
      toast.error('Mật khẩu xác nhận không khớp.');
      return;
    }

    setIsSavingVault(true);
    try {
      await saveCurrentSecretsToVault(vaultPassInput);
      setVaultPassInput('');
      setVaultPassConfirm('');
      setSaveVaultModalOpen(false);
      toast.success(
        'Đã mã hóa AES-256-GCM (PBKDF2 310.000 vòng) toàn bộ Token & API Keys vào IndexedDB!'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mã hóa Vault thất bại');
    } finally {
      setIsSavingVault(false);
    }
  };

  const handleChangeMasterPassword = async () => {
    if (newVaultPass.length < 6) {
      toast.error('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newVaultPass !== newVaultPassConfirm) {
      toast.error('Mật khẩu mới xác nhận không khớp.');
      return;
    }

    setIsSavingVault(true);
    try {
      await vaultService.changeMasterPassword({
        currentPassword: oldVaultPass,
        newPassword: newVaultPass,
      });
      setOldVaultPass('');
      setNewVaultPass('');
      setNewVaultPassConfirm('');
      setChangePassModalOpen(false);
      toast.success('Đã thay đổi mật khẩu mở khóa Vault và mã hóa lại bằng Salt mới!');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Mật khẩu hiện tại không đúng'
      );
    } finally {
      setIsSavingVault(false);
    }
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
      toast.success(
        hasEncryptedVault
          ? 'Đã cập nhật Token mới trong RAM! Nhấn "Cập nhật khóa vào Vault" nếu muốn ghi nhớ Token mới này.'
          : 'Đã cập nhật GitHub Personal Access Token mới trong phiên RAM!'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Token không hợp lệ');
    } finally {
      setIsUpdatingToken(false);
    }
  };

  const providerDescriptor = SHORT_LINK_PROVIDERS[activeProvider];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {t.settings.title}
        </h1>
        <p className="text-sm text-muted-foreground">{t.settings.subtitle}</p>
      </div>

      {/* Section 18: AES-256-GCM Encrypted Token Vault & Auto-Lock */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-500" />
              <CardTitle className="text-base">
                Két bảo mật Token (Web Crypto AES-256-GCM & PBKDF2)
              </CardTitle>
            </div>
            <Badge variant={hasEncryptedVault ? 'public' : 'secondary'}>
              {hasEncryptedVault
                ? 'Đã mã hóa AES-256-GCM trên thiết bị'
                : 'Chỉ giữ trong RAM (Tự xóa khi đóng tab)'}
            </Badge>
          </div>
          <CardDescription className="text-xs">
            Mã hóa GitHub Token và API Keys bằng mật khẩu riêng (PBKDF2-SHA256 310.000 vòng + Salt ngẫu nhiên). Không lưu mật khẩu hay khóa giải mã.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Tự động khóa phiên RAM khi không hoạt động
              </label>
              <select
                value={settings.autoLockMinutes}
                onChange={(e) =>
                  void updateSettings({
                    autoLockMinutes: Number(e.target.value),
                  })
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value={0}>Không tự động khóa (Chỉ khóa thủ công)</option>
                <option value={5}>Sau 5 phút không hoạt động</option>
                <option value={15}>Sau 15 phút không hoạt động (Khuyên dùng)</option>
                <option value={30}>Sau 30 phút không hoạt động</option>
                <option value={60}>Sau 60 phút không hoạt động</option>
              </select>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <Button
                variant="default"
                onClick={() => setSaveVaultModalOpen(true)}
              >
                <Lock className="h-4 w-4" />
                {hasEncryptedVault
                  ? 'Đồng bộ / Cập nhật khóa vào Vault'
                  : 'Ghi nhớ Token mã hóa AES-256-GCM'}
              </Button>

              {hasEncryptedVault && (
                <Button
                  variant="outline"
                  onClick={() => {
                    lockSession();
                    toast.info('Đã khóa phiên RAM ngay lập tức.');
                  }}
                >
                  <LockKeyhole className="h-4 w-4 text-amber-500" />
                  Khóa thủ công
                </Button>
              )}
            </div>
          </div>

          {hasEncryptedVault && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setChangePassModalOpen(true)}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Đổi mật khẩu mở khóa Vault
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  void wipeSavedVault();
                  toast.success(
                    'Đã xóa dữ liệu Token mã hóa khỏi IndexedDB. Phiên hiện tại chỉ còn trong RAM.'
                  );
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa Token đã lưu trên thiết bị
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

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

      {/* Section 20: Modular Short Link Service Configuration */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-primary" />
              <CardTitle className="text-base">
                Dịch vụ Rút gọn Link Chia sẻ (Short Link Service)
              </CardTitle>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={isProbingShortCors}
              onClick={() => void handleProbeShortenerCors()}
            >
              <Activity className="h-3.5 w-3.5" />
              Kiểm tra CORS nhà cung cấp
            </Button>
          </div>
          <CardDescription className="text-xs">
            Chỉ gửi URL của file Public. Tuyệt đối không gửi GitHub Token hoặc dữ liệu Private cho bên thứ ba. API Key được giữ trong RAM / mã hóa AES-256-GCM trong Vault.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Nhà cung cấp rút gọn link
              </label>
              <select
                value={activeProvider}
                onChange={(e) => {
                  const nextProv = e.target.value as ShortLinkProviderId;
                  setShortApiKeyDraft(shortLinkApiKeys[nextProv] || '');
                  setShortCorsProbeMsg(null);
                  void updateSettings({
                    shortLink: {
                      ...settings.shortLink,
                      provider: nextProv,
                    },
                  });
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {shortLinkService.getProviders().map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {providerDescriptor.supportsCustomDomain && (
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  Tên miền rút gọn (Domain — tùy chọn, bắt buộc với Short.io)
                </label>
                <Input
                  value={shortDomainDraft}
                  onChange={(e) => setShortDomainDraft(e.target.value)}
                  placeholder={
                    activeProvider === 'shortio'
                      ? 'go.yourdomain.com'
                      : activeProvider === 'tinyurl'
                        ? 'tinyurl.com'
                        : 'bit.ly'
                  }
                  className="font-mono text-xs"
                />
              </div>
            )}
          </div>

          {activeProvider === 'custom' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Custom Shortener Endpoint URL (POST JSON)
              </label>
              <Input
                value={shortEndpointDraft}
                onChange={(e) => setShortEndpointDraft(e.target.value)}
                placeholder="https://short.yourdomain.com/api/shorten"
                className="font-mono text-xs"
              />
            </div>
          )}

          {activeProvider === 'shortio' && (
            <div className="flex items-center justify-between rounded-lg border border-border p-3 text-xs">
              <span>
                Sử dụng Public API Key Endpoint (<code>api.short.io/links/public</code> — Hỗ trợ CORS trực tiếp trên GitHub Pages)
              </span>
              <Switch
                checked={settings.shortLink.shortIoUsePublicEndpoint}
                onCheckedChange={(checked) =>
                  void updateSettings({
                    shortLink: {
                      ...settings.shortLink,
                      shortIoUsePublicEndpoint: checked,
                    },
                  })
                }
              />
            </div>
          )}

          {activeProvider !== 'direct' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                API Key ({providerDescriptor.name} — Chỉ lưu trong RAM / Vault mã hóa)
              </label>
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={shortApiKeyDraft}
                  onChange={(e) => setShortApiKeyDraft(e.target.value)}
                  placeholder="Nhập API Key dịch vụ rút gọn..."
                  autoComplete="off"
                  className="font-mono text-xs"
                />
                <Button onClick={() => void handleSaveShortenerSettings()}>
                  {t.common.save}
                </Button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p>
              <strong>Trạng thái CORS ({providerDescriptor.name}):</strong>{' '}
              {language === 'vi'
                ? providerDescriptor.corsNoteVi
                : providerDescriptor.corsNoteEn}
            </p>
            {shortCorsProbeMsg && (
              <p className="mt-1.5 font-medium text-foreground">
                Kết quả kiểm tra trực tiếp: {shortCorsProbeMsg}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 22: Advanced Private Secure Share Architecture (Cloudflare Workers) */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">
              Chia sẻ Bảo mật Nâng cao cho Kho Private (Cloudflare Workers Backend)
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Tùy chọn mở rộng: Giữ file trong Repository Private và tạo link chia sẻ có mật khẩu, thời hạn, giới hạn lượt tải & thu hồi phía server (mã nguồn mẫu tại <code>workers/secure-share-worker.ts</code>).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Cloudflare Worker / Backend URL (HTTPS)
              </label>
              <Input
                value={workerUrlDraft}
                onChange={(e) => setWorkerUrlDraft(e.target.value)}
                placeholder="https://secure-share.yourdomain.workers.dev"
                className="font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Admin API Token của Worker (Lưu trong RAM / Vault)
              </label>
              <Input
                type="password"
                value={workerAdminKeyDraft}
                onChange={(e) => setWorkerAdminKeyDraft(e.target.value)}
                placeholder="Bearer secret xác thực quản trị..."
                autoComplete="off"
                className="font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {workerHealthMsg ||
                'Chế độ mặc định trên GitHub Pages miễn phí: Chưa kết nối Backend.'}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={isCheckingWorker}
              onClick={() => void handleSaveSecureWorker()}
            >
              {isCheckingWorker && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              Lưu & Kiểm tra Worker
            </Button>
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
              <Button
                variant="outline"
                onClick={() => void handleSaveCustomRelay()}
              >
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

          <Button variant="destructive" onClick={() => void disconnect(false)}>
            <LogOut className="h-4 w-4" />
            {t.common.disconnect}
          </Button>
        </CardContent>
      </Card>

      {/* Save / Encrypt Secrets into AES-256-GCM Vault Modal */}
      <Dialog open={saveVaultModalOpen} onOpenChange={setSaveVaultModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mã hóa Token & API Keys (AES-256-GCM)</DialogTitle>
            <DialogDescription>
              Nhập mật khẩu riêng để mã hóa GitHub Token và các khóa API hiện tại vào IndexedDB bằng Web Crypto PBKDF2.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="password"
              value={vaultPassInput}
              onChange={(e) => setVaultPassInput(e.target.value)}
              placeholder="Mật khẩu mở khóa (>= 6 ký tự)"
              autoComplete="new-password"
            />
            {!hasEncryptedVault && (
              <Input
                type="password"
                value={vaultPassConfirm}
                onChange={(e) => setVaultPassConfirm(e.target.value)}
                placeholder="Xác nhận mật khẩu"
                autoComplete="new-password"
              />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setSaveVaultModalOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              disabled={isSavingVault || vaultPassInput.length < 6}
              onClick={() => void handleSaveSecretsToVault()}
            >
              {isSavingVault && <Loader2 className="h-4 w-4 animate-spin" />}
              Mã hóa & Lưu an toàn
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change Vault Master Password Modal */}
      <Dialog
        open={changePassModalOpen}
        onOpenChange={setChangePassModalOpen}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Đổi mật khẩu mở khóa Vault</DialogTitle>
            <DialogDescription>
              Hệ thống sẽ xác minh mật khẩu cũ, sinh Salt/IV ngẫu nhiên mới và mã hóa lại toàn bộ Vault bằng AES-256-GCM.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="password"
              value={oldVaultPass}
              onChange={(e) => setOldVaultPass(e.target.value)}
              placeholder="Mật khẩu hiện tại"
              autoComplete="current-password"
            />
            <Input
              type="password"
              value={newVaultPass}
              onChange={(e) => setNewVaultPass(e.target.value)}
              placeholder="Mật khẩu mới (>= 6 ký tự)"
              autoComplete="new-password"
            />
            <Input
              type="password"
              value={newVaultPassConfirm}
              onChange={(e) => setNewVaultPassConfirm(e.target.value)}
              placeholder="Xác nhận mật khẩu mới"
              autoComplete="new-password"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setChangePassModalOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              disabled={
                isSavingVault || !oldVaultPass || newVaultPass.length < 6
              }
              onClick={() => void handleChangeMasterPassword()}
            >
              {isSavingVault && <Loader2 className="h-4 w-4 animate-spin" />}
              Cập nhật mật khẩu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
            placeholder="github_pat_••••••••••••"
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
