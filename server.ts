import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './server/routes.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Restrict CORS to explicit allowed origins or same-origin
  const allowedOrigin = process.env.APP_URL || '';
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          allowedOrigin && origin === allowedOrigin ||
          origin.includes('localhost') ||
          origin.includes('127.0.0.1') ||
          origin.endsWith('.run.app')
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      credentials: false,
    })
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
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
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
