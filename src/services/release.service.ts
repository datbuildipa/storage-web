import { githubClient, GitHubApiError } from '@/api/github-client';
import {
  DEFAULT_RELEASE_PREFIX,
  MANAGED_RELEASE_MARKER,
  MAX_RELEASE_ASSETS,
} from '@/config/constants';
import { repositoryService, splitRepoFullName } from '@/services/repository.service';
import type { GitHubRelease, GitHubReleaseAsset } from '@/types/github';
import type { ReleaseRotationStrategy } from '@/types/storage';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeReleasePrefix(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || DEFAULT_RELEASE_PREFIX;
}

/**
 * Determines whether a GitHub Release belongs strictly to GitHub Storage Manager.
 * Software releases (e.g. v1.0.0, v2.3.1-beta) are NEVER touched, modified, or deleted.
 */
export function isManagedStorageRelease(
  release: GitHubRelease,
  prefix = DEFAULT_RELEASE_PREFIX
): boolean {
  if ((release.body || '').includes(MANAGED_RELEASE_MARKER)) {
    return true;
  }
  const safePrefix = escapeRegex(sanitizeReleasePrefix(prefix));
  const monthlyPattern = new RegExp(`^${safePrefix}-\\d{4}-\\d{2}-\\d{3,}$`);
  const continuousPattern = new RegExp(`^${safePrefix}-\\d{4,}$`);
  if (
    (monthlyPattern.test(release.tag_name) || continuousPattern.test(release.tag_name)) &&
    (release.name || '').startsWith('[Storage]')
  ) {
    return true;
  }
  return false;
}

// Per-repository mutex and slot reservation counter so parallel concurrent uploads
// never exceed 1,000 assets per release or race to create duplicate tags.
const releaseMutexMap = new Map<string, Promise<void>>();
const inFlightReservations = new Map<number, number>(); // releaseId -> count of reserved in-flight uploads

async function withRepoReleaseLock<T>(fullName: string, fn: () => Promise<T>): Promise<T> {
  const prev = releaseMutexMap.get(fullName) || Promise.resolve();
  let releaseLock!: () => void;
  const next = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  releaseMutexMap.set(fullName, prev.then(() => next));

  await prev;
  try {
    return await fn();
  } finally {
    releaseLock();
  }
}

