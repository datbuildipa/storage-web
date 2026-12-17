import { githubClient } from '@/api/github-client';
import type {
  ShortLinkProviderId,
  ShortLinkSettings,
  StorageFileItem,
} from '@/types/storage';

export type ProviderCorsSupportLevel =
  | 'no_external_call'
  | 'native_browser_cors'
  | 'relay_required_on_static_pages'
  | 'depends_on_custom_server';

export interface ShortLinkProviderDescriptor {
  id: ShortLinkProviderId;
  name: string;
  requiresApiKey: boolean;
  supportsCustomDomain: boolean;
  corsSupport: ProviderCorsSupportLevel;
  corsNoteVi: string;
  corsNoteEn: string;
}

export const SHORT_LINK_PROVIDERS: Record<
  ShortLinkProviderId,
  ShortLinkProviderDescriptor
> = {
  direct: {
    id: 'direct',
    name: 'Direct Link (Không qua bên thứ ba)',
    requiresApiKey: false,
    supportsCustomDomain: false,
    corsSupport: 'no_external_call',
    corsNoteVi:
      'Sử dụng trực tiếp link Trang tải hoặc GitHub Release. Không gửi URL cho bất kỳ bên thứ ba nào.',
    corsNoteEn:
      'Uses direct Download Page or GitHub Release URL without calling any third-party service.',
  },
  shortio: {
    id: 'shortio',
    name: 'Short.io',
    requiresApiKey: true,
    supportsCustomDomain: true,
    corsSupport: 'native_browser_cors',
    corsNoteVi:
      'Hỗ trợ CORS trực tiếp trên trình duyệt tĩnh (GitHub Pages) thông qua endpoint Public API Key (api.short.io/links/public). Yêu cầu điền Domain Short.io của bạn.',
    corsNoteEn:
      'Supports direct browser CORS on static GitHub Pages via api.short.io/links/public with a Short.io Public Key and domain.',
  },
  tinyurl: {
    id: 'tinyurl',
    name: 'TinyURL',
    requiresApiKey: true,
    supportsCustomDomain: true,
    corsSupport: 'relay_required_on_static_pages',
    corsNoteVi:
      'Endpoint api.tinyurl.com/create chặn CORS trực tiếp trên trình duyệt tĩnh (*.github.io); hoạt động đầy đủ trên localhost (npm run dev/preview) hoặc qua Worker cá nhân.',
    corsNoteEn:
      'api.tinyurl.com/create blocks wildcard browser CORS on static *.github.io; works via localhost Vite relay or a personal Worker.',
  },
  bitly: {
    id: 'bitly',
    name: 'Bitly',
    requiresApiKey: true,
    supportsCustomDomain: true,
    corsSupport: 'relay_required_on_static_pages',
    corsNoteVi:
      'Endpoint api-ssl.bitly.com/v4/shorten hạn chế CORS trình duyệt tĩnh để bảo vệ Bearer Token; hoạt động đầy đủ trên localhost hoặc qua Worker cá nhân.',
    corsNoteEn:
      'api-ssl.bitly.com/v4/shorten restricts static browser CORS; works via localhost Vite relay or a personal Worker.',
  },
  dub: {
    id: 'dub',
    name: 'Dub.co',
    requiresApiKey: true,
    supportsCustomDomain: true,
    corsSupport: 'relay_required_on_static_pages',
    corsNoteVi:
      'Endpoint api.dub.co/links yêu cầu Bearer Token phía server/relay; hoạt động trên localhost hoặc qua Worker cá nhân.',
    corsNoteEn:
      'api.dub.co/links blocks arbitrary browser CORS; works via localhost Vite relay or a personal Worker.',
  },
  custom: {
    id: 'custom',
    name: 'Custom Shortener Endpoint',
    requiresApiKey: false,
    supportsCustomDomain: true,
    corsSupport: 'depends_on_custom_server',
    corsNoteVi:
      'Gửi POST JSON {"url": "..."} tới dịch vụ rút gọn tự triển khai của bạn (yêu cầu server của bạn bật CORS Access-Control-Allow-Origin).',
    corsNoteEn:
      'Sends POST JSON {"url": "..."} to your self-hosted shortener endpoint (requires Access-Control-Allow-Origin on your server).',
  },
};

const SENSITIVE_URL_PATTERNS = [
  /ghp_[a-zA-Z0-9]{10,}/i,
  /github_pat_[a-zA-Z0-9_]{10,}/i,
  /gho_[a-zA-Z0-9]{10,}/i,
  /ghs_[a-zA-Z0-9]{10,}/i,
  /access_token=/i,
  /authorization=/i,
  /bearer\s+/i,
];

/**
 * Security Guardrail (Section 20):
 * Guarantees we ONLY send clean Public file URLs to third-party link shorteners.
 * Strictly blocks Private files, embedded credentials, and any token/secret substrings.
 */
