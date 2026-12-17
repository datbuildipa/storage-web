import {
  GITHUB_API_BASE,
  GITHUB_API_VERSION,
  GITHUB_UPLOADS_BASE,
} from '@/config/constants';
import type { GitHubRateLimitResource, GitHubReleaseAsset } from '@/types/github';
import type { TransportCapabilities, TransportMode } from '@/types/storage';

export class GitHubApiError extends Error {
  public readonly status: number;
  public readonly code:
    | 'UNAUTHORIZED'
    | 'RATE_LIMITED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'CONFLICT'
    | 'VALIDATION'
    | 'SERVER_ERROR'
    | 'NETWORK_ERROR'
    | 'CORS_BLOCKED';
  public readonly resetAt?: number;

  constructor(
    message: string,
    status: number,
    code: GitHubApiError['code'],
    resetAt?: number
  ) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.code = code;
    this.resetAt = resetAt;
  }
}

type RateLimitListener = (rate: GitHubRateLimitResource) => void;
type UnauthorizedListener = () => void;

class GitHubClient {
  private tokenGetter: () => string | null = () => null;
  private transportConfigGetter: () => {
    mode: TransportMode;
    customRelayUrl: string;
  } = () => ({ mode: 'auto', customRelayUrl: '' });

  private capabilities: TransportCapabilities = {
    localViteRelayAvailable: false,
    customRelayConfigured: false,
    directApiReachable: true,
    directUploadCorsBlocked: false,
    checkedAt: null,
  };

  private rateListeners = new Set<RateLimitListener>();
  private unauthorizedListeners = new Set<UnauthorizedListener>();
  private probePromise: Promise<TransportCapabilities> | null = null;

  configureTokenGetter(getter: () => string | null): void {
    this.tokenGetter = getter;
  }

  configureTransportGetter(
    getter: () => { mode: TransportMode; customRelayUrl: string }
  ): void {
    this.transportConfigGetter = getter;
  }

  onRateLimit(listener: RateLimitListener): () => void {
    this.rateListeners.add(listener);
    return () => this.rateListeners.delete(listener);
  }

  onUnauthorized(listener: UnauthorizedListener): () => void {
    this.unauthorizedListeners.add(listener);
    return () => this.unauthorizedListeners.delete(listener);
  }

  getCapabilities(): TransportCapabilities {
    return { ...this.capabilities };
  }

