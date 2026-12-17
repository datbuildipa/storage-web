import { create } from 'zustand';
import { githubClient } from '@/api/github-client';
import { authService } from '@/services/auth.service';
import type {
  GitHubRateLimitResource,
  GitHubRepository,
  GitHubUser,
} from '@/types/github';

interface AuthState {
  /**
   * Security guarantee: Held STRICTLY in JS volatile memory.
   * Never persisted in plaintext to LocalStorage, SessionStorage, or IndexedDB.
   */
  token: string | null;
  user: GitHubUser | null;
  accessibleRepos: GitHubRepository[];
  writableRepos: GitHubRepository[];
  rateLimit: GitHubRateLimitResource | null;
  isConnecting: boolean;
  sessionExpired: boolean;
  error: string | null;

  connectWithToken: (token: string) => Promise<void>;
  refreshRepositoriesAndRateLimit: () => Promise<void>;
  disconnect: () => void;
  setRateLimit: (rate: GitHubRateLimitResource) => void;
  markSessionExpired: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => {
  // Wire in-memory token getter to githubClient once
  githubClient.configureTokenGetter(() => get().token);
  githubClient.onRateLimit((rate) => {
    set({ rateLimit: rate });
  });
  githubClient.onUnauthorized(() => {
    if (get().token) {
      set({ sessionExpired: true });
    }
  });

  return {
    token: null,
    user: null,
    accessibleRepos: [],
    writableRepos: [],
    rateLimit: null,
    isConnecting: false,
    sessionExpired: false,
    error: null,

    async connectWithToken(rawToken: string) {
      set({ isConnecting: true, error: null, sessionExpired: false });
      try {
        const cleanToken = rawToken.trim();
        const context = await authService.validateTokenAndFetchContext(cleanToken);
        set({
          token: cleanToken,
          user: context.user,
          accessibleRepos: context.repositories,
          writableRepos: context.writableRepositories,
          rateLimit: context.rateLimit,
          isConnecting: false,
          sessionExpired: false,
          error: null,
        });
      } catch (err) {
        set({
          token: null,
          user: null,
          isConnecting: false,
          error: err instanceof Error ? err.message : 'Authentication failed',
        });
        throw err;
      }
    },

    async refreshRepositoriesAndRateLimit() {
      const token = get().token;
      if (!token) return;
      const context = await authService.validateTokenAndFetchContext(token);
      set({
        user: context.user,
        accessibleRepos: context.repositories,
        writableRepos: context.writableRepositories,
        rateLimit: context.rateLimit,
      });
    },

    disconnect() {
      set({
        token: null,
        user: null,
        accessibleRepos: [],
        writableRepos: [],
        rateLimit: null,
        sessionExpired: false,
        error: null,
      });
    },

    setRateLimit(rate) {
      set({ rateLimit: rate });
    },

    markSessionExpired() {
      set({ sessionExpired: true });
    },
  };
});