export function assertSafePublicUrlForShortener(
  urlToShorten: string,
  file: Pick<StorageFileItem, 'visibility' | 'originalName'>
): URL {
  if (file.visibility !== 'public') {
    throw new Error(
      `Chặn bảo mật: File "${file.originalName}" đang ở chế độ Private. Tuyệt đối không gửi thông tin hoặc đường dẫn file Private tới dịch vụ rút gọn link bên thứ ba.`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(urlToShorten);
  } catch {
    throw new Error('Đường dẫn chia sẻ không hợp lệ.');
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      'Chặn bảo mật: Đường dẫn chứa thông tin xác thực người dùng, từ chối gửi ra bên ngoài.'
    );
  }

  for (const pattern of SENSITIVE_URL_PATTERNS) {
    if (pattern.test(urlToShorten)) {
      throw new Error(
        'Chặn bảo mật: Phát hiện dấu hiệu Token xác thực trong URL, từ chối gửi tới dịch vụ bên thứ ba.'
      );
    }
  }

  return parsed;
}

/**
 * Builds the standalone External Public Download Page URL (Section 21)
 * without exposing any admin state, repository lists, or tokens.
 */
export function buildExternalDownloadPageUrl(file: StorageFileItem): string {
  if (file.visibility !== 'public') {
    throw new Error('External public download page URL is only valid for Public files.');
  }
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://github.io';
  const rawBase = import.meta.env.BASE_URL || '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const params = new URLSearchParams({
    r: file.repository,
    a: String(file.assetId),
  });
  return `${origin}${normalizedBase}share?${params.toString()}`;
}

async function dispatchShortenerPost(params: {
  endpoint: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  allowLocalRelay: boolean;
}): Promise<Record<string, unknown>> {
  const caps = await githubClient.ensureProbed();

  // Attempt direct browser CORS call first when native CORS is supported or local relay is unavailable
  if (!params.allowLocalRelay || !caps.localViteRelayAvailable) {
    let res: Response;
    try {
      res = await fetch(params.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...params.headers,
        },
        body: JSON.stringify(params.body),
      });
    } catch {
      throw new Error(
        `Trình duyệt đã chặn CORS khi gọi trực tiếp tới "${new URL(params.endpoint).hostname}" từ tên miền tĩnh. Hãy dùng Short.io (hỗ trợ CORS trực tiếp), chạy ở localhost, hoặc dùng link trực tiếp.`
      );
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        (data.message as string) ||
        (data.error as string) ||
        `Shortener API error (${res.status})`;
      throw new Error(msg);
    }
    return data;
  }

  // Localhost allowlisted Vite relay path (never uses any third-party CORS proxy!)
  const relayRes = await fetch('/__local_shortlink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      targetEndpoint: params.endpoint,
      headers: params.headers,
      body: params.body,
    }),
  });
  const data = (await relayRes.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!relayRes.ok) {
    const msg =
      (data.message as string) ||
      (data.error as string) ||
      `Shortener API error (${relayRes.status})`;
    throw new Error(msg);
  }
  return data;
}