export const releaseService = {
  async listAllReleases(fullName: string): Promise<GitHubRelease[]> {
    const { owner, repo } = splitRepoFullName(fullName);
    try {
      return await githubClient.paginate<GitHubRelease>(
        `/repos/${owner}/${repo}/releases`,
        { per_page: 100 }
      );
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 404) {
        return [];
      }
      throw err;
    }
  },

  async listManagedReleases(
    fullName: string,
    prefix = DEFAULT_RELEASE_PREFIX
  ): Promise<{
    managed: GitHubRelease[];
    ignoredSoftwareReleasesCount: number;
  }> {
    const all = await this.listAllReleases(fullName);
    const managed: GitHubRelease[] = [];
    let ignoredSoftwareReleasesCount = 0;

    for (const rel of all) {
      if (!rel.draft && isManagedStorageRelease(rel, prefix)) {
        managed.push(rel);
      } else {
        ignoredSoftwareReleasesCount++;
      }
    }

    return { managed, ignoredSoftwareReleasesCount };
  },

  async getReleaseById(fullName: string, releaseId: number): Promise<GitHubRelease> {
    const { owner, repo } = splitRepoFullName(fullName);
    return githubClient.request<GitHubRelease>(
      `/repos/${owner}/${repo}/releases/${releaseId}`
    );
  },

  /**
   * Automatically finds an active managed storage release with available capacity (< 1,000 assets),
   * or creates the next numbered storage release (e.g. `storage-2026-12-001` -> `storage-2026-12-002`).
   * Reserves 1 slot until `releaseReservedSlot(releaseId)` is called when the upload finishes.
   */
  async acquireWritableRelease(params: {
    fullName: string;
    prefix: string;
    strategy: ReleaseRotationStrategy;
    now?: Date;
  }): Promise<{
    release: GitHubRelease;
    releaseSlot: () => void;
  }> {
    const safePrefix = sanitizeReleasePrefix(params.prefix);
    const now = params.now || new Date();
    const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    return withRepoReleaseLock(params.fullName, async () => {
      const { managed } = await this.listManagedReleases(params.fullName, safePrefix);

      const candidates =
        params.strategy === 'monthly'
          ? managed.filter((r) => r.tag_name.startsWith(`${safePrefix}-${yearMonth}-`))
          : managed.filter((r) => r.tag_name.startsWith(`${safePrefix}-`));

      // Sort descending by tag_name so newest sequence comes first
      candidates.sort((a, b) => b.tag_name.localeCompare(a.tag_name));

      for (const rel of candidates) {
        // Cleanup broken 'starter' assets if any failed half-way in previous sessions
        const validAssetsCount = rel.assets.length;
        const reserved = inFlightReservations.get(rel.id) || 0;
        if (validAssetsCount + reserved < MAX_RELEASE_ASSETS) {
          inFlightReservations.set(rel.id, reserved + 1);
          return {
            release: rel,
            releaseSlot: () => {
              const cur = inFlightReservations.get(rel.id) || 1;
              if (cur <= 1) inFlightReservations.delete(rel.id);
              else inFlightReservations.set(rel.id, cur - 1);
            },
          };
        }
      }

      // Need to create a brand-new managed release
      await repositoryService.ensureRepositoryInitialized(params.fullName);

      const nextTag = this.computeNextReleaseTag(
        managed.map((r) => r.tag_name),
        safePrefix,
        params.strategy,
        yearMonth
      );

      const { owner, repo } = splitRepoFullName(params.fullName);
      const created = await githubClient.request<GitHubRelease>(
        `/repos/${owner}/${repo}/releases`,
        {
          method: 'POST',
          body: {
            tag_name: nextTag,
            name: `[Storage] ${nextTag}`,
            body: `${MANAGED_RELEASE_MARKER}\nAutomated storage volume managed by GitHub Storage Manager.\nCreated at ${now.toISOString()}. Do not delete manually while files are stored in this release.`,
            draft: false,
            prerelease: false,
          },
        }
      );

      inFlightReservations.set(created.id, 1);
      return {
        release: created,
        releaseSlot: () => {
          const cur = inFlightReservations.get(created.id) || 1;
          if (cur <= 1) inFlightReservations.delete(created.id);
          else inFlightReservations.set(created.id, cur - 1);
        },
      };
    });
  },

  computeNextReleaseTag(
    existingTags: string[],
    prefix: string,
    strategy: ReleaseRotationStrategy,
    yearMonth: string
  ): string {
    const existingSet = new Set(existingTags.map((t) => t.toLowerCase()));

    if (strategy === 'monthly') {
      const base = `${prefix}-${yearMonth}-`;
      let maxSeq = 0;
      for (const tag of existingTags) {
        if (tag.startsWith(base)) {
          const numPart = Number(tag.slice(base.length));
          if (Number.isFinite(numPart) && numPart > maxSeq) {
            maxSeq = numPart;
          }
        }
      }
      let nextSeq = maxSeq + 1;
      while (existingSet.has(`${base}${String(nextSeq).padStart(3, '0')}`.toLowerCase())) {
        nextSeq++;
      }
      return `${base}${String(nextSeq).padStart(3, '0')}`;
    }

    // Continuous strategy: prefix-0001
    const base = `${prefix}-`;
    let maxSeq = 0;
    for (const tag of existingTags) {
      if (tag.startsWith(base)) {
        const suffix = tag.slice(base.length);
        if (/^\d+$/.test(suffix)) {
          const numPart = Number(suffix);
          if (numPart > maxSeq) maxSeq = numPart;
        }
      }
    }
    let nextSeq = maxSeq + 1;
    while (existingSet.has(`${base}${String(nextSeq).padStart(4, '0')}`.toLowerCase())) {
      nextSeq++;
    }
    return `${base}${String(nextSeq).padStart(4, '0')}`;
  },

  async getReleaseAsset(fullName: string, assetId: number): Promise<GitHubReleaseAsset> {
    const { owner, repo } = splitRepoFullName(fullName);
    return githubClient.request<GitHubReleaseAsset>(
      `/repos/${owner}/${repo}/releases/assets/${assetId}`
    );
  },

  async deleteReleaseAsset(fullName: string, assetId: number): Promise<void> {
    const { owner, repo } = splitRepoFullName(fullName);
    try {
      await githubClient.request<void>(
        `/repos/${owner}/${repo}/releases/assets/${assetId}`,
        { method: 'DELETE' }
      );
    } catch (err) {
      // If asset was already deleted externally, treat as idempotent success
      if (err instanceof GitHubApiError && err.status === 404) {
        return;
      }
      throw err;
    }
  },
};
