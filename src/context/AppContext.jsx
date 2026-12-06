import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { loadConfig } from '../lib/config.js';
import { createSupabaseClient } from '../lib/supabaseClient.js';

const AppContext = createContext(null);

/**
 * Holds the runtime configuration, the Supabase client, the signed-in session,
 * the customer profile and the public salon settings (WhatsApp number).
 * Nothing here is mocked: when Supabase is not configured the client is null and
 * every consumer renders an explicit "configuration required" state.
 */
export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState('');
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [schemaReady, setSchemaReady] = useState(null);
  const [salonWhatsApp, setSalonWhatsApp] = useState('');
  const [adminEmails, setAdminEmails] = useState('');
  const recordedRef = useRef(false);

  // 1. Runtime configuration (Supabase URL + anon key come from the host env).
  useEffect(() => {
    let active = true;
    loadConfig()
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        setSalonWhatsApp(cfg.salonWhatsAppNumber || '');
        if (cfg.configured) {
          setSupabase(createSupabaseClient(cfg));
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setConfigError(err.message || 'Configuration could not be loaded.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 2. Existing session + auth state subscription.
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession ?? null);
      if (event === 'SIGNED_OUT') setProfile(null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  // 3. Profile row for the signed-in user (role drives admin access).
  const loadProfile = useCallback(
    async (userId) => {
      if (!supabase || !userId) {
        setProfile(null);
        return null;
      }
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, phone, role, created_at, last_login_at')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        setProfile(null);
        return null;
      }
      setProfile(data ?? null);
      return data;
    },
    [supabase]
  );

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      setProfile(null);
      recordedRef.current = false;
      return;
    }
    loadProfile(userId);
  }, [session?.user?.id, loadProfile]);

  // 4. Public salon settings (WhatsApp number, owner emails) from the database.
  const loadSalonSettings = useCallback(async () => {
    if (!supabase) {
      setSalonWhatsApp(config?.salonWhatsAppNumber || '');
      return;
    }
    const { data, error } = await supabase.from('app_settings').select('key, value');
    if (error) {
      setSchemaReady(false);
      return;
    }
    setSchemaReady(true);
    const map = Object.fromEntries((data ?? []).map((row) => [row.key, row.value ?? '']));
    setSalonWhatsApp((map.whatsapp_number || config?.salonWhatsAppNumber || '').trim());
    setAdminEmails((map.admin_emails || '').trim());
  }, [supabase, config]);

  useEffect(() => {
    if (!config) return;
    loadSalonSettings();
  }, [config, loadSalonSettings]);

  // 5. Record a real login event once per browser tab, for the owner dashboard.
  useEffect(() => {
    const user = session?.user;
    if (!supabase || !user || recordedRef.current) return;
    recordedRef.current = true;
    const key = `sheelu.login.${user.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    supabase
      .rpc('record_login', { p_user_agent: navigator.userAgent })
      .then(({ error }) => {
        if (error) sessionStorage.removeItem(key);
      })
      .catch(() => sessionStorage.removeItem(key));
  }, [supabase, session?.user?.id]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    recordedRef.current = false;
  }, [supabase]);

  const saveSalonSetting = useCallback(
    async (key, value) => {
      if (!supabase) return { error: new Error('Supabase is not configured.') };
      const { error } = await supabase
        .from('app_settings')
        .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (!error) {
        if (key === 'whatsapp_number') setSalonWhatsApp(String(value || '').trim());
        if (key === 'admin_emails') setAdminEmails(String(value || '').trim());
      }
      return { error };
    },
    [supabase]
  );

  const value = useMemo(
    () => ({
      config,
      configError,
      supabase,
      session,
      user: session?.user ?? null,
      profile,
      loading,
      schemaReady,
      isAdmin: profile?.role === 'admin',
      salonWhatsApp,
      adminEmails,
      signOut,
      reloadProfile: () => loadProfile(session?.user?.id),
      reloadSalonSettings: loadSalonSettings,
      saveSalonSetting,
      configured: Boolean(config?.configured),
    }),
    [
      config,
      configError,
      supabase,
      session,
      profile,
      loading,
      schemaReady,
      salonWhatsApp,
      adminEmails,
      signOut,
      loadProfile,
      loadSalonSettings,
      saveSalonSetting,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
