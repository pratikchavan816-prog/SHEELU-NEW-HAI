import { createClient } from '@supabase/supabase-js';

let client = null;
let clientKey = '';

/**
 * Creates (once) a Supabase browser client using the anon key supplied at runtime.
 * The anon key is public by design; all data access is protected by Row Level
 * Security policies defined in supabase/schema.sql.
 */
export function createSupabaseClient(config) {
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) return null;
  const key = `${config.supabaseUrl}::${config.supabaseAnonKey}`;
  if (client && clientKey === key) return client;
  client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  clientKey = key;
  return client;
}
