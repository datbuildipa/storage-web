import { githubClient, GitHubApiError } from '@/api/github-client';
import { utf8ToBase64 } from '@/utils/crypto';
import type {
  GitHubContentWriteResponse,
  GitHubRepository,
} from '@/types/github';
import type { FileVisibility } from '@/types/storage';

export function splitRepoFullName(fullName: string): { owner: string; repo: string } {
  const parts = fullName.trim().split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid repository identifier: "${fullName}"`);
  }
  return { owner: parts[0], repo: parts[1] };
}

export const repositoryService = {
  async getRepository(fullName: string): Promise<GitHubRepository> {
    const { owner, repo } = splitRepoFullName(fullName);
    return githubClient.request<GitHubRepository>(`/repos/${owner}/${repo}`);
  },

  async listAccessibleRepositories(): Promise<GitHubRepository[]> {
    const all = await githubClient.paginate<GitHubRepository>('/user/repos', {
      sort: 'updated',
      direction: 'desc',
      affiliation: 'owner,collaborator,organization_member',
    });
    return all.filter((r) => !r.archived && !r.disabled);
  },

  /**
   * Verifies before EVERY upload or visibility conversion that:
   * 1. Target repository is NOT the website source code repository.
   * 2. Target repository still exists on GitHub and is writable.
   * 3. Target repository's actual live Public/Private status matches expectedVisibility.
   */
  async verifyRepositoryForStorage(params: {
    fullName: string;
    expectedVisibility: FileVisibility;
    webSourceRepository?: string;
  }): Promise<GitHubRepository> {
    const normalizedTarget = params.fullName.trim().toLowerCase();
    const normalizedWeb = (params.webSourceRepository || '').trim().toLowerCase();

    if (normalizedWeb && normalizedTarget === normalizedWeb) {
      throw new Error(
        `Security policy blocked operation: "${params.fullName}" is configured as the website source repository. User files must never be stored in the website source repository.`
      );
    }

    const repo = await this.getRepository(params.fullName);

    if (repo.archived || repo.disabled) {
      throw new Error(`Repository "${repo.full_name}" is archived or disabled on GitHub.`);
    }

    if (repo.permissions && !repo.permissions.push && !repo.permissions.admin && !repo.permissions.maintain) {
      throw new Error(
        `Your GitHub Token does not have Write (Contents: Read & Write) permission on "${repo.full_name}".`
      );
    }

    const actualVisibility: FileVisibility = repo.private ? 'private' : 'public';
    if (actualVisibility !== params.expectedVisibility) {
      throw new Error(
        `Visibility mismatch on "${repo.full_name}": expected a ${params.expectedVisibility.toUpperCase()} repository, but GitHub reports this repository is currently ${actualVisibility.toUpperCase()}. Operation aborted to protect data privacy.`
      );
    }

    return repo;
  },

  /**
   * Ensures a brand-new empty GitHub repository has at least 1 commit on its default branch,
   * because GitHub's Create Release API fails with 422 on 0-commit empty repositories.
   */
  async ensureRepositoryInitialized(fullName: string): Promise<void> {
    const { owner, repo } = splitRepoFullName(fullName);
    try {
      await githubClient.request(`/repos/${owner}/${repo}/commits?per_page=1`);
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 409 || err.status === 404)) {
        // 409 "Git Repository is empty." -> create an initial README.md via Contents API
        const readmeText = `# ${repo}\n\nManaged storage repository powered by GitHub Storage Manager.\n`;
        await githubClient.request<GitHubContentWriteResponse>(
          `/repos/${owner}/${repo}/contents/README.md`,
          {
            method: 'PUT',
            body: {
              message: 'chore: initialize storage repository',
              content: utf8ToBase64(readmeText),
            },
          }
        );
        return;
      }
      throw err;
    }
  },
};
