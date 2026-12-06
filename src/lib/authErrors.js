/**
 * Maps Supabase Auth error messages to dictionary keys so the UI can show a
 * translated, human explanation instead of a raw provider string.
 */
export function authErrorKey(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  if (!msg) return 'auth.err.generic';
  if (msg.includes('invalid login credentials')) return 'auth.err.credentials';
  if (msg.includes('email not confirmed')) return 'auth.err.notConfirmed';
  if (msg.includes('already registered') || msg.includes('already been registered') || msg.includes('user already exists')) {
    return 'auth.err.exists';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) return 'auth.err.rate';
  if (msg.includes('password should be') || msg.includes('password is too short')) return 'auth.err.password';
  if (msg.includes('unable to validate email') || msg.includes('invalid email')) return 'auth.err.email';
  if (msg.includes('signups not allowed') || msg.includes('signup is disabled')) return 'auth.err.disabled';
  return 'auth.err.generic';
}
