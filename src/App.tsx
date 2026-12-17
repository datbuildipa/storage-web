import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { Loader2 } from 'lucide-react';
import { AppLayout } from '@/layouts/AppLayout';
import { AuthConnectPage } from '@/pages/AuthConnectPage';
import { useAuthStore } from '@/stores/auth.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useStorageStore } from '@/stores/storage.store';

const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const FilesPage = lazy(() =>
  import('@/pages/FilesPage').then((m) => ({ default: m.FilesPage }))
);
const UploadManagerPage = lazy(() =>
  import('@/pages/UploadManagerPage').then((m) => ({
    default: m.UploadManagerPage,
  }))
);
const RepositoriesPage = lazy(() =>
  import('@/pages/RepositoriesPage').then((m) => ({
    default: m.RepositoriesPage,
  }))
);
const ReleasesPage = lazy(() =>
  import('@/pages/ReleasesPage').then((m) => ({ default: m.ReleasesPage }))
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const PublicDownloadPage = lazy(() =>
  import('@/pages/PublicDownloadPage').then((m) => ({
    default: m.PublicDownloadPage,
  }))
);

function resolveRouterBasename(): string {
  const base = import.meta.env.BASE_URL || '/';
  if (base === '/' || base === './') return '/';
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

export function App() {
  const hydrated = useSettingsStore((s) => s.hydrated);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const hydrateCachedStorage = useStorageStore((s) => s.hydrateCachedStorage);
  const repositories = useStorageStore((s) => s.repositories);

  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const [setupCompleted, setSetupCompleted] = useState(false);

  useEffect(() => {
    void Promise.all([hydrateSettings(), hydrateCachedStorage()]);
  }, [hydrateSettings, hydrateCachedStorage]);

  useEffect(() => {
    if (!token || !user) {
      setSetupCompleted(false);
    }
  }, [token, user]);

  if (!hydrated) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  const isWorkspaceReady =
    Boolean(token && user) && (setupCompleted || repositories.length > 0);

  return (
    <BrowserRouter basename={resolveRouterBasename()}>
      <Suspense
        fallback={
          <div className="flex h-screen w-full items-center justify-center bg-background">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        }
      >
        <Routes>
          {/* Section 21: Standalone External Public Download Page (Zero login, isolated from Admin) */}
          <Route path="share" element={<PublicDownloadPage />} />

          {/* Authenticated Admin Workspace */}
          {!isWorkspaceReady ? (
            <Route
              path="*"
              element={
                <AuthConnectPage onReady={() => setSetupCompleted(true)} />
              }
            />
          ) : (
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="files" element={<FilesPage scope="all" />} />
              <Route
                path="files/private"
                element={<FilesPage scope="private" />}
              />
              <Route
                path="files/public"
                element={<FilesPage scope="public" />}
              />
              <Route
                path="files/recent"
                element={<FilesPage scope="recent" />}
              />
              <Route
                path="files/favorites"
                element={<FilesPage scope="favorites" />}
              />
              <Route
                path="files/shared"
                element={<FilesPage scope="shared" />}
              />
              <Route path="uploads" element={<UploadManagerPage />} />
              <Route path="repositories" element={<RepositoriesPage />} />
              <Route path="releases" element={<ReleasesPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          )}
        </Routes>
      </Suspense>
      <Toaster richColors position="top-right" closeButton />
    </BrowserRouter>
  );
}

export default App;
