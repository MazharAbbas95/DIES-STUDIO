import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { createApiRouter } from './server/routes.ts';
import { polarWebhookHandler } from './server/polarWebhook.ts';
import { planHandler } from './server/polarPlan.ts';
import { requireFirebaseAuth } from './server/auth.ts';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const rawList = [process.env.APP_URL || '', process.env.ALLOWED_ORIGINS || ''].join(',');
  for (const item of rawList.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }
  return origins;
}

function isOriginAllowed(origin: string, req: express.Request, allowlist: Set<string>): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (allowlist.has(parsed.origin)) return true;

  // Allow exact same-origin requests behind reverse proxies (e.g., dev/preview/custom domains)
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || String(req.headers.host || '').trim();
  if (host && parsed.host === host) return true;

  // Allow local loopback dev servers outside production
  if (!isProd && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
    return true;
  }

  return false;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline iframe-compatible HTTP security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProd && req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Restrict CORS to explicit allowed origins or exact same-origin host
  const allowedOrigins = buildAllowedOrigins();
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const allow = !origin || isOriginAllowed(origin, req, allowedOrigins);
      callback(null, {
        origin: allow,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Authorization', 'Content-Type'],
        credentials: false,
      });
    })
  );

  // Polar webhook needs the raw body for signature verification, so it is
  // mounted before the JSON parser.
  app.post(
    '/api/webhooks/polar',
    rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }),
    express.raw({ type: 'application/json', limit: '1mb' }),
    polarWebhookHandler
  );

  // Current plan resolved live from Polar (no Firebase service account
  // needed); the client falls back to Firestore profile.plan on plan:null.
  app.get(
    '/api/plan',
    requireFirebaseAuth,
    rateLimit({
      windowMs: 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => (req as { user?: { uid?: string } }).user?.uid || ipKeyGenerator(req.ip || ''),
      message: { plan: null, error: 'Too many plan checks. Please wait a moment.' },
    }),
    planHandler
  );

  app.use(express.json({ limit: '2mb' }));

  // Lightweight safe API request logging (method, path, status, duration only)
  app.use('/api/v1', (req, res, next) => {
    const started = performance.now();
    res.on('finish', () => {
      if (res.statusCode >= 400 || req.method === 'POST') {
        const ms = (performance.now() - started).toFixed(0);
        console.log(`[API] ${req.method} ${req.path} -> ${res.statusCode} (${ms}ms)`);
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) {
        const ms = (performance.now() - started).toFixed(0);
        console.log(`[API ABORT] ${req.method} ${req.path} closed after ${ms}ms`);
      }
    });
    next();
  });

  // Mount versioned REST API
  app.use('/api/v1', createApiRouter());

  // Serve generated assets explicitly so /src/assets/images/... always resolves
  const srcAssetsDir = path.resolve(process.cwd(), 'src/assets');
  if (fs.existsSync(srcAssetsDir)) {
    app.use('/src/assets', express.static(srcAssetsDir));
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distDir, 'index.html');
    if (fs.existsSync(distIndex)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(distIndex);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({ status: 'ok', service: 'dies-image-engine', mode: 'api-only' });
      });
      app.use((_req, res) => {
        res.status(404).json({ error: 'Not found. Use /api/v1/* endpoints.' });
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`DIES server listening on http://localhost:${PORT}`);
  });
  // Keep connections alive longer than typical reverse-proxy idle timeouts
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;
}

startServer().catch((err) => {
  console.error('Failed to start DIES server:', err);
  process.exit(1);
});
