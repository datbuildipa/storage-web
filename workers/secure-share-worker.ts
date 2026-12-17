/**
 * Reference Cloudflare Worker Implementation for Section 22: Advanced Private Secure Share
 *
 * Keeps files inside the user's PRIVATE GitHub Repository while issuing revocable,
 * expiring, password-protected, download-counted links enforced 100% server-side.
 *
 * Bindings required in wrangler.toml:
 * - KV Namespace: SHARES_KV
 * - Secret: GITHUB_TOKEN (Fine-grained PAT with Contents: Read on storage-private)
 * - Secret: ADMIN_API_TOKEN (Random secret entered in GitHub Storage Manager Settings)
 * - Variable: ALLOWED_ORIGIN (e.g. "https://<username>.github.io")
 */

export interface WorkerEnv {
  SHARES_KV: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
    list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }>;
  };
  GITHUB_TOKEN: string;
  ADMIN_API_TOKEN: string;
  ALLOWED_ORIGIN: string;
}

interface StoredShareRecord {
  shareCode: string;
  fileId: string;
  fileName: string;
  size: number;
  mimeType: string;
  repository: string;
  assetId: number;
  passwordSaltHex: string | null;
  passwordHashHex: string | null;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  revoked: boolean;
  createdAt: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPasswordPbkdf2(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = new Uint8Array(
    saltHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100_000, hash: 'SHA-256' },
    keyMat,
    256
  );
  return toHex(new Uint8Array(bits));
}

