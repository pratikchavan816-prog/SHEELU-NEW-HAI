import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

/**
 * Digits-only phone normalisation used for wa.me links.
 * A salon number must be in international format without "+" (e.g. 919876543210).
 */
export function normalizePhone(raw) {
  if (!raw) return '';
  const digits = String(raw).replace(/[^\d]/g, '');
  return digits;
}

export function readSupabaseConfig(env = process.env) {
  const url = (env.SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!key) missing.push('SUPABASE_ANON_KEY');
  const looksValid = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url);
  if (url && !looksValid) missing.push('SUPABASE_URL (must look like https://<project-ref>.supabase.co)');
  return {
    supabaseUrl: url,
    supabaseAnonKey: key,
    configured: missing.length === 0,
    missing,
  };
}

export function buildPublicConfig(env = process.env) {
  const sb = readSupabaseConfig(env);
  return {
    configured: sb.configured,
    missing: sb.missing,
    supabaseUrl: sb.supabaseUrl,
    supabaseAnonKey: sb.supabaseAnonKey,
    salonWhatsAppNumber: normalizePhone(env.SALON_WHATSAPP_NUMBER || ''),
    salonPhone: (env.SALON_PHONE || '').trim(),
    salonAddress: (env.SALON_ADDRESS || '').trim(),
    salonMapUrl: (env.SALON_MAP_URL || '').trim(),
    currency: 'INR',
  };
}

export function createApp(env = process.env) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sheelu-new-hair', time: new Date().toISOString() });
  });

  app.get('/api/config', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(buildPublicConfig(env));
  });

  if (fs.existsSync(DIST)) {
    app.use(
      express.static(DIST, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) res.set('Cache-Control', 'no-cache');
          else res.set('Cache-Control', 'public, max-age=31536000, immutable');
        },
      })
    );
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST, 'index.html'));
    });
  } else {
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('Frontend build not found. Run "npm run build" before starting the server.');
    });
  }

  return app;
}

if (process.argv[1] && process.argv[1].endsWith('server/index.js')) {
  const app = createApp();
  app.listen(PORT, HOST, () => {
    const cfg = buildPublicConfig();
    console.log(`SHEELU NEW HAIR listening on http://${HOST}:${PORT}`);
    console.log(
      cfg.configured
        ? 'Supabase credentials detected.'
        : `Supabase NOT configured. Missing: ${cfg.missing.join(', ')}`
    );
  });
}
