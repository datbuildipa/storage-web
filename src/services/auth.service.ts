import { githubClient } from '@/api/github-client';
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
}

export const authService = {
  /**
   * Validates a GitHub Personal Access Token, fetches the authenticated user profile,
   * accessible repositories, and API rate limit.
   */
  async validateTokenAndFetchContext(token: string): Promise<AuthValidationResult> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new Error('Token cannot be empty');
    }

    const [user, rateLimitRes, repositories] = await Promise.all([
      githubClient.request<GitHubUser>('/user', { tokenOverride: cleanToken }),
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
    };
  },

  async fetchRateLimit(): Promise<GitHubRateLimitResource> {
    const res = await githubClient.request<GitHubRateLimitResponse>('/rate_limit');
    return res.resources.core || res.rate;
  },

  /**
   * Attempts to infer the current GitHub Pages hosting repository (`owner/repo`)
   * when deployed on `https://<owner>.github.io/<repo>/` so we automatically exclude
   * the website source code repository from storing user files.
   */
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
