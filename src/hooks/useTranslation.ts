import { useSettingsStore } from '@/stores/settings.store';

export function useTranslation() {
  const t = useSettingsStore((s) => s.t);
  const language = useSettingsStore((s) => s.settings.language);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return {
    t,
    language,
    setLanguage: (lang: 'vi' | 'en') => updateSettings({ language: lang }),
  };
}
