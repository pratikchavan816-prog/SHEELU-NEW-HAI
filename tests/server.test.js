import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createApp, buildPublicConfig, readSupabaseConfig } from '../server/index.js';
import { authErrorKey } from '../src/lib/authErrors.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('configuration is reported as missing when Supabase env vars are absent', () => {
  const config = readSupabaseConfig({});
  assert.equal(config.configured, false);
  assert.deepEqual(config.missing, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
});

test('a malformed Supabase URL is reported instead of silently failing later', () => {
  const config = readSupabaseConfig({
    SUPABASE_URL: 'https://not-a-supabase-host.example.com',
    SUPABASE_ANON_KEY: 'public-anon-key',
  });
  assert.equal(config.configured, false);
  assert.ok(config.missing.some((entry) => entry.startsWith('SUPABASE_URL')));
});

test('valid credentials mark the app configured and expose only the public anon key', () => {
  const config = buildPublicConfig({
    SUPABASE_URL: 'https://abcdefghijklmno.supabase.co',
    SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.public',
    SALON_WHATSAPP_NUMBER: '+91 98765 43210',
    SALON_PHONE: '+91 98765 43210',
  });
  assert.equal(config.configured, true);
  assert.deepEqual(config.missing, []);
  assert.equal(config.salonWhatsAppNumber, '919876543210');
  assert.equal(config.currency, 'INR');
  // The service role key must never be exposed to the browser bundle.
  assert.equal(Object.hasOwn(config, 'serviceRoleKey'), false);
});

test('the config endpoint returns JSON and never leaks secrets', async () => {
  const app = createApp({ SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SUPABASE_SERVICE_ROLE_KEY: 'secret' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/);
    const body = await res.json();
    assert.equal(body.configured, false);
    assert.ok(body.missing.includes('SUPABASE_URL'));
    assert.equal(JSON.stringify(body).includes('secret'), false);

    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Supabase auth errors map to translatable keys', () => {
  assert.equal(authErrorKey({ message: 'Invalid login credentials' }), 'auth.err.credentials');
  assert.equal(authErrorKey({ message: 'Email not confirmed' }), 'auth.err.notConfirmed');
  assert.equal(authErrorKey({ message: 'User already registered' }), 'auth.err.exists');
  assert.equal(authErrorKey({ message: 'Email rate limit exceeded' }), 'auth.err.rate');
  assert.equal(authErrorKey({ message: 'Password should be at least 6 characters' }), 'auth.err.password');
  assert.equal(authErrorKey({ message: 'something unexpected' }), 'auth.err.generic');
  assert.equal(authErrorKey(null), 'auth.err.generic');
});

test('schema.sql defines real tables, RLS and the three booking statuses', () => {
  const schema = readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
  for (const table of ['profiles', 'services', 'appointments', 'login_events', 'app_settings']) {
    assert.ok(
      schema.includes(`create table if not exists public.${table}`),
      `schema is missing table ${table}`
    );
    assert.ok(
      new RegExp(`alter table public\\.${table}\\s+enable row level security`).test(schema),
      `RLS missing on ${table}`
    );
  }
  assert.ok(schema.includes("check (status in ('pending', 'confirmed', 'cancelled'))"));
  for (const fn of ['is_admin', 'handle_new_user', 'record_login', 'booked_slots']) {
    assert.ok(
      schema.includes(`create or replace function public.${fn}`),
      `schema is missing function ${fn}`
    );
  }
  assert.ok(schema.includes('create trigger on_auth_user_created'));
  assert.ok(schema.includes('grant execute on function public.booked_slots(date) to anon, authenticated'));
});
