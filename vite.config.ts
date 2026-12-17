import path from 'node:path';
import https from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function attachLocalGithubStreamMiddleware(
  registerMiddleware: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void
) {
  registerMiddleware((req, res, next) => {
    const url = req.url || '';

    if (url === '/__local_gh_probe' || url.startsWith('/__local_gh_probe?')) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ available: true, mode: 'local-vite-stream' }));
      return;
    }

    if (url === '/__local_shortlink' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            targetEndpoint: string;
            headers?: Record<string, string>;
            body: unknown;
          };
          const parsedTarget = new URL(payload.targetEndpoint);
          const allowedHosts = new Set([
            'api.tinyurl.com',
            'api-ssl.bitly.com',
            'api.short.io',
            'api.dub.co',
          ]);
          if (parsedTarget.protocol !== 'https:' || !allowedHosts.has(parsedTarget.hostname)) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ message: 'Disallowed shortener upstream host' }));
            return;
          }

          const bodyStr = JSON.stringify(payload.body);
          const upReq = https.request(
            {
              hostname: parsedTarget.hostname,
              port: 443,
              path: `${parsedTarget.pathname}${parsedTarget.search}`,
              method: 'POST',
              headers: {
                'User-Agent': 'GitHub-Storage-Manager-Shortener/1.0',
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'Content-Length': String(Buffer.byteLength(bodyStr)),
                ...(payload.headers || {}),
              },
            },
            (upRes) => {
              res.statusCode = upRes.statusCode || 502;
              res.setHeader('Content-Type', 'application/json');
              upRes.pipe(res);
            }
          );
          upReq.on('error', (err) => {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ message: err.message }));
          });
          upReq.write(bodyStr);
          upReq.end();
        } catch (err) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              message: err instanceof Error ? err.message : 'Invalid shortlink relay request',
            })
          );
        }
      });
      return;
    }

    if (url.startsWith('/__local_gh_uploads/')) {
      const targetPath = url.replace('/__local_gh_uploads', '');
      const headers: Record<string, string> = {
        'User-Agent': 'GitHub-Storage-Manager-Local-Relay/1.0',
        Accept: (req.headers['accept'] as string) || 'application/vnd.github+json',
      };
      if (req.headers['authorization']) {
        headers['Authorization'] = req.headers['authorization'] as string;
      }
      if (req.headers['content-type']) {
        headers['Content-Type'] = req.headers['content-type'] as string;
      }
      if (req.headers['content-length']) {
        headers['Content-Length'] = req.headers['content-length'] as string;
      }
      if (req.headers['x-github-api-version']) {
        headers['X-GitHub-Api-Version'] = req.headers['x-github-api-version'] as string;
      }

      const upstreamReq = https.request(
        {
          hostname: 'uploads.github.com',
          port: 443,
          path: targetPath,
          method: req.method || 'POST',
          headers,
        },
        (upstreamRes) => {
          res.statusCode = upstreamRes.statusCode || 502;
          const passthroughHeaders = [
            'content-type',
            'content-length',
            'x-ratelimit-limit',
            'x-ratelimit-remaining',
            'x-ratelimit-reset',
            'x-ratelimit-resource',
          ];
          for (const h of passthroughHeaders) {
            const val = upstreamRes.headers[h];
            if (val !== undefined) {
              res.setHeader(h, val);
            }
          }
          upstreamRes.pipe(res);
        }
      );

      upstreamReq.on('error', (err) => {
        if (!res.headersSent) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
        }
        res.end(JSON.stringify({ message: `Upstream upload connection error: ${err.message}` }));
      });

      req.on('aborted', () => {
        upstreamReq.destroy();
      });

      req.pipe(upstreamReq);
      return;
    }

    if (url.startsWith('/__local_gh_asset/')) {
      const targetPath = url.replace('/__local_gh_asset', '');
      const authHeader = req.headers['authorization'] as string | undefined;

      const followAssetStream = (targetUrlStr: string, includeAuth: boolean, redirectsLeft: number) => {
        if (redirectsLeft < 0) {
          res.statusCode = 508;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ message: 'Too many redirects while streaming asset' }));
          return;
        }
        const parsed = new URL(targetUrlStr);
        const reqHeaders: Record<string, string> = {
          'User-Agent': 'GitHub-Storage-Manager-Local-Relay/1.0',
          Accept: 'application/octet-stream',
        };
        if (includeAuth && authHeader) {
          reqHeaders['Authorization'] = authHeader;
        }
        if (includeAuth && req.headers['x-github-api-version']) {
          reqHeaders['X-GitHub-Api-Version'] = req.headers['x-github-api-version'] as string;
        }

        const upstreamReq = https.request(
          {
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: `${parsed.pathname}${parsed.search}`,
            method: 'GET',
            headers: reqHeaders,
          },
          (upstreamRes) => {
            const status = upstreamRes.statusCode || 502;
            const location = upstreamRes.headers['location'];
            if ((status === 301 || status === 302 || status === 307 || status === 308) && location) {
              upstreamRes.resume();
              const resolvedUrl = new URL(location, targetUrlStr).toString();
              const sameApiHost = new URL(resolvedUrl).hostname === 'api.github.com';
              followAssetStream(resolvedUrl, sameApiHost, redirectsLeft - 1);
              return;
            }

            res.statusCode = status;
            const passthrough = ['content-type', 'content-length', 'content-disposition', 'etag'];
            for (const h of passthrough) {
              const val = upstreamRes.headers[h];
              if (val !== undefined) {
                res.setHeader(h, val);
              }
            }
            upstreamRes.pipe(res);
          }
        );

        upstreamReq.on('error', (err) => {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
          }
          res.end(JSON.stringify({ message: `Upstream asset stream error: ${err.message}` }));
        });

        req.on('aborted', () => {
          upstreamReq.destroy();
        });

        upstreamReq.end();
      };

      followAssetStream(`https://api.github.com${targetPath}`, true, 5);
      return;
    }

    next();
  });
}

function githubLocalStreamPlugin(): Plugin {
  return {
    name: 'github-local-stream-relay',
    configureServer(server) {
      attachLocalGithubStreamMiddleware(server.middlewares.use.bind(server.middlewares));
    },
    configurePreviewServer(server) {
      attachLocalGithubStreamMiddleware(server.middlewares.use.bind(server.middlewares));
    },
  };
}

const rawBase = process.env.VITE_BASE_PATH || '/';
const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

export default defineConfig({
  base: normalizedBase,
  plugins: [react(), githubLocalStreamPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom', 'zustand'],
          'vendor-radix': [
            '@radix-ui/react-dialog',
            '@radix-ui/react-context-menu',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-progress',
            '@radix-ui/react-switch',
            '@radix-ui/react-slot',
          ],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/tests/**/*.test.{ts,tsx}'],
  },
});
