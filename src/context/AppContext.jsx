import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { loadConfig } from '../lib/config.js';
import { createSupabaseClient } from '../lib/supabaseClient.js';
import {
  checkIsAdmin,
  fetchPriceList,
  fetchProfile,
  fetchSalon,
  isMissingSchemaError,
  mapPriceList,
  recordLogin,
} from '../lib/api.js';
import { fetchMe } from '../lib/platform.js';

const AppContext = createContext(null);

/**
 * Holds the runtime configuration, the Supabase client, the signed-in session,
 * the customer profile, the salon row (name + WhatsApp number) and the live
 * price list.
 *
 * Nothing here is mocked: when Supabase is not configured the client is null and
 * every consumer renders an explicit "configuration required" notice instead of
 * fake accounts or fake bookings.
 */
export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [supabase, setSupabase] = useState(null);
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [me, setMe] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [salon, setSalon] = useState(null);
  const [services, setServices] = useState([]);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const loggedRef = useRef(new Set());

  const user = session?.user || null;
  const configured = Boolean(config?.configured && supabase);

  /* ------------------------------------------------------------- config */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await loadConfig();
        if (cancelled) return;
        setConfig(cfg);
        setSupabase(createSupabaseClient(cfg));
      } catch {
        if (!cancelled) setConfig({ configured: false, missing: ['SUPABASE_URL', 'SUPABASE_ANON_KEY'] });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* -------------------------------------------------------- public data */
  const reloadSalon = useCallback(async () => {
    if (!supabase) return null;
    try {
      const [salonRow, priceList] = await Promise.all([
        fetchSalon(supabase),
        fetchPriceList(supabase),
      ]);
      setSalon(salonRow);
      setServices(priceList);
      setSchemaMissing(false);
      return salonRow;
    } catch (error) {
      if (isMissingSchemaError(error)) setSchemaMissing(true);
      // The published catalogue still shows every price (no database ids), so
      // visitors can read the menu while the live list is unavailable. Booking
      // stays disabled because no service has a database id yet.
      setServices((current) => (current.length ? current : mapPriceList([])));
      return null;
    }
  }, [supabase]);

  useEffect(() => {
    if (supabase) reloadSalon();
  }, [supabase, reloadSalon]);

  /* ------------------------------------------------------------ profile */
  const reloadProfile = useCallback(async () => {
    if (!supabase || !user) {
      setProfile(null);
      setIsAdmin(false);
      return null;
    }
    try {
      const [row, admin] = await Promise.all([
        fetchProfile(supabase, user.id),
        checkIsAdmin(supabase),
      ]);
      setProfile(
        row || {
          id: user.id,
          email: user.email,
          full_name: user.user_metadata?.full_name || 'Customer',
          phone: user.user_metadata?.phone || '',
          role: 'customer',
          created_at: user.created_at,
        }
      );
      setIsAdmin(Boolean(admin));
      return row;
    } catch (error) {
      if (isMissingSchemaError(error)) setSchemaMissing(true);
      setProfile({
        id: user.id,
        email: user.email,
        full_name: user.user_metadata?.full_name || 'Customer',
        phone: user.user_metadata?.phone || '',
        role: 'customer',
        created_at: user.created_at,
      });
      return null;
    }
  }, [supabase, user]);

  useEffect(() => {
    reloadProfile();
  }, [reloadProfile]);

  /* ------------------------------------------------------- platform role */
  // sheelu_me() resolves the authoritative role (customer / owner / super_admin)
  // from the database, including any salon the user owns or is a backup owner of.
  const reloadMe = useCallback(async () => {
    if (!supabase || !user) {
      setMe(null);
      return null;
    }
    try {
      const row = await fetchMe(supabase);
      setMe(row || null);
      return row;
    } catch (error) {
      if (isMissingSchemaError(error)) setSchemaMissing(true);
      setMe(null);
      return null;
    }
  }, [supabase, user]);

  useEffect(() => {
    reloadMe();
  }, [reloadMe]);

  /* -------------------------------------------------------------- auth */
  useEffect(() => {
    if (!supabase) return undefined;

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data?.session ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession ?? null);

      // Record a real sign-in once per session for the owner dashboard.
      const uid = nextSession?.user?.id;
      if (uid && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION')) {
        const stamp = `${uid}:${nextSession?.access_token?.slice(-12) || ''}`;
        if (!loggedRef.current.has(stamp)) {
          loggedRef.current.add(stamp);
          const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
          recordLogin(supabase, agent);
        }
      }
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe?.();
    };
  }, [supabase]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setIsAdmin(false);
  }, [supabase]);

  /* ------------------------------------------------------------ derived */
  // The salon WhatsApp number is configurable from the owner dashboard (database)
  // and can be overridden per deployment with SALON_WHATSAPP_NUMBER.
  const salonWhatsApp = salon?.whatsapp || config?.salonWhatsAppNumber || '';

  const value = useMemo(
    () => ({
      config,
      supabase,
      configured,
      loading,
      session,
      user,
      profile,
      isAdmin,
      me,
      isSuper: Boolean(me?.isSuper || me?.role === 'super_admin'),
      ownerSalonId: me?.salonId || (me?.backupSalonIds && me.backupSalonIds[0]) || null,
      salon,
      services,
      salonWhatsApp,
      schemaMissing,
      reloadProfile,
      reloadSalon,
      reloadSalonSettings: reloadSalon,
      signOut,
    }),
    [
      config,
      supabase,
      configured,
      loading,
      session,
      user,
      profile,
      isAdmin,
      me,
      reloadMe,
      salon,
      services,
      salonWhatsApp,
      schemaMissing,
      reloadProfile,
      reloadSalon,
      signOut,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
