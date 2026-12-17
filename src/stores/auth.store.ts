import { create } from 'zustand';
import { githubClient } from '@/api/github-client';
import { authService } from '@/services/auth.service';
import { vaultService } from '@/services/vault.service';
import type {
  GitHubRateLimitResource,
  GitHubRepository,
  GitHubUser,
} from '@/types/github';
import type { ShortLinkProviderId } from '@/types/storage';

interface AuthState {
  /**
   * Security guarantee: All decrypted secrets below exist STRICTLY in JS volatile RAM.
   * Never persisted in plaintext to LocalStorage, SessionStorage, or IndexedDB.
   */
  token: string | null;
  shortLinkApiKeys: Partial<Record<ShortLinkProviderId, string>>;
  secureShareAdminToken: string | null;

  hasEncryptedVault: boolean;
  vaultLoginHint: string | null;
  isLocked: boolean;

  user: GitHubUser | null;
  accessibleRepos: GitHubRepository[];
  writableRepos: GitHubRepository[];
  tokenScopesHeader: string;
  rateLimit: GitHubRateLimitResource | null;
  isConnecting: boolean;
  sessionExpired: boolean;
  error: string | null;

  refreshVaultStatus: () => Promise<void>;
  connectWithToken: (token: string) => Promise<void>;
  unlockWithMasterPassword: (masterPassword: string) => Promise<void>;
  saveCurrentSecretsToVault: (masterPassword: string) => Promise<void>;
  lockSession: () => void;
  wipeSavedVault: () => Promise<void>;
  setShortLinkApiKey: (provider: ShortLinkProviderId, apiKey: string) => void;
  setSecureShareAdminToken: (adminToken: string) => void;
  refreshRepositoriesAndRateLimit: () => Promise<void>;
  disconnect: (alsoDeleteVault?: boolean) => Promise<void>;
  setRateLimit: (rate: GitHubRateLimitResource) => void;
  markSessionExpired: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => {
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
    shortLinkApiKeys: {},
    secureShareAdminToken: null,

    hasEncryptedVault: false,
    vaultLoginHint: null,
    isLocked: false,

    user: null,
    accessibleRepos: [],
    writableRepos: [],
    tokenScopesHeader: '',
    rateLimit: null,
    isConnecting: false,
    sessionExpired: false,
    error: null,

    async refreshVaultStatus() {
      const meta = await vaultService.getVaultMetadata();
      set({
        hasEncryptedVault: Boolean(meta),
        vaultLoginHint: meta?.accountLoginHint || null,
      });
    },

    async connectWithToken(rawToken: string) {
      set({ isConnecting: true, error: null, sessionExpired: false });
      try {
        const cleanToken = rawToken.trim();
        const context = await authService.validateTokenAndFetchContext(cleanToken);
        const meta = await vaultService.getVaultMetadata();
        set({
          token: cleanToken,
          user: context.user,
          accessibleRepos: context.repositories,
          writableRepos: context.writableRepositories,
          tokenScopesHeader: context.oauthScopes,
          rateLimit: context.rateLimit,
          hasEncryptedVault: Boolean(meta),
          vaultLoginHint: meta?.accountLoginHint || context.user.login,
          isLocked: false,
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

    async unlockWithMasterPassword(masterPassword: string) {
      set({ isConnecting: true, error: null, sessionExpired: false });
      try {
        const secrets = await vaultService.unlockVault(masterPassword);
        const context = await authService.validateTokenAndFetchContext(
          secrets.githubToken
        );
        set({
          token: secrets.githubToken,
          shortLinkApiKeys: secrets.shortLinkApiKeys || {},
          secureShareAdminToken: secrets.secureShareAdminToken || null,
          user: context.user,
          accessibleRepos: context.repositories,
          writableRepos: context.writableRepositories,
          tokenScopesHeader: context.oauthScopes,
          rateLimit: context.rateLimit,
          hasEncryptedVault: true,
          vaultLoginHint: context.user.login,
          isLocked: false,
          isConnecting: false,
          sessionExpired: false,
          error: null,
        });
      } catch (err) {
        set({
          isConnecting: false,
          error: err instanceof Error ? err.message : 'Failed to unlock vault',
        });
        throw err;
      }
    },

    async saveCurrentSecretsToVault(masterPassword: string) {
      const state = get();
      if (!state.token) {
        throw new Error('No active GitHub Token in RAM to encrypt.');
      }
      await vaultService.encryptAndSaveVault({
        masterPassword,
        secrets: {
          githubToken: state.token,
          shortLinkApiKeys: state.shortLinkApiKeys,
          secureShareAdminToken: state.secureShareAdminToken || undefined,
        },
        accountLoginHint: state.user?.login,
      });
      set({
        hasEncryptedVault: true,
        vaultLoginHint: state.user?.login || state.vaultLoginHint,
      });
    },

    lockSession() {
      // Immediately scrub sensitive secrets from RAM while keeping encrypted vault in IndexedDB
      set((state) => ({
        token: null,
        shortLinkApiKeys: {},
        secureShareAdminToken: null,
        isLocked: state.hasEncryptedVault,
        user: state.hasEncryptedVault ? state.user : null,
        sessionExpired: false,
        error: null,
      }));
    },

    async wipeSavedVault() {
      await vaultService.deleteVault();
      set({
        hasEncryptedVault: false,
        vaultLoginHint: null,
        isLocked: false,
      });
    },

    setShortLinkApiKey(provider, apiKey) {
      const trimmed = apiKey.trim();
      set((state) => {
        const next = { ...state.shortLinkApiKeys };
        if (trimmed) {
          next[provider] = trimmed;
        } else {
          delete next[provider];
        }
        return { shortLinkApiKeys: next };
      });
    },

    setSecureShareAdminToken(adminToken) {
      set({ secureShareAdminToken: adminToken.trim() || null });
    },

    async refreshRepositoriesAndRateLimit() {
      const token = get().token;
      if (!token) return;
      const context = await authService.validateTokenAndFetchContext(token);
      set({
        user: context.user,
        accessibleRepos: context.repositories,
        writableRepos: context.writableRepositories,
        tokenScopesHeader: context.oauthScopes,
        rateLimit: context.rateLimit,
      });
    },

    async disconnect(alsoDeleteVault = false) {
      if (alsoDeleteVault) {
        await vaultService.deleteVault();
      }
      const meta = alsoDeleteVault ? null : await vaultService.getVaultMetadata();
      set({
        token: null,
        shortLinkApiKeys: {},
        secureShareAdminToken: null,
        hasEncryptedVault: Boolean(meta),
        vaultLoginHint: meta?.accountLoginHint || null,
        isLocked: false,
        user: null,
        accessibleRepos: [],
        writableRepos: [],
        tokenScopesHeader: '',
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