export const shortLinkService = {
  getProviders(): ShortLinkProviderDescriptor[] {
    return Object.values(SHORT_LINK_PROVIDERS);
  },

  /**
   * Tests CORS reachability of a provider from the current browser environment
   * without sending any sensitive data.
   */
  async probeProviderCors(
    provider: ShortLinkProviderId,
    customEndpointUrl?: string
  ): Promise<{ supportedDirectly: boolean; viaLocalRelay: boolean; detail: string }> {
    const caps = await githubClient.ensureProbed();
    const desc = SHORT_LINK_PROVIDERS[provider];

    if (provider === 'direct') {
      return {
        supportedDirectly: true,
        viaLocalRelay: false,
        detail: 'Link trực tiếp — Không cần CORS bên thứ ba.',
      };
    }

    const testUrl =
      provider === 'shortio'
        ? 'https://api.short.io/links/public'
        : provider === 'tinyurl'
          ? 'https://api.tinyurl.com/create'
          : provider === 'bitly'
            ? 'https://api-ssl.bitly.com/v4/shorten'
            : provider === 'dub'
              ? 'https://api.dub.co/links'
              : customEndpointUrl?.trim() || '';

    if (!testUrl) {
      return {
        supportedDirectly: false,
        viaLocalRelay: false,
        detail: 'Vui lòng nhập URL Endpoint tùy chỉnh trước khi kiểm tra.',
      };
    }

    try {
      // Lightweight unauthenticated OPTIONS/POST preflight check with empty body
      const res = await fetch(testUrl, {
        method: 'OPTIONS',
      });
      if (res.ok || res.status === 204 || res.status === 401 || res.status === 400) {
        return {
          supportedDirectly: true,
          viaLocalRelay: caps.localViteRelayAvailable,
          detail: `Trình duyệt kết nối CORS trực tiếp thành công tới ${new URL(testUrl).hostname}!`,
        };
      }
    } catch {
      // Browser blocked CORS preflight
    }

    if (caps.localViteRelayAvailable && provider !== 'custom') {
      return {
        supportedDirectly: false,
        viaLocalRelay: true,
        detail: `${desc.name} chặn CORS trực tiếp từ trình duyệt, nhưng Cầu nối Localhost đang bật nên rút gọn hoạt động bình thường trên máy này.`,
      };
    }

    return {
      supportedDirectly: false,
      viaLocalRelay: false,
      detail: `${desc.name} chặn CORS preflight trực tiếp trên GitHub Pages tĩnh. Khuyên dùng Short.io (Public Key) hoặc Link trực tiếp.`,
    };
  },

  async createShortLink(params: {
    targetUrl: string;
    file: Pick<StorageFileItem, 'visibility' | 'originalName'>;
    config: ShortLinkSettings;
    apiKey?: string;
  }): Promise<string> {
    const parsed = assertSafePublicUrlForShortener(
      params.targetUrl,
      params.file
    );

    if (params.config.provider === 'direct') {
      return params.targetUrl;
    }

    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    ) {
      throw new Error(
        'Các dịch vụ rút gọn link công cộng không chấp nhận rút gọn URL "localhost". Hãy chọn chế độ "Link tải GitHub trực tiếp" hoặc mở trên tên miền GitHub Pages thực tế.'
      );
    }

    const provider = params.config.provider;
    const key = (params.apiKey || '').trim();
    const domain = params.config.domain.trim();

    if (SHORT_LINK_PROVIDERS[provider].requiresApiKey && !key) {
      throw new Error(
        `Chưa cấu hình API Key cho ${SHORT_LINK_PROVIDERS[provider].name} trong mục Cài đặt.`
      );
    }

    switch (provider) {
      case 'shortio': {
        if (!domain) {
          throw new Error(
            'Short.io yêu cầu nhập Tên miền rút gọn (Domain, ví dụ: go.yourdomain.com) trong Cài đặt.'
          );
        }
        const endpoint = params.config.shortIoUsePublicEndpoint
          ? 'https://api.short.io/links/public'
          : 'https://api.short.io/links';
        const data = await dispatchShortenerPost({
          endpoint,
          headers: { Authorization: key },
          body: {
            domain,
            originalURL: params.targetUrl,
          },
          allowLocalRelay: !params.config.shortIoUsePublicEndpoint,
        });
        const shortUrl =
          (data.secureShortURL as string) || (data.shortURL as string);
        if (!shortUrl) throw new Error('Short.io did not return shortURL');
        return shortUrl;
      }

      case 'tinyurl': {
        const data = await dispatchShortenerPost({
          endpoint: 'https://api.tinyurl.com/create',
          headers: { Authorization: `Bearer ${key}` },
          body: {
            url: params.targetUrl,
            domain: domain || 'tinyurl.com',
          },
          allowLocalRelay: true,
        });
        const nested = data.data as Record<string, unknown> | undefined;
        const shortUrl = nested?.tiny_url as string | undefined;
        if (!shortUrl) throw new Error('TinyURL did not return tiny_url');
        return shortUrl;
      }

      case 'bitly': {
        const data = await dispatchShortenerPost({
          endpoint: 'https://api-ssl.bitly.com/v4/shorten',
          headers: { Authorization: `Bearer ${key}` },
          body: {
            long_url: params.targetUrl,
            domain: domain || 'bit.ly',
          },
          allowLocalRelay: true,
        });
        const shortUrl = data.link as string | undefined;
        if (!shortUrl) throw new Error('Bitly did not return link');
        return shortUrl;
      }

      case 'dub': {
        const body: Record<string, unknown> = { url: params.targetUrl };
        if (domain) body.domain = domain;
        const data = await dispatchShortenerPost({
          endpoint: 'https://api.dub.co/links',
          headers: { Authorization: `Bearer ${key}` },
          body,
          allowLocalRelay: true,
        });
        const shortUrl = data.shortLink as string | undefined;
        if (!shortUrl) throw new Error('Dub.co did not return shortLink');
        return shortUrl;
      }

      case 'custom': {
        const endpoint = params.config.customEndpointUrl.trim();
        if (!endpoint) {
          throw new Error('Chưa cấu hình URL Endpoint rút gọn tùy chỉnh trong Cài đặt.');
        }
        const headers: Record<string, string> = {};
        if (key) headers['Authorization'] = `Bearer ${key}`;
        const data = await dispatchShortenerPost({
          endpoint,
          headers,
          body: {
            url: params.targetUrl,
            ...(domain ? { domain } : {}),
          },
          allowLocalRelay: false,
        });
        const shortUrl =
          (data.shortUrl as string) ||
          (data.short_url as string) ||
          (data.link as string) ||
          (data.url as string);
        if (!shortUrl) {
          throw new Error(
            'Dịch vụ rút gọn tùy chỉnh không trả về trường shortUrl / short_url / link.'
          );
        }
        return shortUrl;
      }

      default:
        return params.targetUrl;
    }
  },
};