function generateShareCode(): string {
  const rand = new Uint8Array(18);
  crypto.getRandomValues(rand);
  return btoa(String.fromCharCode(...rand))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const corsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json({ ok: true, service: 'github-storage-secure-share', version: '1.0.0' });
    }

    const requireAdmin = () => {
      const auth = request.headers.get('Authorization') || '';
      return env.ADMIN_API_TOKEN && auth === `Bearer ${env.ADMIN_API_TOKEN}`;
    };

    // Admin: Create Private Secure Share
    if (url.pathname === '/api/shares' && request.method === 'POST') {
      if (!requireAdmin()) return json({ message: 'Unauthorized' }, 401);

      const body = (await request.json()) as {
        fileId: string;
        fileName: string;
        size: number;
        mimeType: string;
        repository: string;
        assetId: number;
        password?: string | null;
        expiresInHours?: number | null;
        maxDownloads?: number | null;
      };

      const shareCode = generateShareCode();
      let passwordSaltHex: string | null = null;
      let passwordHashHex: string | null = null;

      if (body.password && body.password.length > 0) {
        const salt = new Uint8Array(16);
        crypto.getRandomValues(salt);
        passwordSaltHex = toHex(salt);
        passwordHashHex = await hashPasswordPbkdf2(body.password, passwordSaltHex);
      }

      const expiresAt =
        body.expiresInHours && body.expiresInHours > 0
          ? new Date(Date.now() + body.expiresInHours * 3600_000).toISOString()
          : null;

      const record: StoredShareRecord = {
        shareCode,
        fileId: body.fileId,
        fileName: body.fileName,
        size: body.size,
        mimeType: body.mimeType || 'application/octet-stream',
        repository: body.repository,
        assetId: body.assetId,
        passwordSaltHex,
        passwordHashHex,
        expiresAt,
        maxDownloads: body.maxDownloads && body.maxDownloads > 0 ? body.maxDownloads : null,
        downloadCount: 0,
        revoked: false,
        createdAt: new Date().toISOString(),
      };

      await env.SHARES_KV.put(`share:${shareCode}`, JSON.stringify(record));

      return json({
        shareCode,
        shareUrl: `${url.origin}/s/${shareCode}`,
        fileId: record.fileId,
        fileName: record.fileName,
        size: record.size,
        repository: record.repository,
        assetId: record.assetId,
        hasPassword: Boolean(passwordHashHex),
        expiresAt: record.expiresAt,
        maxDownloads: record.maxDownloads,
        downloadCount: 0,
        revoked: false,
        createdAt: record.createdAt,
      });
    }

    // Admin: List Secure Shares
    if (url.pathname === '/api/shares' && request.method === 'GET') {
      if (!requireAdmin()) return json({ message: 'Unauthorized' }, 401);
      const filterFileId = url.searchParams.get('fileId');
      const list = await env.SHARES_KV.list({ prefix: 'share:' });
      const shares = [];
      for (const k of list.keys) {
        const raw = await env.SHARES_KV.get(k.name);
        if (!raw) continue;
        const rec = JSON.parse(raw) as StoredShareRecord;
        if (filterFileId && rec.fileId !== filterFileId) continue;
        shares.push({
          shareCode: rec.shareCode,
          shareUrl: `${url.origin}/s/${rec.shareCode}`,
          fileId: rec.fileId,
          fileName: rec.fileName,
          size: rec.size,
          repository: rec.repository,
          assetId: rec.assetId,
          hasPassword: Boolean(rec.passwordHashHex),
          expiresAt: rec.expiresAt,
          maxDownloads: rec.maxDownloads,
          downloadCount: rec.downloadCount,
          revoked: rec.revoked,
          createdAt: rec.createdAt,
        });
      }
      return json({ shares });
    }

    // Admin: Revoke Share
    const revokeMatch = url.pathname.match(/^\/api\/shares\/([A-Za-z0-9_-]+)\/revoke$/);
    if (revokeMatch && request.method === 'POST') {
      if (!requireAdmin()) return json({ message: 'Unauthorized' }, 401);
      const raw = await env.SHARES_KV.get(`share:${revokeMatch[1]}`);
      if (!raw) return json({ message: 'Not found' }, 404);
      const rec = JSON.parse(raw) as StoredShareRecord;
      rec.revoked = true;
      await env.SHARES_KV.put(`share:${rec.shareCode}`, JSON.stringify(rec));
      return json({ ok: true });
    }

    // Public Recipient: Stream Single Authorized Private File
    const publicDownloadMatch = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)$/);
    if (publicDownloadMatch) {
      const raw = await env.SHARES_KV.get(`share:${publicDownloadMatch[1]}`);
      if (!raw) return json({ message: 'Share link does not exist.' }, 404);
      const rec = JSON.parse(raw) as StoredShareRecord;

      if (rec.revoked) return json({ message: 'This share link has been revoked.' }, 410);
      if (rec.expiresAt && Date.now() > new Date(rec.expiresAt).getTime()) {
        return json({ message: 'This share link has expired.' }, 410);
      }
      if (rec.maxDownloads !== null && rec.downloadCount >= rec.maxDownloads) {
        return json({ message: 'Download limit reached for this share link.' }, 410);
      }

      if (rec.passwordHashHex && rec.passwordSaltHex) {
        const suppliedPass =
          request.method === 'POST'
            ? ((await request.json().catch(() => ({}))) as { password?: string }).password || ''
            : url.searchParams.get('p') || '';
        if (!suppliedPass) {
          return json({ requiresPassword: true, fileName: rec.fileName, size: rec.size }, 401);
        }
        const computed = await hashPasswordPbkdf2(suppliedPass, rec.passwordSaltHex);
        if (computed !== rec.passwordHashHex) {
          return json({ message: 'Invalid share password.' }, 403);
        }
      }

      // Increment counter before streaming ONLY the authorized assetId from GitHub
      rec.downloadCount += 1;
      await env.SHARES_KV.put(`share:${rec.shareCode}`, JSON.stringify(rec));

      const ghRes = await fetch(
        `https://api.github.com/repos/${rec.repository}/releases/assets/${rec.assetId}`,
        {
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            Accept: 'application/octet-stream',
            'User-Agent': 'GitHub-Storage-Secure-Share-Worker',
          },
          redirect: 'follow',
        }
      );

      if (!ghRes.ok) {
        return json({ message: 'Underlying asset unavailable on GitHub.' }, 502);
      }

      return new Response(ghRes.body, {
        status: 200,
        headers: {
          'Content-Type': rec.mimeType,
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rec.fileName)}`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return json({ message: 'Not Found' }, 404);
  },
};
