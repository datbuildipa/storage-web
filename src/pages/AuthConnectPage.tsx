import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Unlock,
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
import { Switch } from '@/components/ui/primitives';
import { RepositorySetupWizard } from '@/features/setup/RepositorySetupWizard';
import { useAuthStore } from '@/stores/auth.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTranslation } from '@/hooks/useTranslation';

export function AuthConnectPage({
  onReady,
}: {
  onReady: () => void;
}) {
  const { t, language, setLanguage } = useTranslation();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const writableRepos = useAuthStore((s) => s.writableRepos);
  const isConnecting = useAuthStore((s) => s.isConnecting);
  const hasEncryptedVault = useAuthStore((s) => s.hasEncryptedVault);
  const vaultLoginHint = useAuthStore((s) => s.vaultLoginHint);
  const isLocked = useAuthStore((s) => s.isLocked);

  const refreshVaultStatus = useAuthStore((s) => s.refreshVaultStatus);
  const connectWithToken = useAuthStore((s) => s.connectWithToken);
  const unlockWithMasterPassword = useAuthStore(
    (s) => s.unlockWithMasterPassword
  );
  const saveCurrentSecretsToVault = useAuthStore(
    (s) => s.saveCurrentSecretsToVault
  );
  const wipeSavedVault = useAuthStore((s) => s.wipeSavedVault);
  const disconnect = useAuthStore((s) => s.disconnect);

  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [authTab, setAuthTab] = useState<'unlock' | 'token'>('token');
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);

  // Optional Remember Token encrypted with AES-256-GCM + PBKDF2 Master Password
  const [rememberInVault, setRememberInVault] = useState(false);
  const [vaultPassword, setVaultPassword] = useState('');
  const [vaultPasswordConfirm, setVaultPasswordConfirm] = useState('');

  // Unlock existing vault password
  const [unlockPassword, setUnlockPassword] = useState('');

  useEffect(() => {
    void refreshVaultStatus();
  }, [refreshVaultStatus]);

  useEffect(() => {
    if (hasEncryptedVault || isLocked) {
      setAuthTab('unlock');
    } else {
      setAuthTab('token');
    }
  }, [hasEncryptedVault, isLocked]);

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;

    if (rememberInVault) {
      if (vaultPassword.length < 6) {
        toast.error('Mật khẩu mã hóa Token (AES-256-GCM) phải có ít nhất 6 ký tự.');
        return;
      }
      if (vaultPassword !== vaultPasswordConfirm) {
        toast.error('Mật khẩu xác nhận không khớp.');
        return;
      }
    }

    try {
      await connectWithToken(tokenInput);
      setTokenInput('');

      if (rememberInVault) {
        await saveCurrentSecretsToVault(vaultPassword);
        setVaultPassword('');
        setVaultPasswordConfirm('');
        toast.success(
          'Đã xác thực & lưu Token mã hóa AES-256-GCM (PBKDF2) an toàn trên thiết bị!'
        );
      } else {
        toast.success('Xác thực GitHub Token thành công (chỉ lưu trong RAM)!');
      }
    } catch {
      toast.error(t.auth.invalidToken);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword) return;
    try {
      await unlockWithMasterPassword(unlockPassword);
      setUnlockPassword('');
      toast.success('Đã giải mã Vault vào bộ nhớ RAM và kết nối GitHub!');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Mật khẩu mở khóa không chính xác.'
      );
    }
  };

  const handleDeleteSavedVault = async () => {
    await wipeSavedVault();
    setAuthTab('token');
    toast.success('Đã xóa Vault mã hóa khỏi IndexedDB của thiết bị này.');
  };

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.contains('dark');
    void updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const isAuthenticatedInRam = Boolean(token && user);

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
        {!isAuthenticatedInRam ? (
          <Card className="shadow-lg">
            <CardHeader className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {authTab === 'unlock' && hasEncryptedVault ? (
                    <Lock className="h-5 w-5" />
                  ) : (
                    <KeyRound className="h-5 w-5" />
                  )}
                </div>

                {hasEncryptedVault && (
                  <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setAuthTab('unlock')}
                      className={`rounded-md px-3 py-1 font-medium ${
                        authTab === 'unlock'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Mở khóa Vault
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthTab('token')}
                      className={`rounded-md px-3 py-1 font-medium ${
                        authTab === 'token'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Nhập Token mới
                    </button>
                  </div>
                )}
              </div>

              <CardTitle className="text-xl">
                {authTab === 'unlock' && hasEncryptedVault
                  ? `Mở khóa phiên bảo mật${vaultLoginHint ? ` (@${vaultLoginHint})` : ''}`
                  : t.auth.title}
              </CardTitle>
              <CardDescription className="leading-relaxed">
                {authTab === 'unlock' && hasEncryptedVault
                  ? 'Token của bạn đang được mã hóa AES-256-GCM (PBKDF2) trong IndexedDB. Nhập mật khẩu riêng để giải mã Token vào bộ nhớ RAM.'
                  : t.auth.subtitle}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-6">
              {authTab === 'unlock' && hasEncryptedVault ? (
                <form
                  onSubmit={(e) => void handleUnlockSubmit(e)}
                  className="space-y-4"
                >
                  <div>
                    <label className="mb-1.5 block text-sm font-medium">
                      Mật khẩu mở khóa Vault (AES-256-GCM)
                    </label>
                    <Input
                      type="password"
                      value={unlockPassword}
                      onChange={(e) => setUnlockPassword(e.target.value)}
                      placeholder="Nhập mật khẩu mở khóa..."
                      autoComplete="current-password"
                      autoFocus
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      className="flex-1"
                      disabled={isConnecting || !unlockPassword}
                    >
                      {isConnecting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Đang giải mã & kết nối...</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-4 w-4" />
                          <span>Mở khóa & Vào hệ thống</span>
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDeleteSavedVault()}
                      title="Xóa Vault đã lưu trên thiết bị này"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={(e) => void handleTokenSubmit(e)}
                  className="space-y-4"
                >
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

                  {/* Section 18: Optional AES-256-GCM + PBKDF2 Encrypted Vault */}
                  <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold">
                          Ghi nhớ Token an toàn trên thiết bị (AES-256-GCM)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Mã hóa bằng Web Crypto PBKDF2 (310.000 vòng) với mật khẩu riêng. Không lưu mật khẩu hay khóa giải mã.
                        </p>
                      </div>
                      <Switch
                        checked={rememberInVault}
                        onCheckedChange={setRememberInVault}
                      />
                    </div>

                    {rememberInVault && (
                      <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                        <Input
                          type="password"
                          value={vaultPassword}
                          onChange={(e) => setVaultPassword(e.target.value)}
                          placeholder="Mật khẩu mở khóa (>= 6 ký tự)"
                          autoComplete="new-password"
                        />
                        <Input
                          type="password"
                          value={vaultPasswordConfirm}
                          onChange={(e) =>
                            setVaultPasswordConfirm(e.target.value)
                          }
                          placeholder="Xác nhận mật khẩu"
                          autoComplete="new-password"
                        />
                      </div>
                    )}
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
              )}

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
                    src={user!.avatar_url}
                    alt={user!.login}
                    className="h-11 w-11 rounded-full border border-border"
                  />
                  <div>
                    <CardTitle className="text-lg">
                      {user!.name || user!.login}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      @{user!.login} • {writableRepos.length} writable repositories
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void disconnect(false)}
                >
                  {t.common.disconnect}
                </Button>
              </div>
            </CardHeader>

            <CardContent>
              <RepositorySetupWizard onComplete={onReady} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
