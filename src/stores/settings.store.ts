import { create } from 'zustand';
import { githubClient } from '@/api/github-client';
import { dbService, DEFAULT_APP_SETTINGS } from '@/services/db.service';
import { translations, type TranslationSchema } from '@/locales';
import type { AppSettings, AppTheme, TransportCapabilities } from '@/types/storage';

interface SettingsState {
  settings: AppSettings;
  hydrated: boolean;
  capabilities: TransportCapabilities;
  t: TranslationSchema;

  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  probeCapabilities: (force?: boolean) => Promise<TransportCapabilities>;
}

function applyDocumentTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  githubClient.configureTransportGetter(() => ({
    mode: get().settings.transportMode,
    customRelayUrl: get().settings.customRelayUrl,
  }));

  return {
    settings: DEFAULT_APP_SETTINGS,
    hydrated: false,
    capabilities: githubClient.getCapabilities(),
    t: translations[DEFAULT_APP_SETTINGS.language],

    async hydrate() {
      const saved = await dbService.getSettings();
      applyDocumentTheme(saved.theme);
      set({
        settings: saved,
        t: translations[saved.language] || translations.vi,
        hydrated: true,
      });
      const caps = await githubClient.ensureProbed(true);
      set({ capabilities: caps });
    },

    async updateSettings(patch) {
      const next: AppSettings = { ...get().settings, ...patch };
      applyDocumentTheme(next.theme);
      set({
        settings: next,
        t: translations[next.language] || translations.vi,
      });
      await dbService.saveSettings(next);
      if (patch.transportMode !== undefined || patch.customRelayUrl !== undefined) {
        const caps = await githubClient.ensureProbed(true);
        set({ capabilities: caps });
      }
    },

    async probeCapabilities(force = true) {
      const caps = await githubClient.ensureProbed(force);
      set({ capabilities: caps });
      return caps;
    },
  };
});
