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
  app.use(
    express.json({
      limit: '64kb',
      // Raw body is required to verify gateway/Meta webhook signatures.
      verify(req, _res, buf) {
        req.rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sheelu-new-hair', time: new Date().toISOString() });
  });

  app.get('/api/config', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(buildPublicConfig(env));
  });

  /** Which optional integrations are provisioned (never returns secrets). */
  app.get('/api/features', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(buildFeatures(env));
  });

  /** QR code for the live site, generated from the real request host. */
  app.get('/api/qr', async (req, res) => {
    const url = `${publicBaseUrl(req)}/`;
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 480,
        color: { dark: '#0a0d16', light: '#ffffff' },
      });
      res.set('Cache-Control', 'no-store');
      res.json({ url, dataUrl });
    } catch (error) {
      res.status(500).json({ error: 'qr_generation_failed', detail: error.message });
    }
  });

  /* ------------------------------------------------------------------ payments
   * Razorpay is used because it supports UPI / Google Pay / PhonePe / Paytm /
   * cards / net banking and per-salon settlement (Route). These endpoints stay
   * inactive until the owner supplies real gateway credentials in Settings:
   *   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET,
   *   SUPABASE_SERVICE_ROLE_KEY (server-side write key, never shipped to the browser)
   * The amount always comes from the stored booking, never from the request body.
   */
  const paymentsConfigured = () => {
    const f = buildFeatures(env);
    return f.onlinePayments.configured;
  };

  app.post('/api/payments/order', async (req, res) => {
    const features = buildFeatures(env);
    if (!features.onlinePayments.configured) {
      return res.status(503).json({
        configured: false,
        error: 'online_payments_not_configured',
        missing: features.onlinePayments.missing,
      });
    }
    const bookingId = String(req.body?.bookingId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(bookingId)) {
      return res.status(400).json({ error: 'invalid_booking_id' });
    }
    try {
      const rows = await sbRest(
        env,
        `bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,price,payment_status,payment_method,salon_id`
      );
      const booking = Array.isArray(rows) ? rows[0] : null;
      if (!booking) return res.status(404).json({ error: 'booking_not_found' });
      if (booking.payment_status === 'paid') {
        return res.status(409).json({ error: 'already_paid' });
      }
      const amountPaise = Math.round(Number(booking.price || 0) * 100);
      if (!Number.isFinite(amountPaise) || amountPaise < 100) {
        return res.status(400).json({ error: 'amount_too_small' });
      }

      const auth = Buffer.from(
        `${(env.RAZORPAY_KEY_ID || '').trim()}:${(env.RAZORPAY_KEY_SECRET || '').trim()}`
      ).toString('base64');
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: bookingId.slice(0, 36),
          notes: { bookingId, salonId: booking.salon_id || '' },
        }),
      });
      const order = await response.json().catch(() => ({}));
      if (!response.ok) {
        return res.status(502).json({
          error: 'gateway_order_failed',
          detail: order?.error?.description || `HTTP ${response.status}`,
        });
      }
      res.json({
        configured: true,
        keyId: (env.RAZORPAY_KEY_ID || '').trim(),
        order: { id: order.id, amount: order.amount, currency: order.currency },
      });
    } catch (error) {
      res.status(500).json({ error: 'order_failed', detail: error.message });
    }
  });

  /** Server-side signature verification, then the payment is written by the server. */
  app.post('/api/payments/verify', async (req, res) => {
    const features = buildFeatures(env);
    if (!features.onlinePayments.configured) {
      return res.status(503).json({
        configured: false,
        error: 'online_payments_not_configured',
        missing: features.onlinePayments.missing,
      });
    }
    const { bookingId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!bookingId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'missing_payment_fields' });
    }
    const expected = crypto
      .createHmac('sha256', (env.RAZORPAY_KEY_SECRET || '').trim())
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    if (!safeEqual(expected, razorpay_signature)) {
      return res.status(400).json({ verified: false, error: 'signature_mismatch' });
    }
    try {
      const rows = await sbRest(
        env,
        `bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,price,salon_id,user_id`
      );
      const booking = Array.isArray(rows) ? rows[0] : null;
      if (!booking) return res.status(404).json({ error: 'booking_not_found' });

      await sbRest(env, 'payments', {
        method: 'POST',
        prefer: 'return=minimal',
        body: {
          booking_id: booking.id,
          salon_id: booking.salon_id,
          customer_id: booking.user_id,
          amount: booking.price,
          method: 'online',
          status: 'paid',
          provider: 'razorpay',
          provider_order_id: razorpay_order_id,
          provider_payment_id: razorpay_payment_id,
          paid_at: new Date().toISOString(),
        },
      });
      await sbRest(env, `bookings?id=eq.${encodeURIComponent(booking.id)}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: { payment_status: 'paid', payment_method: 'online' },
      });
      res.json({ verified: true, recorded: true, bookingId: booking.id });
    } catch (error) {
      res.status(500).json({ verified: true, recorded: false, error: error.message });
    }
  });

  /** Gateway webhook: the authoritative confirmation, verified over the raw body. */
  app.post('/api/payments/webhook', async (req, res) => {
    const secret = (env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    if (!secret) return res.status(503).json({ configured: false, error: 'webhook_not_configured' });
    const signature = req.get('x-razorpay-signature') || '';
    const expected = crypto.createHmac('sha256', secret).update(req.rawBody || Buffer.from('')).digest('hex');
    if (!safeEqual(expected, signature)) {
      return res.status(400).json({ error: 'signature_mismatch' });
    }
    const event = req.body || {};
    const payment = event.payload?.payment?.entity || {};
    const bookingId = payment.notes?.bookingId;
    if (event.event === 'payment.captured' && bookingId) {
      try {
        const rows = await sbRest(
          env,
          `payments?provider_payment_id=eq.${encodeURIComponent(payment.id)}&select=id`
        );
        if (!Array.isArray(rows) || rows.length === 0) {
          const bookingRows = await sbRest(
            env,
            `bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,price,salon_id,user_id`
          );
          const booking = Array.isArray(bookingRows) ? bookingRows[0] : null;
          if (booking) {
            await sbRest(env, 'payments', {
              method: 'POST',
              prefer: 'return=minimal',
              body: {
                booking_id: booking.id,
                salon_id: booking.salon_id,
                customer_id: booking.user_id,
                amount: (payment.amount || 0) / 100,
                method: 'online',
                status: 'paid',
                provider: 'razorpay',
                provider_order_id: payment.order_id,
                provider_payment_id: payment.id,
                paid_at: new Date().toISOString(),
                gateway_payload: event,
              },
            });
            await sbRest(env, `bookings?id=eq.${encodeURIComponent(booking.id)}`, {
              method: 'PATCH',
              prefer: 'return=minimal',
              body: { payment_status: 'paid', payment_method: 'online' },
            });
          }
        }
        res.json({ ok: true });
      } catch (error) {
        res.status(500).json({ ok: false, error: error.message });
      }
      return undefined;
    }
    res.json({ ok: true, ignored: event.event || 'unknown' });
  });

  /* ----------------------------------------------------------------- WhatsApp
   * Cloud API. Sending is real when WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID are
   * set; otherwise the endpoint reports not_configured and the UI falls back to a
   * click-to-chat link that the person sends themselves (never a fake "sent").
   */
  app.get('/api/whatsapp/webhook', (req, res) => {
    const verifyToken = (env.WHATSAPP_VERIFY_TOKEN || '').trim();
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return res.type('text/plain').send(String(challenge || ''));
    }
    res.status(403).type('text/plain').send('verification failed');
  });

  app.post('/api/whatsapp/webhook', async (req, res) => {
    const appSecret = (env.WHATSAPP_APP_SECRET || '').trim();
    if (appSecret) {
      const signature = (req.get('x-hub-signature-256') || '').replace('sha256=', '');
      const expected = crypto.createHmac('sha256', appSecret).update(req.rawBody || Buffer.from('')).digest('hex');
      if (!safeEqual(expected, signature)) {
        return res.status(400).json({ error: 'signature_mismatch' });
      }
    }
    // Always acknowledge quickly so Meta does not retry the same event.
    res.json({ received: true });
    const events = [];
    for (const entry of req.body?.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        for (const status of value.statuses || []) {
          events.push({
            direction: 'outbound',
            event_type: 'status',
            wa_message_id: status.id,
            to_phone: status.recipient_id,
            status: status.status,
            error: status.errors?.[0]?.title || null,
            payload: status,
          });
        }
        for (const message of value.messages || []) {
          events.push({
            direction: 'inbound',
            event_type: 'message',
            wa_message_id: message.id,
            from_phone: message.from,
            status: 'received',
            payload: message,
          });
        }
      }
    }
    if (events.length === 0) return undefined;
    try {
      for (const row of events) {
        await sbRest(env, 'whatsapp_events', { method: 'POST', prefer: 'return=minimal', body: row });
      }
    } catch (error) {
      console.warn('WhatsApp event log not persisted:', error.message);
    }
    return undefined;
  });

  /** Send a booking message through the Cloud API (owner/customer reply). */
  app.post('/api/whatsapp/send', async (req, res) => {
    const features = buildFeatures(env);
    if (!features.whatsapp.configured) {
      return res.status(503).json({
        configured: false,
        error: 'whatsapp_not_configured',
        missing: features.whatsapp.missing,
      });
    }
    const to = normalizePhone(req.body?.to || '');
    const text = String(req.body?.text || '').slice(0, 900);
    if (!to || !text) return res.status(400).json({ error: 'missing_to_or_text' });
    try {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/${(env.WHATSAPP_PHONE_NUMBER_ID || '').trim()}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${(env.WHATSAPP_TOKEN || '').trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { preview_url: false, body: text },
          }),
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        return res.status(502).json({
          configured: true,
          sent: false,
          error: payload?.error?.message || `HTTP ${response.status}`,
        });
      }
      const waId = payload?.messages?.[0]?.id || null;
      try {
        await sbRest(env, 'whatsapp_events', {
          method: 'POST',
          prefer: 'return=minimal',
          body: {
            direction: 'outbound',
            event_type: 'message',
            wa_message_id: waId,
            to_phone: to,
            status: 'accepted',
            payload,
          },
        });
      } catch (error) {
        console.warn('WhatsApp send not logged:', error.message);
      }
      return res.json({ configured: true, sent: true, messageId: waId, status: 'accepted' });
    } catch (error) {
      return res.status(500).json({ configured: true, sent: false, error: error.message });
    }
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