  async ensureProbed(force = false): Promise<TransportCapabilities> {
    if (!force && this.capabilities.checkedAt && !this.probePromise) {
      const cfg = this.transportConfigGetter();
      this.capabilities.customRelayConfigured = this.isValidCustomRelay(cfg.customRelayUrl);
      return this.getCapabilities();
    }
    if (this.probePromise && !force) {
      return this.probePromise;
    }

    this.probePromise = (async () => {
      let localVite = false;
      try {
        const res = await fetch('/__local_gh_probe', {
          method: 'GET',
          cache: 'no-store',
        });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const json = (await res.json()) as { available?: boolean };
            localVite = Boolean(json.available);
          }
        }
      } catch {
        localVite = false;
      }

      let apiReachable = false;
      try {
        const res = await fetch(`${GITHUB_API_BASE}/rate_limit`, {
          method: 'GET',
          headers: this.buildJsonHeaders(this.tokenGetter()),
        });
        this.extractRateLimitFromHeaders(res.headers);
        apiReachable = res.status < 500;
      } catch {
        apiReachable = false;
      }

      const cfg = this.transportConfigGetter();
      const customOk = this.isValidCustomRelay(cfg.customRelayUrl);

      this.capabilities = {
        localViteRelayAvailable: localVite,
        customRelayConfigured: customOk,
        directApiReachable: apiReachable,
        directUploadCorsBlocked: !localVite && !customOk,
        checkedAt: new Date().toISOString(),
      };
      this.probePromise = null;
      return this.getCapabilities();
    })();

    return this.probePromise;
  }

  private isValidCustomRelay(url: string): boolean {
    if (!url || !url.trim()) return false;
    try {
      const parsed = new URL(url.trim());
      return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    } catch {
      return false;
    }
  }

  private buildJsonHeaders(
    overrideToken?: string | null,
    extra?: Record<string, string>
  ): Record<string, string> {
    const token = overrideToken !== undefined ? overrideToken : this.tokenGetter();
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      ...extra,
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  private extractRateLimitFromHeaders(headers: Headers): void {
    const limit = headers.get('x-ratelimit-limit');
    const remaining = headers.get('x-ratelimit-remaining');
    const used = headers.get('x-ratelimit-used');
    const reset = headers.get('x-ratelimit-reset');

    if (limit !== null && remaining !== null && reset !== null) {
      const info: GitHubRateLimitResource = {
        limit: Number(limit),
        remaining: Number(remaining),
        used: used !== null ? Number(used) : Math.max(0, Number(limit) - Number(remaining)),
        reset: Number(reset),
      };
      this.rateListeners.forEach((cb) => cb(info));
    }
  }

  async request<T>(
    pathOrUrl: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      tokenOverride?: string;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      maxRetries?: number;
    } = {}
  ): Promise<T> {
    const url = pathOrUrl.startsWith('http')
      ? pathOrUrl
      : `${GITHUB_API_BASE}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;

    const method = options.method || 'GET';
    const maxRetries = options.maxRetries ?? (method === 'GET' ? 2 : 1);
    let attempt = 0;

    while (true) {
      try {
        const reqHeaders = this.buildJsonHeaders(options.tokenOverride, options.headers);
        if (options.body !== undefined) {
          reqHeaders['Content-Type'] = 'application/json';
        }

        const response = await fetch(url, {
          method,
          headers: reqHeaders,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: options.signal,
          cache: 'no-store',
        });

        this.extractRateLimitFromHeaders(response.headers);

        if (response.ok) {
          if (response.status === 204) {
            return undefined as T;
          }
          const text = await response.text();
          return (text ? JSON.parse(text) : undefined) as T;
        }

        let errMessage = `GitHub API error (${response.status})`;
        try {
          const errJson = (await response.json()) as { message?: string };
          if (errJson?.message) {
            errMessage = errJson.message;
          }
        } catch {
          // ignore JSON parse failure on error body
        }

        // Stop immediately on 5xx server failure if retries exhausted, or retry transient 502/503/504 gently
        if ([502, 503, 504].includes(response.status) && attempt < maxRetries) {
          attempt++;
          await this.sleep(400 * Math.pow(2, attempt));
          continue;
        }

        if (response.status === 401) {
          if (!options.tokenOverride) {
            this.unauthorizedListeners.forEach((cb) => cb());
          }
          throw new GitHubApiError(errMessage, 401, 'UNAUTHORIZED');
        }

        if (response.status === 403 || response.status === 429) {
          const remaining = response.headers.get('x-ratelimit-remaining');
          const reset = response.headers.get('x-ratelimit-reset');
          if (remaining === '0' || response.status === 429) {
            throw new GitHubApiError(
              `GitHub API Rate Limit reached: ${errMessage}`,
              response.status,
              'RATE_LIMITED',
              reset ? Number(reset) : undefined
            );
          }
          throw new GitHubApiError(errMessage, 403, 'FORBIDDEN');
        }

        if (response.status === 404) {
          throw new GitHubApiError(errMessage, 404, 'NOT_FOUND');
        }

        if (response.status === 409) {
          throw new GitHubApiError(errMessage, 409, 'CONFLICT');
        }

        if (response.status === 422) {
          throw new GitHubApiError(errMessage, 422, 'VALIDATION');
        }

        throw new GitHubApiError(errMessage, response.status, 'SERVER_ERROR');
      } catch (err) {
        if (err instanceof GitHubApiError) {
          throw err;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        if (attempt < maxRetries) {
          attempt++;
          await this.sleep(500 * Math.pow(2, attempt));
          continue;
        }
        throw new GitHubApiError(
          err instanceof Error ? err.message : 'Network connection failed',
          0,
          'NETWORK_ERROR'
        );
      }
    }
  }

  /**
   * Automatically paginates through all pages of a GitHub REST collection endpoint.
   */
  async paginate<T>(
    path: string,
    query: Record<string, string | number> = {},
    options: { tokenOverride?: string; maxPages?: number } = {}
  ): Promise<T[]> {
    const maxPages = options.maxPages ?? 30;
    const perPage = Number(query.per_page || 100);
    const results: T[] = [];

    for (let page = 1; page <= maxPages; page++) {
      const searchParams = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        searchParams.set(k, String(v));
      }
      searchParams.set('per_page', String(perPage));
      searchParams.set('page', String(page));

      const separator = path.includes('?') ? '&' : '?';
      const batch = await this.request<T[]>(`${path}${separator}${searchParams.toString()}`, {
        tokenOverride: options.tokenOverride,
      });

      if (!Array.isArray(batch) || batch.length === 0) {
        break;
      }
      results.push(...batch);
      if (batch.length < perPage) {
        break;
      }
    }

    return results;
  }

  private resolveUploadEndpointUrl(
    owner: string,
    repo: string,
    releaseId: number,
    assetName: string
  ): string {
    const encodedName = encodeURIComponent(assetName);
    const suffix = `/repos/${owner}/${repo}/releases/${releaseId}/assets?name=${encodedName}`;
    const cfg = this.transportConfigGetter();

    if (cfg.mode === 'custom_relay' && this.isValidCustomRelay(cfg.customRelayUrl)) {
      const base = cfg.customRelayUrl.trim().replace(/\/+$/, '');
      return `${base}/uploads${suffix}`;
    }

    if (cfg.mode === 'auto') {
      if (this.capabilities.localViteRelayAvailable) {
        return `/__local_gh_uploads${suffix}`;
      }
      if (this.isValidCustomRelay(cfg.customRelayUrl)) {
        const base = cfg.customRelayUrl.trim().replace(/\/+$/, '');
        return `${base}/uploads${suffix}`;
      }
    }

    return `${GITHUB_UPLOADS_BASE}${suffix}`;
  }

  private resolveAssetStreamUrl(owner: string, repo: string, assetId: number): string {
    const suffix = `/repos/${owner}/${repo}/releases/assets/${assetId}`;
    const cfg = this.transportConfigGetter();

    if (cfg.mode === 'custom_relay' && this.isValidCustomRelay(cfg.customRelayUrl)) {
      const base = cfg.customRelayUrl.trim().replace(/\/+$/, '');
      return `${base}/asset${suffix}`;
    }

    if (cfg.mode === 'auto') {
      if (this.capabilities.localViteRelayAvailable) {
        return `/__local_gh_asset${suffix}`;
      }
      if (this.isValidCustomRelay(cfg.customRelayUrl)) {
        const base = cfg.customRelayUrl.trim().replace(/\/+$/, '');
        return `${base}/asset${suffix}`;
      }
    }

    return `${GITHUB_API_BASE}${suffix}`;
  }

  /**
   * Streams raw binary File/Blob directly to GitHub Release Assets via XMLHttpRequest
   * without reading the whole file into memory or converting to Base64.
   */
  async uploadReleaseAssetBinary(params: {
    owner: string;
    repo: string;
    releaseId: number;
    assetName: string;
    blob: Blob;
    contentType: string;
    signal?: AbortSignal;
    onProgress?: (loaded: number, total: number) => void;
  }): Promise<GitHubReleaseAsset> {
    await this.ensureProbed();
    const token = this.tokenGetter();
    if (!token) {
      throw new GitHubApiError('Missing GitHub authentication token', 401, 'UNAUTHORIZED');
    }

    const uploadUrl = this.resolveUploadEndpointUrl(
      params.owner,
      params.repo,
      params.releaseId,
      params.assetName
    );

    return new Promise<GitHubReleaseAsset>((resolve, reject) => {
      if (params.signal?.aborted) {
        reject(new DOMException('Upload cancelled', 'AbortError'));
        return;
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', uploadUrl, true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/vnd.github+json');
      xhr.setRequestHeader('X-GitHub-Api-Version', GITHUB_API_VERSION);
      xhr.setRequestHeader(
        'Content-Type',
        params.contentType || 'application/octet-stream'
      );

      const abortHandler = () => {
        xhr.abort();
      };
      params.signal?.addEventListener('abort', abortHandler, { once: true });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          params.onProgress?.(event.loaded, event.total);
        } else {
          params.onProgress?.(event.loaded, params.blob.size);
        }
      };

      xhr.onload = () => {
        params.signal?.removeEventListener('abort', abortHandler);

        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as GitHubReleaseAsset;
            resolve(parsed);
          } catch {
            reject(
              new GitHubApiError(
                'Failed to parse GitHub Release Asset response',
                xhr.status,
                'SERVER_ERROR'
              )
            );
          }
          return;
        }

        let errMsg = `Asset upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: string };
          if (parsed?.message) errMsg = parsed.message;
        } catch {
          // ignore
        }

        if (xhr.status === 401) {
          this.unauthorizedListeners.forEach((cb) => cb());
          reject(new GitHubApiError(errMsg, 401, 'UNAUTHORIZED'));
          return;
        }
        if (xhr.status === 422) {
          reject(new GitHubApiError(errMsg, 422, 'VALIDATION'));
          return;
        }
        if (xhr.status === 404) {
          reject(new GitHubApiError(errMsg, 404, 'NOT_FOUND'));
          return;
        }
        reject(new GitHubApiError(errMsg, xhr.status, 'SERVER_ERROR'));
      };

      xhr.onerror = () => {
        params.signal?.removeEventListener('abort', abortHandler);
        const isDirectGithubUploads = uploadUrl.startsWith(GITHUB_UPLOADS_BASE);
        if (isDirectGithubUploads && navigator.onLine !== false) {
          this.capabilities.directUploadCorsBlocked = true;
          reject(
            new GitHubApiError(
              'Direct browser upload to uploads.github.com was blocked by GitHub CORS policy on static origin. Run locally via npm run dev / preview or configure your own self-hosted relay in Settings.',
              0,
              'CORS_BLOCKED'
            )
          );
          return;
        }
        reject(
          new GitHubApiError(
            'Network error occurred during binary upload',
            0,
            'NETWORK_ERROR'
          )
        );
      };

      xhr.onabort = () => {
        params.signal?.removeEventListener('abort', abortHandler);
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };

      xhr.send(params.blob);
    });
  }

  /**
   * Streams binary content of a GitHub Release Asset (used for authenticated preview
   * and Private <-> Public transfers with SHA-256 verification).
   */
  async fetchReleaseAssetBlob(params: {
    owner: string;
    repo: string;
    assetId: number;
    mimeType?: string;
    signal?: AbortSignal;
    onProgress?: (loaded: number, total: number) => void;
  }): Promise<Blob> {
    await this.ensureProbed();
    const token = this.tokenGetter();
    const streamUrl = this.resolveAssetStreamUrl(
      params.owner,
      params.repo,
      params.assetId
    );

    const headers: Record<string, string> = {
      Accept: 'application/octet-stream',
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await fetch(streamUrl, {
        method: 'GET',
        headers,
        signal: params.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (streamUrl.startsWith(GITHUB_API_BASE) && navigator.onLine !== false) {
        throw new GitHubApiError(
          'Browser fetch redirect to objects.githubusercontent.com was blocked by GitHub CORS policy on pure static hosting. Run on localhost (npm run dev / preview) or configure your own self-hosted Worker relay in Settings.',
          0,
          'CORS_BLOCKED'
        );
      }
      throw new GitHubApiError(
        err instanceof Error ? err.message : 'Failed to fetch asset binary stream',
        0,
        'NETWORK_ERROR'
      );
    }

    if (!response.ok) {
      if (response.status === 401) {
        this.unauthorizedListeners.forEach((cb) => cb());
        throw new GitHubApiError('Unauthorized asset download', 401, 'UNAUTHORIZED');
      }
      if (response.status === 404) {
        throw new GitHubApiError('Release asset not found on GitHub', 404, 'NOT_FOUND');
      }
      throw new GitHubApiError(
        `Failed to download release asset (${response.status})`,
        response.status,
        'SERVER_ERROR'
      );
    }

    const total = Number(response.headers.get('content-length') || 0);
    if (!response.body || !params.onProgress) {
      const buf = await response.arrayBuffer();
      params.onProgress?.(buf.byteLength, total || buf.byteLength);
      return new Blob([buf], {
        type: params.mimeType || response.headers.get('content-type') || 'application/octet-stream',
      });
    }

    const reader = response.body.getReader();
    const parts: BlobPart[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        // Copy into clean ArrayBuffer slice to satisfy strict BlobPart typing
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        parts.push(copy.buffer);
        loaded += value.byteLength;
        params.onProgress(loaded, total || loaded);
      }
    }

    return new Blob(parts, {
      type: params.mimeType || response.headers.get('content-type') || 'application/octet-stream',
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const githubClient = new GitHubClient();
