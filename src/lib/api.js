import { FALLBACK_SERVICES, SERVICE_ALIASES } from './salon.js';

/**
 * Data access for SHEELU NEW HAIR.
 *
 * The connected Supabase project (shared "slotkaro" schema) already has
 * public.salons, public.services and public.bookings, so this module talks to
 * those tables instead of creating duplicates:
 *
 *   salons      → the shop row (name + configurable WhatsApp number)
 *   services    → the price list
 *   bookings    → appointment requests (customer_name, phone, service_id,
 *                 appointment_date, appointment_time, price, status)
 *   profiles    → registered customers + role
 *   login_events→ real sign-in history for the owner dashboard
 *
 * Reads use the anon key under Row Level Security; every write goes through a
 * SECURITY DEFINER RPC from supabase/schema.sql, so prices and statuses are
 * validated on the server and a customer can never touch another customer's row.
 */

export const MISSING_SCHEMA_CODES = ['42P01', 'PGRST202', 'PGRST205', '42883'];

export function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  if (MISSING_SCHEMA_CODES.includes(code)) return true;
  return /could not find the function|does not exist|schema cache/i.test(message);
}

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

/* ------------------------------------------------------------------ salon */

export async function fetchSalon(supabase) {
  const rows = unwrap(await supabase.rpc('sheelu_salon'));
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) return null;
  return { id: row.id, name: row.name, whatsapp: row.whatsapp || '' };
}

export async function ensureSalon(supabase, { name = 'SHEELU NEW HAIR', whatsapp = '' } = {}) {
  const data = unwrap(
    await supabase.rpc('sheelu_ensure_salon', {
      p_name: name,
      p_whatsapp: whatsapp ? String(whatsapp) : null,
    })
  );
  return data;
}

export async function saveWhatsApp(supabase, salonId, whatsapp) {
  unwrap(await supabase.rpc('sheelu_set_whatsapp', { p_salon: salonId, p_whatsapp: whatsapp }));
  return true;
}

/* ------------------------------------------------------------ price list */

/**
 * Merges the database price list into the canonical catalogue so the site keeps
 * the six SHEELU services (English + Hindi copy, durations) and always shows the
 * price stored in the database when a matching row exists.
 */
/** Service names are compared with punctuation and case removed. */
const nameKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');

export function mapPriceList(rows = []) {
  const index = new Map();
  for (const catalog of FALLBACK_SERVICES) {
    for (const name of [catalog.name_en, ...(SERVICE_ALIASES[catalog.slug] || [])]) {
      index.set(nameKey(name), catalog);
    }
  }

  const live = new Map();
  const leftovers = [];

  // Pass 1: a row already named like the SHEELU service wins.
  for (const row of rows) {
    const catalog = FALLBACK_SERVICES.find((item) => nameKey(item.name_en) === nameKey(row.name));
    if (catalog && !live.has(catalog.slug)) live.set(catalog.slug, row);
    else leftovers.push(row);
  }

  // Pass 2: legacy names ("Men Haircut", "Beard Cutting", "Facial") fill the rest.
  const extras = [];
  for (const row of leftovers) {
    const catalog = index.get(nameKey(row.name));
    if (catalog && !live.has(catalog.slug)) live.set(catalog.slug, row);
    else extras.push(row);
  }

  const merged = FALLBACK_SERVICES.map((catalog) => {
    const row = live.get(catalog.slug);
    return {
      ...catalog,
      dbId: row ? row.id : null,
      inDb: Boolean(row),
      active: row ? row.active !== false : false,
      published: true,
      price_inr: row ? Number(row.price) : catalog.price_inr,
    };
  });

  // Rows that are not part of the SHEELU price list (leftovers from the previous
  // app in this database) stay stored so old bookings keep their service
  // reference, but they are not offered on the website.
  for (const row of extras) {
    merged.push({
      slug: `db-${row.id}`,
      name_en: row.name,
      name_hi: row.name,
      description_en: '',
      description_hi: '',
      price_inr: Number(row.price),
      duration_minutes: 30,
      sort_order: 90 + merged.length,
      dbId: row.id,
      inDb: true,
      active: row.active !== false,
      published: false,
    });
  }

  return merged;
}

