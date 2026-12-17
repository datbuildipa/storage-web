import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  PlusCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { authService } from '@/services/auth.service';
import {
  RepoCreationPermissionError,
  repositoryService,
  sanitizeRepositoryName,
} from '@/services/repository.service';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import type { StorageRepoConfig } from '@/types/storage';

type SlotMode = 'existing' | 'create' | 'skip';

export function RepositorySetupWizard({
  onComplete,
}: {
  onComplete: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const writableRepos = useAuthStore((s) => s.writableRepos);
  const tokenScopesHeader = useAuthStore((s) => s.tokenScopesHeader);
  const refreshRepositoriesAndRateLimit = useAuthStore(
    (s) => s.refreshRepositoriesAndRateLimit
  );

  const configuredRepos = useStorageStore((s) => s.repositories);
  const setRepositories = useStorageStore((s) => s.setRepositories);
  const syncAllRepositories = useStorageStore((s) => s.syncAllRepositories);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [webRepoName, setWebRepoName] = useState('');

  // Private repo slot state
  const [privateMode, setPrivateMode] = useState<SlotMode>('create');
  const [existingPrivateFull, setExistingPrivateFull] = useState('');
  const [newPrivateName, setNewPrivateName] = useState('storage-private');
  const [privateCheckStatus, setPrivateCheckStatus] = useState<string | null>(
    null
  );

  // Public repo slot state
  const [publicMode, setPublicMode] = useState<SlotMode>('create');
  const [existingPublicFull, setExistingPublicFull] = useState('');
  const [newPublicName, setNewPublicName] = useState('storage-public');
  const [publicCheckStatus, setPublicCheckStatus] = useState<string | null>(
    null
  );

  const [isProvisioning, setIsProvisioning] = useState(false);
  const [progressSteps, setProgressSteps] = useState<string[]>([]);
  const [permissionGuideError, setPermissionGuideError] = useState<
    string | null
  >(null);

  const creationCap = authService.analyzeRepoCreationCapability(
    tokenScopesHeader
  );

  useEffect(() => {
    if (!user) return;

    const detectedWeb =
      settings.webSourceRepository ||
      authService.detectHostedWebRepository(user.login);
    const matchingWeb = writableRepos.find(
      (r) =>
        r.full_name.toLowerCase() === detectedWeb.toLowerCase() ||
        r.name.toLowerCase() === 'storage-web'
    );
    const effectiveWeb = matchingWeb?.full_name || detectedWeb;
    setWebRepoName(effectiveWeb);

    const privCandidates = writableRepos.filter(
      (r) => r.private && r.full_name.toLowerCase() !== effectiveWeb.toLowerCase()
    );
    const pubCandidates = writableRepos.filter(
      (r) => !r.private && r.full_name.toLowerCase() !== effectiveWeb.toLowerCase()
    );

    const cachedPriv = configuredRepos.find(
      (r) => r.visibility === 'private' && r.isDefault
    );
    const foundPriv =
      (cachedPriv &&
        privCandidates.find((r) => r.full_name === cachedPriv.fullName)) ||
      privCandidates.find(
        (r) => r.name.toLowerCase() === 'storage-private'
      );

    if (foundPriv) {
      setPrivateMode('existing');
      setExistingPrivateFull(foundPriv.full_name);
    } else if (privCandidates.length > 0) {
      setExistingPrivateFull(privCandidates[0].full_name);
      setPrivateMode('create');
    } else {
      setPrivateMode('create');
    }

    const cachedPub = configuredRepos.find(
      (r) => r.visibility === 'public' && r.isDefault
    );
    const foundPub =
      (cachedPub &&
        pubCandidates.find((r) => r.full_name === cachedPub.fullName)) ||
      pubCandidates.find((r) => r.name.toLowerCase() === 'storage-public');

    if (foundPub) {
      setPublicMode('existing');
      setExistingPublicFull(foundPub.full_name);
    } else if (pubCandidates.length > 0) {
      setExistingPublicFull(pubCandidates[0].full_name);
      setPublicMode('create');
    } else {
      setPublicMode('create');
    }
  }, [user, writableRepos, configuredRepos, settings.webSourceRepository]);

  if (!user) return null;

  const privateCandidates = writableRepos.filter(
    (r) => r.private && r.full_name.toLowerCase() !== webRepoName.toLowerCase()
  );
  const publicCandidates = writableRepos.filter(
    (r) => !r.private && r.full_name.toLowerCase() !== webRepoName.toLowerCase()
  );

  const checkNameAvailability = async (
    rawName: string,
    slot: 'private' | 'public'
  ) => {
    const clean = sanitizeRepositoryName(rawName);
    if (!clean) return;
    const setStatus =
      slot === 'private' ? setPrivateCheckStatus : setPublicCheckStatus;
    setStatus('Đang kiểm tra trên GitHub...');
    try {
      const existing = await repositoryService.checkRepositoryExists(
        user.login,
        clean
      );
      if (existing) {
        setStatus(
          `Đã tồn tại (${existing.private ? 'Private' : 'Public'}) — Không thể tạo đè, hãy chọn "Dùng Repo có sẵn" hoặc đổi tên khác.`
        );
      } else {
        setStatus(`Hợp lệ: "${user.login}/${clean}" chưa tồn tại, sẵn sàng tạo mới!`);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Lỗi kiểm tra');
    }
  };

  const appendLog = (msg: string) => {
    setProgressSteps((prev) => [...prev, msg]);
  };

  const handleRunSetupWizard = async () => {
    if (privateMode === 'skip' && publicMode === 'skip') {
      toast.error('Vui lòng cấu hình ít nhất 1 Repository lưu trữ (Private hoặc Public).');
      return;
    }

    setPermissionGuideError(null);
    setProgressSteps([]);
    setIsProvisioning(true);

    try {
      const finalConfigs: StorageRepoConfig[] = [];
      const nowIso = new Date().toISOString();

      // 1. Provision or Bootstrap Private Repository
      if (privateMode === 'create') {
        const cleanName = sanitizeRepositoryName(newPrivateName);
        if (!cleanName) {
          throw new Error('Vui lòng nhập tên cho Repository Private mới.');
        }
        const { repository } =
          await repositoryService.createAndBootstrapRepository({
            ownerLogin: user.login,
            repoName: cleanName,
            visibility: 'private',
            releasePrefix: settings.releasePrefix,
            releaseStrategy: settings.releaseStrategy,
            webSourceRepository: webRepoName,
            onProgress: (p) => appendLog(`[Private] ${p.detail}`),
          });
        finalConfigs.push({
          id: repository.full_name,
          owner: repository.owner.login,
          name: repository.name,
          fullName: repository.full_name,
          visibility: 'private',
          isDefault: true,
          defaultBranch: repository.default_branch || 'main',
          addedAt: nowIso,
        });
      } else if (privateMode === 'existing') {
        if (!existingPrivateFull) {
          throw new Error('Vui lòng chọn một Repository Private có sẵn.');
        }
        const verified =
          await repositoryService.bootstrapExistingRepositoryIfNeeded({
            fullName: existingPrivateFull,
            expectedVisibility: 'private',
            releasePrefix: settings.releasePrefix,
            releaseStrategy: settings.releaseStrategy,
            webSourceRepository: webRepoName,
            onProgress: (p) => appendLog(`[Private] ${p.detail}`),
          });
        finalConfigs.push({
          id: verified.full_name,
          owner: verified.owner.login,
          name: verified.name,
          fullName: verified.full_name,
          visibility: 'private',
          isDefault: true,
          defaultBranch: verified.default_branch || 'main',
          addedAt: nowIso,
        });
      }

      // 2. Provision or Bootstrap Public Repository
      if (publicMode === 'create') {
        const cleanName = sanitizeRepositoryName(newPublicName);
        if (!cleanName) {
          throw new Error('Vui lòng nhập tên cho Repository Public mới.');
        }
        if (
          privateMode === 'create' &&
          cleanName.toLowerCase() ===
            sanitizeRepositoryName(newPrivateName).toLowerCase()
        ) {
          throw new Error('Tên Repository Private và Public không được trùng nhau.');
        }
        const { repository } =
          await repositoryService.createAndBootstrapRepository({
            ownerLogin: user.login,
            repoName: cleanName,
            visibility: 'public',
            releasePrefix: settings.releasePrefix,
            releaseStrategy: settings.releaseStrategy,
            webSourceRepository: webRepoName,
            onProgress: (p) => appendLog(`[Public] ${p.detail}`),
          });
        finalConfigs.push({
          id: repository.full_name,
          owner: repository.owner.login,
          name: repository.name,
          fullName: repository.full_name,
          visibility: 'public',
          isDefault: true,
          defaultBranch: repository.default_branch || 'main',
          addedAt: nowIso,
        });
      } else if (publicMode === 'existing') {
        if (!existingPublicFull) {
          throw new Error('Vui lòng chọn một Repository Public có sẵn.');
        }
        const verified =
          await repositoryService.bootstrapExistingRepositoryIfNeeded({
            fullName: existingPublicFull,
            expectedVisibility: 'public',
            releasePrefix: settings.releasePrefix,
            releaseStrategy: settings.releaseStrategy,
            webSourceRepository: webRepoName,
            onProgress: (p) => appendLog(`[Public] ${p.detail}`),
          });
        finalConfigs.push({
          id: verified.full_name,
          owner: verified.owner.login,
          name: verified.name,
          fullName: verified.full_name,
          visibility: 'public',
          isDefault: true,
          defaultBranch: verified.default_branch || 'main',
          addedAt: nowIso,
        });
      }

      // Preserve any extra non-default repositories previously configured
      for (const prev of configuredRepos) {
        if (
          !finalConfigs.some(
            (c) => c.fullName.toLowerCase() === prev.fullName.toLowerCase()
          ) &&
          prev.fullName.toLowerCase() !== webRepoName.toLowerCase()
        ) {
          finalConfigs.push({ ...prev, isDefault: false });
        }
      }

      appendLog('Đồng bộ danh sách Repository và chỉ mục Metadata từ GitHub...');
      await refreshRepositoriesAndRateLimit();
      await updateSettings({
        webSourceRepository: webRepoName.trim(),
        defaultUploadVisibility: finalConfigs.some(
          (r) => r.visibility === 'private'
        )
          ? 'private'
          : 'public',
      });
      await setRepositories(finalConfigs);
      await syncAllRepositories(settings.releasePrefix);

      toast.success('Thiết lập hệ thống lưu trữ GitHub hoàn tất!');
      onComplete();
    } catch (err) {
      if (err instanceof RepoCreationPermissionError) {
        setPermissionGuideError(err.message);
      }
      toast.error(
        err instanceof Error ? err.message : 'Thiết lập Repository thất bại'
      );
    } finally {
      setIsProvisioning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 border-t border-border pt-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">
              Setup Wizard — Thiết lập & Tự động khởi tạo Kho lưu trữ
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Tự động kiểm tra, tạo mới Repository (kèm README, cấu trúc Metadata và Release lưu trữ đầu tiên) hoặc kết nối Repository có sẵn mà không bao giờ ghi đè dữ liệu cũ.
          </p>
        </div>
      </div>

      {creationCap.tokenKind === 'classic' &&
        !creationCap.canLikelyCreatePrivate && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              Token Classic hiện tại thiếu quyền <code>repo</code> để tạo tự động Repository Private. Bạn vẫn có thể chọn Repository có sẵn hoặc cấp thêm quyền cho Token.
            </span>
          </div>
        )}

      {permissionGuideError && (
        <div className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Thiếu quyền tạo Repository tự động trên GitHub Token</span>
          </div>
          <p className="leading-relaxed">{permissionGuideError}</p>
          <ul className="list-disc space-y-1 pl-5 opacity-90">
            <li>
              <strong>Cách 1:</strong> Trong cài đặt Fine-grained Token trên GitHub, chọn <em>All repositories</em> và bật quyền <code>Administration: Read and write</code> + <code>Contents: Read and write</code>.
            </li>
            <li>
              <strong>Cách 2 (Khuyên dùng cho quyền tối thiểu):</strong> Tạo thủ công 2 repo <code>storage-private</code> và <code>storage-public</code> trên GitHub.com, chỉ cấp quyền <code>Contents: Read and write</code> trên 2 repo đó, sau đó nhấn làm mới và chọn <em>"Dùng Repo có sẵn"</em> bên dưới.
            </li>
          </ul>
        </div>
      )}

      {/* 1. PRIVATE REPOSITORY WIZARD CARD */}
      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-500" />
            <span className="text-sm font-semibold">
              Kho lưu trữ Riêng tư (Private Volume)
            </span>
            <Badge variant="private">Private</Badge>
          </div>

          <div className="flex rounded-lg border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPrivateMode('existing')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                privateMode === 'existing'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Dùng Repo có sẵn ({privateCandidates.length})
            </button>
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPrivateMode('create')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                privateMode === 'create'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Tự động tạo mới
            </button>
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPrivateMode('skip')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                privateMode === 'skip'
                  ? 'bg-secondary text-secondary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Bỏ qua
            </button>
          </div>
        </div>

        {privateMode === 'existing' && (
          <div>
            {privateCandidates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Chưa tìm thấy Repository Private nào có quyền Ghi. Hãy chuyển sang tab <strong>"Tự động tạo mới"</strong>!
              </p>
            ) : (
              <select
                disabled={isProvisioning}
                value={existingPrivateFull}
                onChange={(e) => setExistingPrivateFull(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">-- Chọn Repository Private có sẵn --</option>
                {privateCandidates.map((r) => (
                  <option key={r.id} value={r.full_name}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {privateMode === 'create' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="flex flex-1 items-center rounded-md border border-input bg-background px-3 text-sm">
                <span className="mr-1 font-mono text-xs text-muted-foreground">
                  {user.login}/
                </span>
                <input
                  disabled={isProvisioning}
                  value={newPrivateName}
                  onChange={(e) => {
                    setNewPrivateName(e.target.value);
                    setPrivateCheckStatus(null);
                  }}
                  placeholder="storage-private"
                  className="h-8 w-full bg-transparent font-mono text-xs focus:outline-none"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProvisioning || !newPrivateName.trim()}
                onClick={() =>
                  void checkNameAvailability(newPrivateName, 'private')
                }
              >
                <Search className="h-3.5 w-3.5" />
                Kiểm tra
              </Button>
            </div>
            {privateCheckStatus && (
              <p className="text-[11px] text-muted-foreground">
                {privateCheckStatus}
              </p>
            )}
          </div>
        )}
      </div>

      {/* 2. PUBLIC REPOSITORY WIZARD CARD */}
      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-500" />
            <span className="text-sm font-semibold">
              Kho lưu trữ Công khai (Public Volume)
            </span>
            <Badge variant="public">Public</Badge>
          </div>

          <div className="flex rounded-lg border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPublicMode('existing')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                publicMode === 'existing'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Dùng Repo có sẵn ({publicCandidates.length})
            </button>
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPublicMode('create')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                publicMode === 'create'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Tự động tạo mới
            </button>
            <button
              type="button"
              disabled={isProvisioning}
              onClick={() => setPublicMode('skip')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                publicMode === 'skip'
                  ? 'bg-secondary text-secondary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Bỏ qua
            </button>
          </div>
        </div>

        {publicMode === 'existing' && (
          <div>
            {publicCandidates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Chưa tìm thấy Repository Public nào có quyền Ghi. Hãy chuyển sang tab <strong>"Tự động tạo mới"</strong>!
              </p>
            ) : (
              <select
                disabled={isProvisioning}
                value={existingPublicFull}
                onChange={(e) => setExistingPublicFull(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">-- Chọn Repository Public có sẵn --</option>
                {publicCandidates.map((r) => (
                  <option key={r.id} value={r.full_name}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {publicMode === 'create' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="flex flex-1 items-center rounded-md border border-input bg-background px-3 text-sm">
                <span className="mr-1 font-mono text-xs text-muted-foreground">
                  {user.login}/
                </span>
                <input
                  disabled={isProvisioning}
                  value={newPublicName}
                  onChange={(e) => {
                    setNewPublicName(e.target.value);
                    setPublicCheckStatus(null);
                  }}
                  placeholder="storage-public"
                  className="h-8 w-full bg-transparent font-mono text-xs focus:outline-none"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProvisioning || !newPublicName.trim()}
                onClick={() =>
                  void checkNameAvailability(newPublicName, 'public')
                }
              >
                <Search className="h-3.5 w-3.5" />
                Kiểm tra
              </Button>
            </div>
            {publicCheckStatus && (
              <p className="text-[11px] text-muted-foreground">
                {publicCheckStatus}
              </p>
            )}
          </div>
        )}
      </div>

      {/* 3. Web Source Repository Protection */}
      <div>
        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <FolderGit2 className="h-3.5 w-3.5" />
          <span>Repository mã nguồn Website (Loại trừ để bảo vệ không lưu file)</span>
        </label>
        <Input
          disabled={isProvisioning}
          value={webRepoName}
          onChange={(e) => setWebRepoName(e.target.value)}
          placeholder={`${user.login}/storage-web`}
          className="font-mono text-xs"
        />
      </div>

      {/* Live Provisioning Steps Log */}
      {progressSteps.length > 0 && (
        <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs">
          {progressSteps.map((step, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>{step}</span>
            </div>
          ))}
        </div>
      )}

      <Button
        className="w-full"
        disabled={
          isProvisioning || (privateMode === 'skip' && publicMode === 'skip')
        }
        onClick={() => void handleRunSetupWizard()}
      >
        {isProvisioning ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang khởi tạo & xác minh hệ thống lưu trữ...</span>
          </>
        ) : (
          <>
            <PlusCircle className="h-4 w-4" />
            <span>Hoàn tất khởi tạo & Vào hệ thống</span>
          </>
        )}
      </Button>
    </div>
  );
}
