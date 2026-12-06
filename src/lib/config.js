let cached = null;
let inflight = null;

/**
 * Loads the public runtime configuration from the Express server.
 * Supabase credentials are supplied by the host environment (never hard-coded),
 * so the same build works for every deployment.
 */
export async function loadConfig() {
  if (cached) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    const res = await fetch('/api/config', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Configuration endpoint failed (${res.status})`);
    const data = await res.json();
    cached = data;
    return data;
  })();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

export function resetConfigCache() {
  cached = null;
}