export async function fetchPriceList(supabase) {
  const rows = unwrap(await supabase.rpc('sheelu_services'));
  return mapPriceList(Array.isArray(rows) ? rows : []);
}

/* ------------------------------------------------------------- bookings */

export async function fetchBookedSlots(supabase, salonId, date) {
  if (!salonId || !date) return [];
  const rows = unwrap(
    await supabase.rpc('sheelu_booked_slots', { p_salon: salonId, p_date: date })
  );
  return (Array.isArray(rows) ? rows : []).map((row) =>
    String(typeof row === 'string' ? row : row.slot || '').slice(0, 5)
  );
}

export async function createBooking(
  supabase,
  { serviceId, date, time, customerName, phone, notes }
) {
  const row = unwrap(
    await supabase.rpc('sheelu_create_booking', {
      p_service_id: serviceId,
      p_date: date,
      p_time: time,
      p_customer_name: customerName,
      p_phone: phone,
      p_notes: notes ? String(notes) : null,
    })
  );
  return row;
}

export async function setBookingStatus(supabase, bookingId, status) {
  const row = unwrap(
    await supabase.rpc('sheelu_set_booking_status', {
      p_booking: bookingId,
      p_status: status,
    })
  );
  return row;
}

/** Row from public.bookings → shape used by the pages and the WhatsApp text. */
export function bookingView(row, services = []) {
  const service = services.find((item) => item.dbId && item.dbId === row.service_id);
  return {
    id: row.id,
    user_id: row.user_id || null,
    customer_name: row.customer_name || '',
    phone: row.phone || '',
    service_id: row.service_id,
    service_name: service ? service.name_en : 'Service',
    service_name_hi: service ? service.name_hi : 'सेवा',
    appointment_date: row.appointment_date,
    appointment_time: String(row.appointment_time || '').slice(0, 5),
    price_inr: Number(row.price ?? 0),
    status: row.status || 'pending',
    notes: row.notes || '',
    created_at: row.created_at,
  };
}

export async function fetchMyBookings(supabase, userId) {
  const rows = unwrap(
    await supabase
      .from('bookings')
      .select('*')
      .eq('user_id', userId)
      .order('appointment_date', { ascending: false })
      .order('appointment_time', { ascending: false })
  );
  return Array.isArray(rows) ? rows : [];
}

/** Owner view: RLS returns every booking of the salon the owner manages. */
export async function fetchAllBookings(supabase) {
  const rows = unwrap(
    await supabase
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500)
  );
  return Array.isArray(rows) ? rows : [];
}

/* ------------------------------------------------------- customers/auth */

export async function fetchProfile(supabase, userId) {
  const row = unwrap(
    await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  );
  return row || null;
}

export async function updateProfile(supabase, userId, { fullName, phone }) {
  const row = unwrap(
    await supabase
      .from('profiles')
      .update({ full_name: fullName, phone: phone ? String(phone) : null })
      .eq('id', userId)
      .select('*')
      .single()
  );
  return row;
}

export async function fetchCustomers(supabase) {
  const rows = unwrap(
    await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300)
  );
  return Array.isArray(rows) ? rows : [];
}

export async function fetchLoginEvents(supabase, limit = 40) {
  const rows = unwrap(
    await supabase
      .from('login_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit)
  );
  return Array.isArray(rows) ? rows : [];
}

export async function recordLogin(supabase, userAgent) {
  // Never blocks sign-in: a failure here only means no login log entry.
  try {
    await supabase.rpc('sheelu_record_login', {
      p_user_agent: String(userAgent || '').slice(0, 300),
    });
    return true;
  } catch {
    return false;
  }
}

export async function checkIsAdmin(supabase) {
  try {
    const data = unwrap(await supabase.rpc('sheelu_is_admin'));
    return data === true;
  } catch {
    return false;
  }
}
