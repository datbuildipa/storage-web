import { githubClient } from '@/api/github-client';
import { GITHUB_API_BASE, GITHUB_API_VERSION } from '@/config/constants';
import type {
  GitHubRateLimitResource,
  GitHubRateLimitResponse,
  GitHubRepository,
  GitHubUser,
} from '@/types/github';

export interface AuthValidationResult {
  user: GitHubUser;
  repositories: GitHubRepository[];
  writableRepositories: GitHubRepository[];
  rateLimit: GitHubRateLimitResource;
  oauthScopes: string; // Empty string for Fine-grained PATs, comma-separated scopes for Classic PATs
}

export const authService = {
  /**
   * Validates a GitHub Personal Access Token, inspects OAuth scope headers,
   * fetches the authenticated user profile, accessible repositories, and API rate limit.
   */
  async validateTokenAndFetchContext(token: string): Promise<AuthValidationResult> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new Error('Token cannot be empty');
    }

    // Fetch /user directly first to inspect X-OAuth-Scopes header for repo creation capability detection
    const userRes = await fetch(`${GITHUB_API_BASE}/user`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cleanToken}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
      cache: 'no-store',
    });

    if (!userRes.ok) {
      let msg = `GitHub authentication failed (${userRes.status})`;
      try {
        const body = (await userRes.json()) as { message?: string };
        if (body?.message) msg = body.message;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const oauthScopes = userRes.headers.get('x-oauth-scopes') || '';
    const user = (await userRes.json()) as GitHubUser;

    const [rateLimitRes, repositories] = await Promise.all([
      githubClient.request<GitHubRateLimitResponse>('/rate_limit', {
        tokenOverride: cleanToken,
      }),
      githubClient.paginate<GitHubRepository>(
        '/user/repos',
        {
          sort: 'updated',
          direction: 'desc',
          affiliation: 'owner,collaborator,organization_member',
        },
        { tokenOverride: cleanToken }
      ),
    ]);

    const writableRepositories = repositories.filter(
      (repo) =>
        !repo.archived &&
        !repo.disabled &&
        (repo.permissions?.push === true ||
          repo.permissions?.admin === true ||
          repo.permissions?.maintain === true ||
          repo.owner.login.toLowerCase() === user.login.toLowerCase())
    );

    return {
      user,
      repositories,
      writableRepositories,
      rateLimit: rateLimitRes.resources.core || rateLimitRes.rate,
      oauthScopes,
    };
  },

  /**
   * Determines whether the current token likely has permission to create new repositories.
   * - Classic PATs expose `X-OAuth-Scopes`: requires `repo` or `public_repo`.
   * - Fine-grained PATs have empty `X-OAuth-Scopes`: requires account `Administration: Read & write`
   *   with "All repositories" access; otherwise `POST /user/repos` returns 403/422 which we handle cleanly.
   */
  analyzeRepoCreationCapability(oauthScopes: string): {
    tokenKind: 'classic' | 'fine_grained';
    canLikelyCreatePrivate: boolean;
    canLikelyCreatePublic: boolean;
  } {
    if (!oauthScopes.trim()) {
      return {
        tokenKind: 'fine_grained',
        canLikelyCreatePrivate: true, // Confirmed definitively when POST /user/repos runs
        canLikelyCreatePublic: true,
      };
    }
    const scopes = oauthScopes
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const hasFullRepo = scopes.includes('repo');
    const hasPublicRepo = hasFullRepo || scopes.includes('public_repo');
    return {
      tokenKind: 'classic',
      canLikelyCreatePrivate: hasFullRepo,
      canLikelyCreatePublic: hasPublicRepo,
    };
  },

  async fetchRateLimit(): Promise<GitHubRateLimitResource> {
    const res = await githubClient.request<GitHubRateLimitResponse>('/rate_limit');
    return res.resources.core || res.rate;
  },

  detectHostedWebRepository(currentLogin?: string): string {
    if (typeof window === 'undefined') return '';
    const { hostname, pathname } = window.location;
    const match = hostname.match(/^([a-zA-Z0-9-]+)\.github\.io$/i);
    if (match) {
      const owner = match[1];
      const firstSeg = pathname.split('/').filter(Boolean)[0];
      if (firstSeg) {
        return `${owner}/${firstSeg}`;
      }
    }
    if (currentLogin) {
      return `${currentLogin}/storage-web`;
    }
    return '';
  },
};
