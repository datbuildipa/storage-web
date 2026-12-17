import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { authService } from '@/services/auth.service';
import { useAuthStore } from '@/stores/auth.store';
import { useStorageStore } from '@/stores/storage.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';
import type { StorageRepoConfig } from '@/types/storage';

export function AuthConnectPage({
  onReady,
}: {
  onReady: () => void;
}) {
  const { t, language, setLanguage } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const writableRepos = useAuthStore((s) => s.writableRepos);
  const isConnecting = useAuthStore((s) => s.isConnecting);
  const connectWithToken = useAuthStore((s) => s.connectWithToken);
  const disconnect = useAuthStore((s) => s.disconnect);

  const configuredRepos = useStorageStore((s) => s.repositories);
  const setRepositories = useStorageStore((s) => s.setRepositories);
  const syncAllRepositories = useStorageStore((s) => s.syncAllRepositories);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [privateRepoName, setPrivateRepoName] = useState('');
  const [publicRepoName, setPublicRepoName] = useState('');
  const [webRepoName, setWebRepoName] = useState('');
  const [isFinishing, setIsFinishing] = useState(false);

  // Pre-fill repo selections once user authenticates
  useEffect(() => {
    if (!user) return;

    const detectedWeb =
      settings.webSourceRepository ||
      authService.detectHostedWebRepository(user.login);
    const matchingWebInList = writableRepos.find(
      (r) =>
        r.full_name.toLowerCase() === detectedWeb.toLowerCase() ||
        r.name.toLowerCase() === 'storage-web'
    );
    const effectiveWeb = matchingWebInList?.full_name || detectedWeb;
    setWebRepoName(effectiveWeb);

    // Pre-select from previously cached IndexedDB config if available
    const cachedPriv = configuredRepos.find(
      (r) => r.visibility === 'private' && r.isDefault
    );
    const cachedPub = configuredRepos.find(
      (r) => r.visibility === 'public' && r.isDefault
    );

    const candidatePriv =
      (cachedPriv &&
        writableRepos.find((r) => r.full_name === cachedPriv.fullName && r.private)) ||
      writableRepos.find(
        (r) =>
          r.private &&
          r.full_name !== effectiveWeb &&
          r.name.toLowerCase().includes('storage-private')
      ) ||
      writableRepos.find((r) => r.private && r.full_name !== effectiveWeb);

    const candidatePub =
      (cachedPub &&
        writableRepos.find((r) => r.full_name === cachedPub.fullName && !r.private)) ||
      writableRepos.find(
        (r) =>
          !r.private &&
          r.full_name !== effectiveWeb &&
          r.name.toLowerCase().includes('storage-public')
      ) ||
      writableRepos.find((r) => !r.private && r.full_name !== effectiveWeb);

    setPrivateRepoName(candidatePriv?.full_name || '');
    setPublicRepoName(candidatePub?.full_name || '');
  }, [user, writableRepos, configuredRepos, settings.webSourceRepository]);

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    try {
      await connectWithToken(tokenInput);
      setTokenInput(''); // Wipe input state right away
      toast.success('Xác thực GitHub Token thành công!');
    } catch {
      toast.error(t.auth.invalidToken);
    }
  };

  const handleCompleteSetup = async () => {
    if (!privateRepoName && !publicRepoName) {
      toast.error('Vui lòng chọn ít nhất 1 Repository lưu trữ (Private hoặc Public).');
      return;
    }
    if (
      webRepoName &&
      (privateRepoName.toLowerCase() === webRepoName.toLowerCase() ||
        publicRepoName.toLowerCase() === webRepoName.toLowerCase())
    ) {
      toast.error(
        'Không được chọn Repository chứa mã nguồn Website làm nơi lưu trữ file!'
      );
      return;
    }

    setIsFinishing(true);
    try {
      const nextConfigs: StorageRepoConfig[] = [];
      const nowIso = new Date().toISOString();

      // Preserve any extra non-default configured repos that are still accessible & valid
      for (const existing of configuredRepos) {
        if (
          existing.fullName !== privateRepoName &&
          existing.fullName !== publicRepoName &&
          existing.fullName.toLowerCase() !== webRepoName.toLowerCase()
        ) {
          const liveMatch = writableRepos.find(
            (r) => r.full_name === existing.fullName
          );
          if (liveMatch) {
            const actualVis = liveMatch.private ? 'private' : 'public';
            if (actualVis === existing.visibility) {
              nextConfigs.push({ ...existing, isDefault: false });
            }
          }
        }
      }

      if (privateRepoName) {
        const repoObj = writableRepos.find((r) => r.full_name === privateRepoName);
        if (repoObj && repoObj.private) {
          nextConfigs.push({
            id: repoObj.full_name,
            owner: repoObj.owner.login,
            name: repoObj.name,
            fullName: repoObj.full_name,
            visibility: 'private',
            isDefault: true,
            defaultBranch: repoObj.default_branch || 'main',
            addedAt: nowIso,
          });
        }
      }

      if (publicRepoName) {
        const repoObj = writableRepos.find((r) => r.full_name === publicRepoName);
        if (repoObj && !repoObj.private) {
          nextConfigs.push({
            id: repoObj.full_name,
            owner: repoObj.owner.login,
            name: repoObj.name,
            fullName: repoObj.full_name,
            visibility: 'public',
            isDefault: true,
            defaultBranch: repoObj.default_branch || 'main',
            addedAt: nowIso,
          });
        }
      }

      await updateSettings({
        webSourceRepository: webRepoName.trim(),
        defaultUploadVisibility: privateRepoName ? 'private' : 'public',
      });
      await setRepositories(nextConfigs);

      // Pull & reconcile metadata from GitHub so switching browsers restores 100% of files
      await syncAllRepositories(settings.releasePrefix);
      toast.success('Đã đồng bộ kho lưu trữ GitHub sẵn sàng!');
      onReady();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể đồng bộ Repository'
      );
    } finally {
      setIsFinishing(false);
    }
  };

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.contains('dark');
    void updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const privateCandidates = writableRepos.filter(
    (r) => r.private && r.full_name.toLowerCase() !== webRepoName.toLowerCase()
  );
  const publicCandidates = writableRepos.filter(
    (r) => !r.private && r.full_name.toLowerCase() !== webRepoName.toLowerCase()
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center justify-between border-b border-border px-6 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight">
              GitHub Storage Manager
            </h1>
            <p className="text-xs text-muted-foreground">
              Serverless Cloud Storage on GitHub Releases
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="font-mono text-xs"
            onClick={() => setLanguage(language === 'vi' ? 'en' : 'vi')}
          >
            {language.toUpperCase()}
          </Button>
          <Button variant="ghost" size="icon" onClick={toggleTheme}>
            <Sun className="h-4 w-4 dark:hidden" />
            <Moon className="hidden h-4 w-4 dark:block" />
          </Button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10">
        {!user ? (
          <Card className="shadow-lg">
            <CardHeader className="space-y-2">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="h-5 w-5" />
              </div>
              <CardTitle className="text-xl">{t.auth.title}</CardTitle>
              <CardDescription className="leading-relaxed">
                {t.auth.subtitle}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-6">
              <form onSubmit={(e) => void handleTokenSubmit(e)} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">
                    {t.auth.tokenLabel}
                  </label>
                  <div className="relative">
                    <Input
                      type={showToken ? 'text' : 'password'}
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder={t.auth.tokenPlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="pr-10 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showToken ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isConnecting || !tokenInput.trim()}
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t.auth.validating}
                    </>
                  ) : (
                    t.auth.connectBtn
                  )}
                </Button>
              </form>

              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                  <span>{t.auth.securityNoticeTitle}</span>
                </div>
                <ul className="space-y-1.5 text-xs text-muted-foreground">
                  {t.auth.securityPoints.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="shadow-lg">
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src={user.avatar_url}
                    alt={user.login}
                    className="h-11 w-11 rounded-full border border-border"
                  />
                  <div>
                    <CardTitle className="text-lg">
                      {user.name || user.login}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      @{user.login} • {writableRepos.length} writable repositories
                    </p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={disconnect}>
                  {t.common.disconnect}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              <div className="border-t border-border pt-4">
                <h3 className="text-sm font-semibold">{t.auth.setupReposTitle}</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t.auth.setupReposDesc}
                </p>
              </div>

              {writableRepos.length === 0 ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive">
                  {t.auth.noWritableRepos}
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 flex items-center gap-2 text-xs font-medium">
                      <Lock className="h-3.5 w-3.5 text-amber-500" />
                      <span>{t.auth.privateRepoLabel}</span>
                      <Badge variant="private">Private</Badge>
                    </label>
                    <select
                      value={privateRepoName}
                      onChange={(e) => setPrivateRepoName(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">{t.auth.noneOption}</option>
                      {privateCandidates.map((r) => (
                        <option key={r.id} value={r.full_name}>
                          {r.full_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-2 text-xs font-medium">
                      <Globe className="h-3.5 w-3.5 text-emerald-500" />
                      <span>{t.auth.publicRepoLabel}</span>
                      <Badge variant="public">Public</Badge>
                    </label>
                    <select
                      value={publicRepoName}
                      onChange={(e) => setPublicRepoName(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">{t.auth.noneOption}</option>
                      {publicCandidates.map((r) => (
                        <option key={r.id} value={r.full_name}>
                          {r.full_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                      {t.auth.webRepoLabel}
                    </label>
                    <Input
                      value={webRepoName}
                      onChange={(e) => setWebRepoName(e.target.value)}
                      placeholder="owner/storage-web"
                      className="font-mono text-xs"
                    />
                  </div>

                  <Button
                    className="w-full"
                    disabled={isFinishing || (!privateRepoName && !publicRepoName)}
                    onClick={() => void handleCompleteSetup()}
                  >
                    {isFinishing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t.common.loading}
                      </>
                    ) : (
                      t.auth.finishSetupBtn
                    )}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
