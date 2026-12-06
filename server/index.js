import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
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

/**
 * Project reference taken from the public Supabase URL (e.g. "abcdefghijklmno"
 * from https://abcdefghijklmno.supabase.co). It is not a secret — it is part of
 * the URL the browser already uses — and it lets the setup page open the right
 * SQL editor.
 */
export function projectRefFromUrl(url) {
  const match = /^https:\/\/([a-z0-9-]+)\.supabase\.(co|in)$/i.exec((url || '').trim());
  return match ? match[1] : '';
}

export function buildPublicConfig(env = process.env) {
  const sb = readSupabaseConfig(env);
  return {
    configured: sb.configured,
    missing: sb.missing,
    supabaseUrl: sb.supabaseUrl,
    supabaseAnonKey: sb.supabaseAnonKey,
    supabaseProjectRef: projectRefFromUrl(sb.supabaseUrl),
    salonWhatsAppNumber: normalizePhone(env.SALON_WHATSAPP_NUMBER || ''),
    salonPhone: (env.SALON_PHONE || '').trim(),
    salonAddress: (env.SALON_ADDRESS || '').trim(),
    salonMapUrl: (env.SALON_MAP_URL || '').trim(),
    currency: 'INR',
  };
}

/**
 * Which optional integrations are actually provisioned on this server.
 * The UI uses this to show an honest "not configured" state instead of
 * pretending a message or payment went through.
 */
export function buildFeatures(env = process.env) {
  const razorpayKeys = Boolean(
    (env.RAZORPAY_KEY_ID || '').trim() && (env.RAZORPAY_KEY_SECRET || '').trim()
  );
  const serviceRole = Boolean((env.SUPABASE_SERVICE_ROLE_KEY || '').trim());
  const whatsapp = Boolean(
    (env.WHATSAPP_TOKEN || '').trim() && (env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
  );
  return {
    onlinePayments: {
      configured: razorpayKeys && serviceRole,
      gateway: razorpayKeys ? 'razorpay' : null,
      serverWriteKey: serviceRole,
      webhook: Boolean((env.RAZORPAY_WEBHOOK_SECRET || '').trim()),
      missing: [
        ...(razorpayKeys ? [] : ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']),
        ...(serviceRole ? [] : ['SUPABASE_SERVICE_ROLE_KEY']),
      ],
    },
    whatsapp: {
      configured: whatsapp,
      webhook: Boolean((env.WHATSAPP_VERIFY_TOKEN || '').trim()),
      missing: [
        ...(whatsapp ? [] : ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID']),
        ...((env.WHATSAPP_VERIFY_TOKEN || '').trim() ? [] : ['WHATSAPP_VERIFY_TOKEN']),
      ],
    },
    // These are configured inside the Supabase dashboard, not in this server, so
    // they cannot be detected from environment variables.
    googleOAuth: { configured: null, note: 'Configured in Supabase → Authentication → Providers' },
    phoneOtp: { configured: null, note: 'Requires an SMS provider in Supabase → Authentication' },
  };
}

/** Absolute public URL of this deployment, honouring the hosting proxy. */
export function publicBaseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .toString()
    .split(',')[0]
    .trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || '')
    .toString()
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

/** Minimal Supabase REST helpers using the service-role key (server only). */
async function sbRest(env, pathname, { method = 'GET', body, prefer } = {}) {
  const url = (env.SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) throw new Error('server_write_key_missing');
  const res = await fetch(`${url}/rest/v1/${pathname}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const detail = typeof data === 'string' ? data : JSON.stringify(data);
    throw new Error(`supabase_rest_${res.status}: ${detail}`.slice(0, 300));
  }
  return data;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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

  /**
   * The exact migration the owner runs in their own Supabase SQL editor.
   * Served from the repository file so the copy on the setup page can never
   * drift from supabase/schema.sql. It contains no credentials.
   */
  app.get('/api/migration/sql', (req, res) => {
    try {
      const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
      res.set('Cache-Control', 'no-store');
      res.type('text/plain; charset=utf-8');
      if (req.query.download !== undefined) {
        res.set('Content-Disposition', 'attachment; filename="sheelu-schema.sql"');
      }
      res.send(sql);
    } catch {
      res
        .status(404)
        .type('text/plain')
        .send('supabase/schema.sql was not found in this deployment.');
    }
  });

  const hasBuild = fs.existsSync(path.join(DIST, 'index.html'));

  if (hasBuild) {
    app.use(
      express.static(DIST, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) res.set('Cache-Control', 'no-cache');
          else res.set('Cache-Control', 'public, max-age=31536000, immutable');
        },
      })
    );
  }

  // SPA fallback: any non-API GET returns the client entry point.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();
    if (!hasBuild) {
      return res
        .status(503)
        .type('text/plain')
        .send('Frontend build not found. Run "npm run build" before starting the server.');
    }
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST, 'index.html'));
  });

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
