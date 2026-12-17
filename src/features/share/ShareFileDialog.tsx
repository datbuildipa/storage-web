import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  QrCode,
  Send,
  Share2,
  Shield,
  Sparkles,
  Trash2,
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
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/primitives';
import { FileTypeIcon } from '@/components/common/FileTypeIcon';
import { fileManagerService } from '@/services/file-manager.service';
import {
  buildExternalDownloadPageUrl,
  SHORT_LINK_PROVIDERS,
  shortLinkService,
} from '@/services/shortlink.service';
import {
  secureShareService,
  type SecureShareBackendHealth,
} from '@/services/secure-share.service';
import {
  transferService,
  type TransferProgressState,
} from '@/services/transfer.service';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { formatBytes, getFileExtension } from '@/utils/format';
import type {
  SecureShareLinkRecord,
  StorageFileItem,
} from '@/types/storage';

export function ShareFileDialog({
  file,
  onClose,
}: {
  file: StorageFileItem | null;
  onClose: () => void;
}) {
  const repositories = useStorageStore((s) => s.repositories);
  const reloadRepoFromCache = useStorageStore((s) => s.reloadRepoFromCache);
  const settings = useSettingsStore((s) => s.settings);
  const shortLinkApiKeys = useAuthStore((s) => s.shortLinkApiKeys);
  const secureShareAdminToken = useAuthStore((s) => s.secureShareAdminToken);

  const [activeFile, setActiveFile] = useState<StorageFileItem | null>(file);
  const [privateShareMode, setPrivateShareMode] = useState<
    'convert_public' | 'secure_worker'
  >('convert_public');

  // Public share controls
  const [linkMode, setLinkMode] = useState<'landing' | 'direct'>('landing');
  const [shortUrl, setShortUrl] = useState<string>('');
  const [isShortening, setIsShortening] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isStoppingShare, setIsStoppingShare] = useState(false);

  // Private -> Public conversion state (only executed after explicit user confirmation)
  const [selectedPublicRepo, setSelectedPublicRepo] = useState('');
  const [isConverting, setIsConverting] = useState(false);
  const [convertProgress, setConvertProgress] =
    useState<TransferProgressState | null>(null);

  // Section 22: Advanced Private Secure Share Worker state
  const [workerHealth, setWorkerHealth] =
    useState<SecureShareBackendHealth | null>(null);
  const [securePassword, setSecurePassword] = useState('');
  const [secureExpiryHours, setSecureExpiryHours] = useState('24');
  const [secureMaxDownloads, setSecureMaxDownloads] = useState('5');
  const [isCreatingSecureLink, setIsCreatingSecureLink] = useState(false);
  const [secureLinks, setSecureLinks] = useState<SecureShareLinkRecord[]>([]);

  useEffect(() => {
    setActiveFile(file);
    setShortUrl(file?.shareInfo?.shortUrl || '');
    setLinkMode(file?.shareInfo?.preferredLinkMode || 'landing');
    setConvertProgress(null);
  }, [file]);

  // Check Section 22 Worker Backend availability whenever Private Secure tab is viewed
  useEffect(() => {
    if (!activeFile || activeFile.visibility !== 'private') return;
    let cancelled = false;

    async function probeWorker() {
      const health = await secureShareService.checkBackendHealth(
        settings.secureShareWorkerUrl
      );
      if (cancelled) return;
      setWorkerHealth(health);

      if (health.available && secureShareAdminToken && activeFile) {
        const list = await secureShareService.listPrivateSecureShares({
          workerUrl: settings.secureShareWorkerUrl,
          adminToken: secureShareAdminToken,
          fileId: activeFile.id,
        });
        if (!cancelled) setSecureLinks(list);
      }
    }

    void probeWorker();
    return () => {
      cancelled = true;
    };
  }, [activeFile, settings.secureShareWorkerUrl, secureShareAdminToken]);

  const effectivePublicShareUrl = (() => {
    if (!activeFile || activeFile.visibility !== 'public') return '';
    if (shortUrl) return shortUrl;
    if (linkMode === 'direct' && activeFile.publicDownloadUrl) {
      return activeFile.publicDownloadUrl;
    }
    return buildExternalDownloadPageUrl(activeFile);
  })();

  // Generate QR code locally via `qrcode` whenever effectivePublicShareUrl changes
  useEffect(() => {
    if (!effectivePublicShareUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(effectivePublicShareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [effectivePublicShareUrl]);

  if (!activeFile) return null;

  const publicRepos = repositories.filter((r) => r.visibility === 'public');
  const privateRepos = repositories.filter((r) => r.visibility === 'private');
  const targetPublicRepo =
    publicRepos.find((r) => r.fullName === selectedPublicRepo)?.fullName ||
    publicRepos.find((r) => r.isDefault)?.fullName ||
    publicRepos[0]?.fullName ||
    '';

  const markAsSharedIfNeeded = async (
    nextShortUrl?: string | null,
    modeOverride?: 'landing' | 'direct'
  ) => {
    if (activeFile.visibility !== 'public') return;
    const updated = await fileManagerService.updateFileShareInfo(activeFile, {
      isShared: true,
      sharedAt: activeFile.shareInfo?.sharedAt || new Date().toISOString(),
      shortUrl:
        nextShortUrl !== undefined
          ? nextShortUrl
          : activeFile.shareInfo?.shortUrl || null,
      shortProvider:
        nextShortUrl !== undefined
          ? settings.shortLink.provider
          : activeFile.shareInfo?.shortProvider || null,
      preferredLinkMode: modeOverride || linkMode,
    });
    setActiveFile(updated);
    await reloadRepoFromCache(updated.repository);
  };

  const handleCopyShareUrl = async (urlToCopy: string) => {
    await navigator.clipboard.writeText(urlToCopy);
    toast.success('Đã sao chép đường dẫn chia sẻ!');
    if (activeFile.visibility === 'public' && !activeFile.shareInfo?.isShared) {
      void markAsSharedIfNeeded();
    }
  };

  const handleCreateShortLink = async () => {
    if (activeFile.visibility !== 'public') return;
    const rawTarget =
      linkMode === 'direct' && activeFile.publicDownloadUrl
        ? activeFile.publicDownloadUrl
        : buildExternalDownloadPageUrl(activeFile);

    setIsShortening(true);
    try {
      const apiKey = shortLinkApiKeys[settings.shortLink.provider];
      const shortened = await shortLinkService.createShortLink({
        targetUrl: rawTarget,
        file: activeFile,
        config: settings.shortLink,
        apiKey,
      });
      setShortUrl(shortened);
      await markAsSharedIfNeeded(shortened);
      await navigator.clipboard.writeText(shortened);
      toast.success(`Đã tạo & sao chép link rút gọn: ${shortened}`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể tạo link rút gọn'
      );
    } finally {
      setIsShortening(false);
    }
  };

  const handleConfirmPublishPrivateFile = async () => {
    if (!targetPublicRepo) {
      toast.error('Vui lòng cấu hình ít nhất 1 Repository Public để chia sẻ công khai.');
      return;
    }
    setIsConverting(true);
    try {
      const sourceRepo = activeFile.repository;
      const converted = await transferService.convertFileVisibility({
        file: activeFile,
        targetVisibility: 'public',
        targetRepository: targetPublicRepo,
        webSourceRepository: settings.webSourceRepository,
        releasePrefix: settings.releasePrefix,
        releaseStrategy: settings.releaseStrategy,
        onProgress: setConvertProgress,
      });

      const sharedRecord = await fileManagerService.updateFileShareInfo(
        converted,
        {
          isShared: true,
          sharedAt: new Date().toISOString(),
          preferredLinkMode: 'landing',
        }
      );

      await Promise.all([
        reloadRepoFromCache(sourceRepo),
        reloadRepoFromCache(targetPublicRepo),
      ]);

      setActiveFile(sharedRecord);
      toast.success('Đã chuyển file sang Public và kích hoạt chia sẻ!');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Chuyển sang Public thất bại. File Private vẫn an toàn.'
      );
    } finally {
      setIsConverting(false);
      setConvertProgress(null);
    }
  };

  const handleStopSharingRevokeToPrivate = async () => {
    const defaultPriv =
      privateRepos.find((r) => r.isDefault)?.fullName ||
      privateRepos[0]?.fullName;
    if (!defaultPriv) {
      toast.error('Chưa cấu hình Repository Private để thu hồi file về kho riêng tư.');
      return;
    }

    setIsStoppingShare(true);
    try {
      const pubRepo = activeFile.repository;
      const movedBack = await transferService.convertFileVisibility({
        file: { ...activeFile, shareInfo: null },
        targetVisibility: 'private',
        targetRepository: defaultPriv,
        webSourceRepository: settings.webSourceRepository,
        releasePrefix: settings.releasePrefix,
        releaseStrategy: settings.releaseStrategy,
      });
      await fileManagerService.updateFileShareInfo(movedBack, null);
      await Promise.all([
        reloadRepoFromCache(pubRepo),
        reloadRepoFromCache(defaultPriv),
      ]);
      toast.success(
        'Đã ngừng chia sẻ, chuyển file về Kho Private và xóa Asset công khai cũ!'
      );
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Ngừng chia sẻ thất bại'
      );
    } finally {
      setIsStoppingShare(false);
    }
  };

  const handleUnlistFromSharedOnly = async () => {
    setIsStoppingShare(true);
    try {
      const updated = await fileManagerService.updateFileShareInfo(
        activeFile,
        null
      );
      await reloadRepoFromCache(updated.repository);
      setActiveFile(updated);
      setShortUrl('');
      toast.success('Đã gỡ khỏi danh sách quản lý File Đã chia sẻ.');
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cập nhật thất bại');
    } finally {
      setIsStoppingShare(false);
    }
  };

  const handleCreatePrivateSecureShare = async () => {
    if (!secureShareAdminToken) {
      toast.error('Vui lòng nhập Secure Share Admin Token trong Cài đặt.');
      return;
    }
    setIsCreatingSecureLink(true);
    try {
      const created = await secureShareService.createPrivateSecureShare({
        workerUrl: settings.secureShareWorkerUrl,
        adminToken: secureShareAdminToken,
        file: activeFile,
        policy: {
          password: securePassword || undefined,
          expiresInHours: Number(secureExpiryHours) > 0 ? Number(secureExpiryHours) : null,
          maxDownloads: Number(secureMaxDownloads) > 0 ? Number(secureMaxDownloads) : null,
        },
      });
      setSecureLinks((prev) => [created, ...prev]);
      setSecurePassword('');
      await navigator.clipboard.writeText(created.shareUrl);
      toast.success('Đã tạo & sao chép liên kết chia sẻ bảo mật Private!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tạo liên kết thất bại');
    } finally {
      setIsCreatingSecureLink(false);
    }
  };

  const handleRevokePrivateSecureLink = async (shareCode: string) => {
    if (!secureShareAdminToken) return;
    try {
      await secureShareService.revokePrivateSecureShare({
        workerUrl: settings.secureShareWorkerUrl,
        adminToken: secureShareAdminToken,
        shareCode,
      });
      setSecureLinks((prev) =>
        prev.map((s) => (s.shareCode === shareCode ? { ...s, revoked: true } : s))
      );
      toast.success('Đã thu hồi liên kết chia sẻ ngay lập tức.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Thu hồi thất bại');
    }
  };

  const shareViaMessaging = (channel: 'telegram' | 'whatsapp' | 'email' | 'native') => {
    const url = effectivePublicShareUrl;
    if (!url) return;
    const text = `${activeFile.originalName} (${formatBytes(activeFile.size)})`;

    if (channel === 'native' && typeof navigator.share === 'function') {
      void navigator.share({ title: activeFile.originalName, text, url });
      return;
    }
    if (channel === 'telegram') {
      window.open(
        `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }
    if (channel === 'whatsapp') {
      window.open(
        `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }
    if (channel === 'email') {
      window.open(
        `mailto:?subject=${encodeURIComponent(`Chia sẻ file: ${activeFile.originalName}`)}&body=${encodeURIComponent(`${text}\n\nTải xuống tại: ${url}`)}`,
        '_self'
      );
      return;
    }
    void handleCopyShareUrl(`${text}\n${url}`);
  };

  const downloadQrImage = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `QR-${activeFile.originalName}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const ext = getFileExtension(activeFile.originalName).toUpperCase() || 'FILE';

  return (
    <Dialog
      open={Boolean(file)}
      onOpenChange={(open) =>
        !open && !isConverting && !isStoppingShare && onClose()
      }
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-primary" />
            <DialogTitle>Chia sẻ File</DialogTitle>
          </div>
          <DialogDescription>
            Tạo liên kết tải xuống, rút gọn link, mã QR hoặc chia sẻ qua ứng dụng nhắn tin
          </DialogDescription>
        </DialogHeader>

        {/* File Summary Header */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <FileTypeIcon
              filename={activeFile.originalName}
              mimeType={activeFile.mimeType}
              className="h-7 w-7 shrink-0"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {activeFile.originalName}
              </p>
              <p className="text-xs text-muted-foreground">
                {ext} • {formatBytes(activeFile.size)} •{' '}
                {activeFile.visibility === 'public'
                  ? `${activeFile.downloadCount.toLocaleString()} lượt tải`
                  : activeFile.repository}
              </p>
            </div>
          </div>
          <Badge variant={activeFile.visibility}>
            {activeFile.visibility === 'private' ? (
              <>
                <Lock className="h-3 w-3" /> Private
              </>
            ) : (
              <>
                <Globe className="h-3 w-3" /> Public
              </>
            )}
          </Badge>
        </div>

        {/* CASE A: PRIVATE FILE -> MUST CONFIRM BEFORE PUBLISHING OR USE SECURE WORKER */}
        {activeFile.visibility === 'private' ? (
          <div className="space-y-4">
            <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPrivateShareMode('convert_public')}
                className={`flex-1 rounded-md py-1.5 font-medium ${
                  privateShareMode === 'convert_public'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Chuyển sang Public để chia sẻ
              </button>
              <button
                type="button"
                onClick={() => setPrivateShareMode('secure_worker')}
                className={`flex-1 rounded-md py-1.5 font-medium ${
                  privateShareMode === 'secure_worker'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Chia sẻ Bảo mật Nâng cao (Private)
              </button>
            </div>

            {privateShareMode === 'convert_public' ? (
              <div className="space-y-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs">
                <div className="flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Xác nhận trước khi công khai file Private
                    </p>
                    <p className="leading-relaxed opacity-90">
                      File này hiện đang được bảo vệ trong kho Private. Hệ thống tuyệt đối không tự động công khai khi bạn chưa đồng ý. Nếu xác nhận, file sẽ được chuyển sang kho Public (kèm kiểm tra toàn vẹn SHA-256) để bất kỳ ai có link đều tải được không cần đăng nhập.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-medium">
                    Repository Public đích:
                  </label>
                  <select
                    disabled={isConverting}
                    value={targetPublicRepo}
                    onChange={(e) => setSelectedPublicRepo(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {publicRepos.length === 0 ? (
                      <option value="">-- Chưa cấu hình Repo Public --</option>
                    ) : (
                      publicRepos.map((r) => (
                        <option key={r.fullName} value={r.fullName}>
                          {r.fullName} {r.isDefault ? '(Default)' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {isConverting && convertProgress && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between font-medium">
                      <span>Đang chuyển sang Public & kiểm tra SHA-256...</span>
                      <span>{convertProgress.percent}%</span>
                    </div>
                    <Progress value={convertProgress.percent} />
                  </div>
                )}

                <Button
                  className="w-full"
                  disabled={isConverting || !targetPublicRepo}
                  onClick={() => void handleConfirmPublishPrivateFile()}
                >
                  {isConverting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Globe className="h-4 w-4" />
                  )}
                  Đồng ý công khai & Tạo liên kết chia sẻ
                </Button>
              </div>
            ) : (
              /* Section 22: Advanced Private Secure Share UI */
              <div className="space-y-4 rounded-xl border border-border p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <Shield className="h-4 w-4 text-primary" />
                    <span>Chế độ Chia sẻ Bảo mật Nâng cao (Giữ file Private)</span>
                  </div>
                  <Badge
                    variant={workerHealth?.available ? 'public' : 'secondary'}
                  >
                    {workerHealth?.available ? 'Worker Active' : 'Chưa kết nối Backend'}
                  </Badge>
                </div>

                {!workerHealth?.available ? (
                  <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-muted-foreground">
                    <p className="leading-relaxed">
                      Chế độ này giữ nguyên file trong <strong>Repository Private</strong>, cấp mã chia sẻ ngẫu nhiên có <strong>mật khẩu</strong>, <strong>thời hạn</strong>, <strong>giới hạn số lượt tải</strong> và <strong>thu hồi tức thì</strong> mà không tiết lộ GitHub Token.
                    </p>
                    <p className="font-medium text-foreground">
                      Trạng thái: Chỉ kích hoạt khi cấu hình URL Cloudflare Worker / Backend hợp lệ trong mục Cài đặt (hệ thống không giả lập bảo mật bằng JavaScript phía trình duyệt).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-muted-foreground">
                          Mật khẩu link (tùy chọn)
                        </label>
                        <Input
                          type="password"
                          value={securePassword}
                          onChange={(e) => setSecurePassword(e.target.value)}
                          placeholder="Để trống = không mật khẩu"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-muted-foreground">
                          Thời hạn (giờ, 0 = vô thời hạn)
                        </label>
                        <Input
                          type="number"
                          min={0}
                          value={secureExpiryHours}
                          onChange={(e) => setSecureExpiryHours(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-muted-foreground">
                          Giới hạn lượt tải (0 = không giới hạn)
                        </label>
                        <Input
                          type="number"
                          min={0}
                          value={secureMaxDownloads}
                          onChange={(e) =>
                            setSecureMaxDownloads(e.target.value)
                          }
                        />
                      </div>
                    </div>

                    <Button
                      className="w-full"
                      disabled={isCreatingSecureLink}
                      onClick={() => void handleCreatePrivateSecureShare()}
                    >
                      {isCreatingSecureLink ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Shield className="h-4 w-4" />
                      )}
                      Tạo Link Bảo mật Private
                    </Button>

                    {secureLinks.length > 0 && (
                      <div className="divide-y divide-border rounded-lg border border-border">
                        {secureLinks.map((sl) => (
                          <div
                            key={sl.shareCode}
                            className="flex items-center justify-between gap-2 p-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[11px]">
                                {sl.shareUrl}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                Lượt tải: {sl.downloadCount}
                                {sl.maxDownloads ? `/${sl.maxDownloads}` : ''} •{' '}
                                {sl.hasPassword ? 'Có mật khẩu' : 'Không mật khẩu'}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {sl.revoked ? (
                                <Badge variant="destructive">Đã thu hồi</Badge>
                              ) : (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() =>
                                      void handleCopyShareUrl(sl.shareUrl)
                                    }
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive"
                                    onClick={() =>
                                      void handleRevokePrivateSecureLink(
                                        sl.shareCode
                                      )
                                    }
                                    title="Thu hồi link"
                                  >
                                    <Ban className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* CASE B: PUBLIC FILE -> FULL SHARE CONTROLS (LINKS, SHORTENER, QR, MESSAGING, STOP SHARING) */
          <div className="space-y-4">
            {/* Target Link Format Switch */}
            <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setLinkMode('landing');
                  setShortUrl('');
                }}
                className={`flex-1 rounded-md py-1.5 font-medium ${
                  linkMode === 'landing'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Trang Tải Độc lập (Khuyên dùng)
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkMode('direct');
                  setShortUrl('');
                }}
                className={`flex-1 rounded-md py-1.5 font-medium ${
                  linkMode === 'direct'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Link Tải File Trực tiếp
              </button>
            </div>

            {/* Copy URL & Shorten Row */}
            <div className="space-y-2">
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={effectivePublicShareUrl}
                  className="font-mono text-xs"
                />
                <Button
                  onClick={() =>
                    void handleCopyShareUrl(effectivePublicShareUrl)
                  }
                >
                  <Copy className="h-4 w-4" />
                  Sao chép
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  Dịch vụ rút gọn:{' '}
                  <strong>
                    {SHORT_LINK_PROVIDERS[settings.shortLink.provider].name}
                  </strong>
                </span>
                <div className="flex items-center gap-2">
                  {linkMode === 'landing' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        window.open(
                          buildExternalDownloadPageUrl(activeFile),
                          '_blank',
                          'noopener,noreferrer'
                        )
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở trang tải
                    </Button>
                  )}
                  {settings.shortLink.provider !== 'direct' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={isShortening}
                      onClick={() => void handleCreateShortLink()}
                    >
                      {isShortening ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Tạo link rút gọn
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* QR Code & Messaging Apps Grid */}
            <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-[auto_1fr]">
              <div className="flex flex-col items-center gap-2">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="Share QR Code"
                    className="h-32 w-32 rounded-lg border border-border bg-white p-1.5 shadow-sm"
                  />
                ) : (
                  <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-border bg-muted">
                    <QrCode className="h-8 w-8 text-muted-foreground" />
                  </div>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 w-full text-xs"
                  onClick={downloadQrImage}
                  disabled={!qrDataUrl}
                >
                  <Download className="h-3 w-3" />
                  Tải mã QR
                </Button>
              </div>

              <div className="flex flex-col justify-between space-y-3">
                <div>
                  <p className="text-xs font-semibold">
                    Chia sẻ nhanh qua ứng dụng nhắn tin
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Người nhận tải file trực tiếp không cần tài khoản GitHub.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => shareViaMessaging('telegram')}
                  >
                    <Send className="h-3.5 w-3.5 text-sky-500" />
                    Telegram
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => shareViaMessaging('whatsapp')}
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
                    WhatsApp
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => shareViaMessaging('email')}
                  >
                    <Mail className="h-3.5 w-3.5 text-amber-500" />
                    Email
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => shareViaMessaging('native')}
                  >
                    <Link2 className="h-3.5 w-3.5 text-primary" />
                    Zalo / Khác
                  </Button>
                </div>

                {activeFile.shareInfo?.isShared && (
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Đang có trong danh sách File Đã chia sẻ</span>
                  </div>
                )}
              </div>
            </div>

            {/* Stop Sharing Controls */}
            <div className="space-y-2 rounded-xl border border-border p-3.5 text-xs">
              <p className="font-semibold">Ngừng chia sẻ (Stop Sharing)</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isStoppingShare || privateRepos.length === 0}
                  onClick={() => void handleStopSharingRevokeToPrivate()}
                >
                  {isStoppingShare ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  Thu hồi link & Chuyển về Kho Private
                </Button>

                {activeFile.shareInfo?.isShared && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isStoppingShare}
                    onClick={() => void handleUnlistFromSharedOnly()}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Gỡ khỏi danh sách Đã chia sẻ
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
