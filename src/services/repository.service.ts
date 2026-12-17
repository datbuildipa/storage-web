import { githubClient, GitHubApiError } from '@/api/github-client';
import { METADATA_FILE_PATH } from '@/config/constants';
import { createEmptyMetadataDocument } from '@/services/metadata.service';
import { releaseService } from '@/services/release.service';
import { utf8ToBase64 } from '@/utils/crypto';
import type {
  GitHubContentFileResponse,
  GitHubContentWriteResponse,
  GitHubRelease,
  GitHubRepository,
} from '@/types/github';
import type {
  FileVisibility,
  ReleaseRotationStrategy,
} from '@/types/storage';

export function splitRepoFullName(fullName: string): { owner: string; repo: string } {
  const parts = fullName.trim().split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid repository identifier: "${fullName}"`);
  }
  return { owner: parts[0], repo: parts[1] };
}

export function sanitizeRepositoryName(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface ProvisionRepositoryProgress {
  step:
    | 'checking_existence'
    | 'creating_repo'
    | 'initializing_readme'
    | 'initializing_metadata'
    | 'creating_first_release'
    | 'verifying_access'
    | 'completed';
  detail: string;
}

export class RepoCreationPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepoCreationPermissionError';
  }
}

export const repositoryService = {
  async getRepository(fullName: string): Promise<GitHubRepository> {
    const { owner, repo } = splitRepoFullName(fullName);
    return githubClient.request<GitHubRepository>(`/repos/${owner}/${repo}`);
  },

  /**
   * Checks whether `owner/repoName` already exists on GitHub.
   * Returns the repository object if found, or `null` if 404.
   */
  async checkRepositoryExists(
    owner: string,
    repoName: string
  ): Promise<GitHubRepository | null> {
    const cleanName = sanitizeRepositoryName(repoName);
    if (!cleanName) return null;
    try {
      return await githubClient.request<GitHubRepository>(
        `/repos/${owner}/${cleanName}`
      );
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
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
   * Section 17: Automatically creates and provisions a brand-new Private or Public storage repository:
   * 1. Verifies repository does NOT already exist (NEVER overwrites or alters privacy of an existing repo!).
   * 2. Creates the repository via `POST /user/repos` (detecting missing Token permissions and guiding the user).
   * 3. Initializes `README.md` and `.github-storage/metadata.v1.json`.
   * 4. Creates the first managed storage GitHub Release (`storage-YYYY-MM-001`).
   * 5. Verifies repository read/write access and exact Private/Public state.
   */
  async createAndBootstrapRepository(params: {
    ownerLogin: string;
    repoName: string;
    visibility: FileVisibility;
    releasePrefix: string;
    releaseStrategy: ReleaseRotationStrategy;
    webSourceRepository?: string;
    onProgress?: (progress: ProvisionRepositoryProgress) => void;
  }): Promise<{
    repository: GitHubRepository;
    firstRelease: GitHubRelease;
  }> {
    const cleanName = sanitizeRepositoryName(params.repoName);
    if (!cleanName) {
      throw new Error('Tên Repository không hợp lệ.');
    }

    const fullName = `${params.ownerLogin}/${cleanName}`;
    if (
      params.webSourceRepository &&
      fullName.toLowerCase() === params.webSourceRepository.trim().toLowerCase()
    ) {
      throw new Error(
        `Không thể tạo hoặc sử dụng "${fullName}" vì trùng với Repository mã nguồn Website.`
      );
    }

    // 1. Strictly check existence first so we NEVER overwrite or change privacy of an existing repo
    params.onProgress?.({
      step: 'checking_existence',
      detail: `Kiểm tra sự tồn tại của ${fullName}...`,
    });
    const existing = await this.checkRepositoryExists(params.ownerLogin, cleanName);
    if (existing) {
      const existingVis = existing.private ? 'private' : 'public';
      throw new Error(
        `Repository "${existing.full_name}" đã tồn tại ở chế độ ${existingVis.toUpperCase()}. Hệ thống không ghi đè hoặc thay đổi quyền riêng tư của Repository hiện có — vui lòng chọn "Sử dụng Repository có sẵn" hoặc đặt tên khác.`
      );
    }

    // 2. Create repository via POST /user/repos
    params.onProgress?.({
      step: 'creating_repo',
      detail: `Đang tạo Repository ${params.visibility.toUpperCase()} "${fullName}"...`,
    });
    let createdRepo: GitHubRepository;
    try {
      createdRepo = await githubClient.request<GitHubRepository>('/user/repos', {
        method: 'POST',
        body: {
          name: cleanName,
          description:
            params.visibility === 'private'
              ? 'GitHub Storage Manager - Private Cloud Storage Volume'
              : 'GitHub Storage Manager - Public Cloud Storage Volume',
          private: params.visibility === 'private',
          auto_init: false,
          has_issues: false,
          has_projects: false,
          has_wiki: false,
        },
      });
    } catch (err) {
      if (
        err instanceof GitHubApiError &&
        (err.status === 403 || err.status === 401 || err.status === 422)
      ) {
        if (err.message.toLowerCase().includes('name already exists')) {
          throw new Error(
            `Tên Repository "${cleanName}" đã tồn tại trên tài khoản của bạn. Vui lòng chọn "Sử dụng Repository có sẵn" hoặc nhập tên khác.`
          );
        }
        throw new RepoCreationPermissionError(
          `Token hiện tại không có quyền tạo Repository mới (${err.message}). Với Fine-grained PAT, cần cấp quyền "Administration: Read and write" ở phạm vi All repositories, hoặc bạn hãy tạo Repository "${cleanName}" thủ công trên GitHub rồi chọn chế độ "Sử dụng Repository có sẵn".`
        );
      }
      throw err;
    }

    // 3. Initialize README.md
    params.onProgress?.({
      step: 'initializing_readme',
      detail: `Khởi tạo README.md cho ${createdRepo.full_name}...`,
    });
    await this.ensureRepositoryInitialized(createdRepo.full_name, params.visibility);

    // 4. Initialize .github-storage/metadata.v1.json structure
    params.onProgress?.({
      step: 'initializing_metadata',
      detail: `Khởi tạo cấu trúc Metadata cho ${createdRepo.full_name}...`,
    });
    await this.ensureMetadataStructureInitialized(
      createdRepo.full_name,
      params.visibility
    );

    // 5. Create first managed storage Release
    params.onProgress?.({
      step: 'creating_first_release',
      detail: `Khởi tạo Release lưu trữ đầu tiên cho ${createdRepo.full_name}...`,
    });
    const { release, releaseSlot } = await releaseService.acquireWritableRelease({
      fullName: createdRepo.full_name,
      prefix: params.releasePrefix,
      strategy: params.releaseStrategy,
    });
    releaseSlot();

    // 6. Final permission & visibility verification
    params.onProgress?.({
      step: 'verifying_access',
      detail: `Xác minh phân quyền và trạng thái bảo mật của ${createdRepo.full_name}...`,
    });
    const verifiedRepo = await this.verifyRepositoryForStorage({
      fullName: createdRepo.full_name,
      expectedVisibility: params.visibility,
      webSourceRepository: params.webSourceRepository,
    });

    params.onProgress?.({
      step: 'completed',
      detail: `Hoàn tất khởi tạo ${verifiedRepo.full_name} (${release.tag_name})`,
    });

    return {
      repository: verifiedRepo,
      firstRelease: release,
    };
  },

  /**
   * Ensures an existing selected repository has README + metadata structure + at least 1 managed Release
   * without overwriting any existing README, metadata, or releases, and NEVER altering repo visibility.
   */
  async bootstrapExistingRepositoryIfNeeded(params: {
    fullName: string;
    expectedVisibility: FileVisibility;
    releasePrefix: string;
    releaseStrategy: ReleaseRotationStrategy;
    webSourceRepository?: string;
    onProgress?: (progress: ProvisionRepositoryProgress) => void;
  }): Promise<GitHubRepository> {
    params.onProgress?.({
      step: 'verifying_access',
      detail: `Kiểm tra quyền và chế độ ${params.expectedVisibility.toUpperCase()} trên ${params.fullName}...`,
    });
    const verified = await this.verifyRepositoryForStorage({
      fullName: params.fullName,
      expectedVisibility: params.expectedVisibility,
      webSourceRepository: params.webSourceRepository,
    });

    params.onProgress?.({
      step: 'initializing_readme',
      detail: `Đảm bảo nhánh mặc định của ${params.fullName} đã khởi tạo...`,
    });
    await this.ensureRepositoryInitialized(
      params.fullName,
      params.expectedVisibility
    );

    params.onProgress?.({
      step: 'initializing_metadata',
      detail: `Kiểm tra cấu trúc Metadata trên ${params.fullName}...`,
    });
    await this.ensureMetadataStructureInitialized(
      params.fullName,
      params.expectedVisibility
    );

    params.onProgress?.({
      step: 'creating_first_release',
      detail: `Đảm bảo Release lưu trữ sẵn sàng trên ${params.fullName}...`,
    });
    const { releaseSlot } = await releaseService.acquireWritableRelease({
      fullName: params.fullName,
      prefix: params.releasePrefix,
      strategy: params.releaseStrategy,
    });
    releaseSlot();

    params.onProgress?.({
      step: 'completed',
      detail: `Sẵn sàng sử dụng ${params.fullName}`,
    });

    return verified;
  },

  async verifyRepositoryForStorage(params: {
    fullName: string;
    expectedVisibility: FileVisibility;
    webSourceRepository?: string;
  }): Promise<GitHubRepository> {
    const normalizedTarget = params.fullName.trim().toLowerCase();
    const normalizedWeb = (params.webSourceRepository || '').trim().toLowerCase();

    if (normalizedWeb && normalizedTarget === normalizedWeb) {
      throw new Error(
        `Chính sách an toàn: "${params.fullName}" là Repository chứa mã nguồn Website. Tuyệt đối không lưu file người dùng tại đây.`
      );
    }

    const repo = await this.getRepository(params.fullName);

    if (repo.archived || repo.disabled) {
      throw new Error(`Repository "${repo.full_name}" đã bị lưu trữ (archived) hoặc vô hiệu hóa trên GitHub.`);
    }

    if (repo.permissions && !repo.permissions.push && !repo.permissions.admin && !repo.permissions.maintain) {
      throw new Error(
        `GitHub Token hiện tại không có quyền Ghi (Contents: Read & Write) trên "${repo.full_name}".`
      );
    }

    const actualVisibility: FileVisibility = repo.private ? 'private' : 'public';
    if (actualVisibility !== params.expectedVisibility) {
      throw new Error(
        `Sai lệch chế độ riêng tư trên "${repo.full_name}": hệ thống yêu cầu ${params.expectedVisibility.toUpperCase()} nhưng Repository trên GitHub đang là ${actualVisibility.toUpperCase()}. Hệ thống không tự động đổi quyền riêng tư của Repository hiện có.`
      );
    }

    return repo;
  },

  async ensureRepositoryInitialized(
    fullName: string,
    visibility: FileVisibility = 'private'
  ): Promise<void> {
    const { owner, repo } = splitRepoFullName(fullName);
    try {
      await githubClient.request(`/repos/${owner}/${repo}/commits?per_page=1`);
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 409 || err.status === 404)) {
        const readmeText =
          visibility === 'private'
            ? `# ${repo} (Private Storage Volume)\n\nManaged automatically by **GitHub Storage Manager**.\n- Visibility: **Private**\n- Storage Engine: GitHub Release Assets\n- Metadata Index: \`.github-storage/metadata.v1.json\`\n`
            : `# ${repo} (Public Storage Volume)\n\nManaged automatically by **GitHub Storage Manager**.\n- Visibility: **Public**\n- Storage Engine: GitHub Release Assets\n- Metadata Index: \`.github-storage/metadata.v1.json\`\n`;

        await githubClient.request<GitHubContentWriteResponse>(
          `/repos/${owner}/${repo}/contents/README.md`,
          {
            method: 'PUT',
            body: {
              message: 'chore(storage): initialize storage repository README',
              content: utf8ToBase64(readmeText),
            },
          }
        );
        return;
      }
      throw err;
    }
  },

  /**
   * Initializes `.github-storage/metadata.v1.json` ONLY if it does not already exist
   * (never overwrites existing metadata!).
   */
  async ensureMetadataStructureInitialized(
    fullName: string,
    visibility: FileVisibility
  ): Promise<void> {
    const { owner, repo } = splitRepoFullName(fullName);
    const encodedPath = METADATA_FILE_PATH.split('/')
      .map(encodeURIComponent)
      .join('/');
    try {
      await githubClient.request<GitHubContentFileResponse>(
        `/repos/${owner}/${repo}/contents/${encodedPath}`
      );
      // Already exists -> never overwrite!
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 404) {
        const emptyDoc = createEmptyMetadataDocument(fullName, visibility);
        await githubClient.request<GitHubContentWriteResponse>(
          `/repos/${owner}/${repo}/contents/${encodedPath}`,
          {
            method: 'PUT',
            body: {
              message: 'chore(storage): initialize .github-storage/metadata.v1.json',
              content: utf8ToBase64(JSON.stringify(emptyDoc, null, 2)),
            },
          }
        );
        return;
      }
      throw err;
    }
  },
};
