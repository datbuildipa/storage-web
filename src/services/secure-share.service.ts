import type {
  SecureShareLinkRecord,
  SecureSharePolicy,
  StorageFileItem,
} from '@/types/storage';

export interface SecureShareBackendHealth {
  available: boolean;
  service?: string;
  version?: string;
  error?: string;
}

export interface PublicSecureShareMetadata {
  shareCode: string;
  fileName: string;
  size: number;
  mimeType: string;
  requiresPassword: boolean;
  expiresAt: string | null;
  remainingDownloads: number | null;
  revoked: boolean;
}

function normalizeWorkerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Section 22: Extensible Private Secure Share Client Architecture.
 * Strictly requires a real server-side Worker/Backend (`secureShareWorkerUrl`)
 * to enforce password hashing, expiration, download limits, revocation, and
 * server-side GitHub authentication without EVER faking security in frontend JS
 * or exposing the GitHub Token to recipients.
 */
export const secureShareService = {
  async checkBackendHealth(
    workerUrl: string
  ): Promise<SecureShareBackendHealth> {
    const base = normalizeWorkerUrl(workerUrl);
    if (!base) {
      return {
        available: false,
        error: 'Chưa cấu hình URL Cloudflare Worker / Backend chia sẻ bảo mật.',
      };
    }

    try {
      const parsed = new URL(base);
      if (
        parsed.protocol !== 'https:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        return {
          available: false,
          error: 'Secure Share Backend bắt buộc sử dụng giao thức HTTPS.',
        };
      }

      const res = await fetch(`${base}/api/health`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        return {
          available: false,
          error: `Backend phản hồi mã lỗi HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        service?: string;
        version?: string;
      };
      return {
        available: Boolean(data.ok),
        service: data.service,
        version: data.version,
      };
    } catch (err) {
      return {
        available: false,
        error:
          err instanceof Error
            ? err.message
            : 'Không thể kết nối tới Secure Share Backend.',
      };
    }
  },

  async createPrivateSecureShare(params: {
    workerUrl: string;
    adminToken: string;
    file: StorageFileItem;
    policy: SecureSharePolicy;
  }): Promise<SecureShareLinkRecord> {
    const base = normalizeWorkerUrl(params.workerUrl);
    if (!base) {
      throw new Error(
        'Chế độ chia sẻ bảo mật nâng cao yêu cầu kết nối Cloudflare Worker / Backend.'
      );
    }
    if (!params.adminToken.trim()) {
      throw new Error(
        'Thiếu khóa quản trị (Secure Share Admin Token) để xác thực với Worker.'
      );
    }

    const res = await fetch(`${base}/api/shares`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.adminToken.trim()}`,
      },
      body: JSON.stringify({
        fileId: params.file.id,
        fileName: params.file.originalName,
        size: params.file.size,
        mimeType: params.file.mimeType,
        repository: params.file.repository,
        assetId: params.file.assetId,
        password: params.policy.password || null,
        expiresInHours: params.policy.expiresInHours ?? null,
        maxDownloads: params.policy.maxDownloads ?? null,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      throw new Error(
        (data.message as string) ||
          `Không thể tạo liên kết bảo mật (${res.status})`
      );
    }
    return data as unknown as SecureShareLinkRecord;
  },

  async listPrivateSecureShares(params: {
    workerUrl: string;
    adminToken: string;
    fileId?: string;
  }): Promise<SecureShareLinkRecord[]> {
    const base = normalizeWorkerUrl(params.workerUrl);
    if (!base || !params.adminToken.trim()) return [];
    const qs = params.fileId
      ? `?fileId=${encodeURIComponent(params.fileId)}`
      : '';
    const res = await fetch(`${base}/api/shares${qs}`, {
      headers: {
        Authorization: `Bearer ${params.adminToken.trim()}`,
      },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { shares?: SecureShareLinkRecord[] };
    return Array.isArray(data.shares) ? data.shares : [];
  },

  async revokePrivateSecureShare(params: {
    workerUrl: string;
    adminToken: string;
    shareCode: string;
  }): Promise<void> {
    const base = normalizeWorkerUrl(params.workerUrl);
    const res = await fetch(
      `${base}/api/shares/${encodeURIComponent(params.shareCode)}/revoke`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.adminToken.trim()}`,
        },
      }
    );
    if (!res.ok) {
      throw new Error(`Không thể thu hồi liên kết bảo mật (${res.status})`);
    }
  },
};
