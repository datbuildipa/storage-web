import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth.store';
import { useSettingsStore } from '@/stores/settings.store';

/**
 * Automatically clears decrypted GitHub Token & API keys from volatile RAM
 * after `autoLockMinutes` of user inactivity.
 */
export function useAutoLock(): void {
  const token = useAuthStore((s) => s.token);
  const lockSession = useAuthStore((s) => s.lockSession);
  const autoLockMinutes = useSettingsStore((s) => s.settings.autoLockMinutes);
  const language = useSettingsStore((s) => s.settings.language);

  useEffect(() => {
    if (!token || !autoLockMinutes || autoLockMinutes <= 0) {
      return;
    }

    const timeoutMs = autoLockMinutes * 60 * 1000;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let lastReset = 0;

    const scheduleLock = () => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        lockSession();
        toast.info(
          language === 'vi'
            ? `Phiên làm việc đã tự động khóa sau ${autoLockMinutes} phút không hoạt động để bảo vệ Token.`
            : `Session automatically locked after ${autoLockMinutes} minutes of inactivity.`
        );
      }, timeoutMs);
    };

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastReset > 3000) {
        lastReset = now;
        scheduleLock();
      }
    };

    scheduleLock();

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const ev of events) {
      window.addEventListener(ev, handleActivity, { passive: true });
    }

    return () => {
      if (timerId) clearTimeout(timerId);
      for (const ev of events) {
        window.removeEventListener(ev, handleActivity);
      }
    };
  }, [token, autoLockMinutes, lockSession, language]);
}
