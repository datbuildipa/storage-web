import { useState } from 'react';
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  Clock,
  Cloud,
  Database,
  FolderKanban,
  Globe,
  LayoutDashboard,
  Lock,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Star,
  Sun,
  Upload,
  UploadCloud,
  Wifi,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/menus';
import { QuickUploadDialog } from '@/features/upload/QuickUploadDialog';
import { FloatingUploadDrawer } from '@/features/upload/FloatingUploadDrawer';
import { DuplicateConflictDialog } from '@/features/upload/DuplicateConflictDialog';
import { useAuthStore } from '@/stores/auth.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useStorageStore } from '@/stores/storage.store';
import { useUploadStore } from '@/stores/upload.store';
import { useTranslation } from '@/hooks/useTranslation';
import { useAutoLock } from '@/hooks/useAutoLock';
import { cn } from '@/utils/cn';

export function AppLayout() {
  useAutoLock();
  const { t, language, setLanguage } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const rateLimit = useAuthStore((s) => s.rateLimit);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const hasEncryptedVault = useAuthStore((s) => s.hasEncryptedVault);
  const lockSession = useAuthStore((s) => s.lockSession);
  const disconnect = useAuthStore((s) => s.disconnect);

  const theme = useSettingsStore((s) => s.settings.theme);
  const releasePrefix = useSettingsStore((s) => s.settings.releasePrefix);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const isSyncing = useStorageStore((s) => s.isSyncing);
  const syncAllRepositories = useStorageStore((s) => s.syncAllRepositories);
  const uploadTasks = useUploadStore((s) => s.tasks);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const globalQuery = searchParams.get('q') || '';

  const activeUploadsCount = uploadTasks.filter((task) =>
    ['queued', 'checking', 'hashing', 'preparing_release', 'uploading', 'syncing_metadata'].includes(
      task.status
    )
  ).length;

  const navItems = [
    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard, end: true },
    { to: '/files', label: t.nav.allFiles, icon: FolderKanban, end: true },
    { to: '/files/private', label: t.nav.privateFiles, icon: Lock },
    { to: '/files/public', label: t.nav.publicFiles, icon: Globe },
    { to: '/files/recent', label: t.nav.recentFiles, icon: Clock },
    { to: '/files/favorites', label: t.nav.favorites, icon: Star },
    { to: '/files/shared', label: t.nav.sharedFiles, icon: Share2 },
    {
      to: '/uploads',
      label: t.nav.uploadManager,
      icon: UploadCloud,
      badge: activeUploadsCount > 0 ? activeUploadsCount : undefined,
    },
    { to: '/repositories', label: t.nav.repositories, icon: Database },
    { to: '/releases', label: t.nav.releases, icon: Package },
    { to: '/settings', label: t.nav.settings, icon: Settings },
  ];

  const handleGlobalSearch = (value: string) => {
    if (!location.pathname.startsWith('/files')) {
      navigate(`/files?q=${encodeURIComponent(value)}`);
      return;
    }
    const next = new URLSearchParams(searchParams);
    if (value) next.set('q', value);
    else next.delete('q');
    setSearchParams(next, { replace: true });
  };

  const toggleTheme = () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    void updateSettings({ theme: isCurrentlyDark ? 'light' : 'dark' });
  };

  const handleManualSync = async () => {
    try {
      const summaries = await syncAllRepositories(releasePrefix);
      const totalFiles = summaries.reduce((acc, s) => acc + s.totalFiles, 0);
      toast.success(`Đồng bộ Metadata hoàn tất (${totalFiles} file)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Đồng bộ thất bại');
    }
  };

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => isMobile && setMobileDrawerOpen(false)}
            className={({ isActive }) =>
              cn(
                'group flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                sidebarCollapsed && !isMobile && 'justify-center px-2'
              )
            }
            title={sidebarCollapsed && !isMobile ? item.label : undefined}
          >
            <div className="flex items-center gap-3 truncate">
              <Icon className="h-4 w-4 shrink-0" />
              {(!sidebarCollapsed || isMobile) && (
                <span className="truncate">{item.label}</span>
              )}
            </div>
            {(!sidebarCollapsed || isMobile) && item.badge !== undefined && (
              <span className="ml-2 rounded-full bg-background/20 px-2 py-0.5 text-xs font-semibold">
                {item.badge}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'hidden flex-col border-r border-border bg-card transition-all duration-200 md:flex',
          sidebarCollapsed ? 'w-16' : 'w-64'
        )}
      >
        <div className="flex h-15 items-center justify-between border-b border-border px-3.5 py-3">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Cloud className="h-4 w-4" />
            </div>
            {!sidebarCollapsed && (
              <span className="truncate text-sm font-bold tracking-tight">
                GitHub Storage
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => setSidebarCollapsed((c) => !c)}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
        </div>

        {renderNavLinks(false)}

        {!sidebarCollapsed && rateLimit && (
          <div className="border-t border-border p-3.5 text-xs text-muted-foreground">
            <div className="flex items-center justify-between">
              <span>{t.common.rateLimit}</span>
              <span className="font-mono font-medium text-foreground">
                {rateLimit.remaining}/{rateLimit.limit}
              </span>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Cloud className="h-4 w-4" />
                </div>
                <span className="text-sm font-bold">GitHub Storage</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileDrawerOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {renderNavLinks(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-15 shrink-0 items-center justify-between gap-3 border-b border-border bg-card/80 px-4 py-2.5 backdrop-blur">
          <div className="flex flex-1 items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileDrawerOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>

            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={globalQuery}
                onChange={(e) => handleGlobalSearch(e.target.value)}
                placeholder={t.common.searchPlaceholder}
                className="pl-9"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Connection status pill */}
            <div
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium lg:flex',
                sessionExpired
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              )}
            >
              <Wifi className="h-3.5 w-3.5" />
              <span>
                {sessionExpired ? 'Token Expired' : t.common.connected}
              </span>
            </div>

            <Button
              variant="outline"
              size="icon"
              onClick={() => void handleManualSync()}
              disabled={isSyncing}
              title={t.common.sync}
            >
              <RefreshCw
                className={cn('h-4 w-4', isSyncing && 'animate-spin')}
              />
            </Button>

            <Button onClick={() => setUploadModalOpen(true)} size="sm">
              <Upload className="h-4 w-4" />
              <span className="hidden sm:inline">{t.common.upload}</span>
            </Button>

            {hasEncryptedVault && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  lockSession();
                  toast.info('Đã khóa phiên RAM. Nhập mật khẩu để mở khóa lại.');
                }}
                title={t.common.lockVault}
              >
                <LockKeyhole className="h-4 w-4 text-amber-500" />
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              className="hidden px-2 font-mono text-xs sm:inline-flex"
              onClick={() => setLanguage(language === 'vi' ? 'en' : 'vi')}
            >
              {language.toUpperCase()}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              title={`Theme (${theme})`}
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>

            {user && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-2 rounded-full border border-border p-0.5 pr-2.5 transition-colors hover:bg-accent focus:outline-none"
                  >
                    <img
                      src={user.avatar_url}
                      alt={user.login}
                      className="h-7 w-7 rounded-full object-cover"
                    />
                    <span className="hidden max-w-[7rem] truncate text-xs font-medium sm:inline">
                      {user.login}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-semibold">
                      {user.name || user.login}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      @{user.login}
                    </p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => navigate('/settings')}>
                    <Settings className="h-4 w-4" />
                    <span>{t.nav.settings}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      window.open(user.html_url, '_blank', 'noopener,noreferrer')
                    }
                  >
                    <Globe className="h-4 w-4" />
                    <span>GitHub Profile</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {hasEncryptedVault && (
                    <DropdownMenuItem
                      onClick={() => {
                        lockSession();
                        toast.info('Đã khóa phiên làm việc.');
                      }}
                    >
                      <LockKeyhole className="h-4 w-4 text-amber-500" />
                      <span>{t.common.lockVault}</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => void disconnect(false)}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{t.common.logout}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>

      <QuickUploadDialog
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
      />
      <FloatingUploadDrawer />
      <DuplicateConflictDialog />
    </div>
  );
}
