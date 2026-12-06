/**
 * Platform data access for SHEELU NEW HAIR.
 *
 * Every call here maps to a SECURITY DEFINER function in supabase/schema.sql, so
 * authorization (customer / owner / super admin), price calculation, slot
 * validation and status transitions are enforced by the database, not the UI.
 */

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

async function call(supabase, name, args = {}) {
  return unwrap(await supabase.rpc(name, args));
}

/* ------------------------------------------------------------- constants */

export const BOOKING_STATUSES = [
  'pending',
  'accepted',
  'confirmed',
  'reschedule_requested',
  'rejected',
  'cancelled',
  'completed',
  'no_show',
];

export const STATUS_META = {
  pending: { tone: 'warn', en: 'Pending', hi: 'लंबित' },
  accepted: { tone: 'info', en: 'Accepted', hi: 'स्वीकृत' },
  confirmed: { tone: 'ok', en: 'Confirmed', hi: 'पुष्ट' },
  customer_notified: { tone: 'ok', en: 'Customer notified', hi: 'ग्राहक सूचित' },
  reschedule_requested: { tone: 'warn', en: 'Reschedule requested', hi: 'समय बदलने का अनुरोध' },
  rejected: { tone: 'bad', en: 'Rejected', hi: 'अस्वीकृत' },
  cancelled: { tone: 'bad', en: 'Cancelled', hi: 'रद्द' },
  completed: { tone: 'ok', en: 'Completed', hi: 'पूर्ण' },
  no_show: { tone: 'bad', en: 'No show', hi: 'अनुपस्थित' },
};

export const PAYMENT_STATUS_META = {
  unpaid: { tone: 'warn', en: 'Unpaid', hi: 'अदत्त' },
  paid: { tone: 'ok', en: 'Paid', hi: 'भुगतान हुआ' },
  refunded: { tone: 'info', en: 'Refunded', hi: 'वापस किया' },
  pending: { tone: 'warn', en: 'Pending', hi: 'लंबित' },
  failed: { tone: 'bad', en: 'Failed', hi: 'विफल' },
};

export function statusMeta(status) {
  return STATUS_META[status] || { tone: 'info', en: status || '—', hi: status || '—' };
}

/* ---------------------------------------------------------------- identity */

export const fetchMe = (supabase) => call(supabase, 'sheelu_me');

export const claimSuperAdmin = (supabase) => call(supabase, 'sheelu_claim_super_admin');

/* --------------------------------------------------------------- catalogue */

export const listSalons = (supabase) => call(supabase, 'sheelu_list_salons');

export const salonDetail = (supabase, salonId) =>
  call(supabase, 'sheelu_salon_detail', { p_salon: salonId });

export const availableSlots = (supabase, salonId, date, duration) =>
  call(supabase, 'sheelu_available_slots', {
    p_salon: salonId,
    p_date: date,
    p_duration: Math.max(5, Math.round(duration || 30)),
  });

/* ---------------------------------------------------------------- bookings */

export const createBooking = (supabase, payload) =>
  call(supabase, 'sheelu_create_booking_v2', {
    p_salon: payload.salonId,
    p_service_ids: payload.serviceIds,
    p_date: payload.date,
    p_time: payload.time,
    p_name: payload.name,
    p_phone: payload.phone || null,
    p_notes: payload.notes || null,
    p_payment_method: payload.paymentMethod || 'cash',
  });

export const myBookings = (supabase) => call(supabase, 'sheelu_my_bookings');

export const salonBookings = (supabase, salonId, from = null, to = null) =>
  call(supabase, 'sheelu_salon_bookings', { p_salon: salonId, p_from: from, p_to: to });

export const updateBooking = (supabase, bookingId, patch = {}) =>
  call(supabase, 'sheelu_update_booking', {
    p_booking: bookingId,
    p_status: patch.status || null,
    p_note: patch.note ?? null,
    p_date: patch.date || null,
    p_time: patch.time || null,
  });

/* ---------------------------------------------------------------- payments */

export const markCashPaid = (supabase, bookingId) =>
  call(supabase, 'sheelu_mark_cash_paid', { p_booking: bookingId });

export const myPayments = (supabase) => call(supabase, 'sheelu_my_payments');

export const salonPayments = (supabase, salonId) =>
  call(supabase, 'sheelu_salon_payments', { p_salon: salonId });

/* ----------------------------------------------------------- notifications */

export const myNotifications = (supabase) => call(supabase, 'sheelu_my_notifications');

export const markNotificationsRead = (supabase, id = null) =>
  call(supabase, 'sheelu_mark_notifications_read', { p_id: id });

export const bookingMessages = (supabase, bookingId) =>
  call(supabase, 'sheelu_booking_messages', { p_booking: bookingId });

export const sendBookingMessage = (supabase, bookingId, body, channel = 'in_app') =>
  call(supabase, 'sheelu_send_booking_message', {
    p_booking: bookingId,
    p_body: body,
    p_channel: channel,
  });

/* ----------------------------------------------------------------- support */

export const logError = (supabase, { category, message, detail, path, source = 'app' }) =>
  call(supabase, 'sheelu_log_error', {
    p_category: category,
    p_message: message,
    p_detail: detail || null,
    p_path: path || null,
    p_source: source,
  });

export const listErrors = (supabase, status = null) =>
  call(supabase, 'sheelu_list_errors', { p_status: status });

export const resolveError = (supabase, id, status, notes) =>
  call(supabase, 'sheelu_resolve_error', { p_id: id, p_status: status, p_notes: notes || null });

export const createTicket = (supabase, payload) =>
  call(supabase, 'sheelu_create_ticket', {
    p_category: payload.category,
    p_subject: payload.subject,
    p_message: payload.message,
    p_booking: payload.bookingId || null,
    p_salon: payload.salonId || null,
  });

export const myTickets = (supabase) => call(supabase, 'sheelu_my_tickets');

export const listTickets = (supabase, status = null) =>
  call(supabase, 'sheelu_list_tickets', { p_status: status });

export const updateTicket = (supabase, id, patch = {}) =>
  call(supabase, 'sheelu_update_ticket', {
    p_id: id,
    p_status: patch.status || null,
    p_notes: patch.notes ?? null,
    p_priority: patch.priority || null,
  });

/* ------------------------------------------------------------------- owner */

export const ownerSalon = (supabase, salonId) =>
  call(supabase, 'sheelu_owner_salon', { p_salon: salonId });

export const ownerUpdateSalon = (supabase, salonId, patch) =>
  call(supabase, 'sheelu_owner_update_salon', { p_salon: salonId, p_patch: patch });

export const ownerUpsertService = (supabase, salonId, service) =>
  call(supabase, 'sheelu_owner_upsert_service', {
    p_salon: salonId,
    p_id: service.id || null,
    p_name: service.name,
    p_name_hi: service.nameHi || null,
    p_price: Number(service.price) || 0,
    p_duration: Number(service.duration) || 30,
    p_description: service.description || null,
    p_active: service.active !== false,
    p_sort: Number(service.sortOrder) || 100,
  });

export const ownerDeleteService = (supabase, salonId, id) =>
  call(supabase, 'sheelu_owner_delete_service', { p_salon: salonId, p_id: id });

export const ownerSetHours = (supabase, salonId, hours) =>
  call(supabase, 'sheelu_owner_set_hours', { p_salon: salonId, p_hours: hours });

export const ownerToggleHoliday = (supabase, salonId, date, reason = null) =>
  call(supabase, 'sheelu_owner_toggle_holiday', {
    p_salon: salonId,
    p_date: date,
    p_reason: reason,
  });

export const registerOwner = (supabase, payload) =>
  call(supabase, 'sheelu_register_owner', {
    p_salon_name: payload.salonName,
    p_owner_name: payload.ownerName || null,
    p_phone: payload.phone || null,
    p_city: payload.city || null,
    p_whatsapp: payload.whatsapp || null,
  });

/* ------------------------------------------------------------- super admin */

export const adminOverview = (supabase) => call(supabase, 'sheelu_admin_overview');
export const adminUsers = (supabase) => call(supabase, 'sheelu_admin_users');
export const adminSetRole = (supabase, userId, role) =>
  call(supabase, 'sheelu_admin_set_role', { p_user: userId, p_role: role });
export const adminSetStatus = (supabase, userId, status) =>
  call(supabase, 'sheelu_admin_set_status', { p_user: userId, p_status: status });
export const adminSalons = (supabase) => call(supabase, 'sheelu_admin_salons');
export const adminSetSalonActive = (supabase, salonId, active) =>
  call(supabase, 'sheelu_admin_set_salon_active', { p_salon: salonId, p_active: active });
export const adminAssignBackup = (supabase, salonId, email) =>
  call(supabase, 'sheelu_admin_assign_backup', { p_salon: salonId, p_email: email });
export const adminRemoveBackup = (supabase, salonId, userId) =>
  call(supabase, 'sheelu_admin_remove_backup', { p_salon: salonId, p_user: userId });
export const adminBookings = (supabase, limit = 200) =>
  call(supabase, 'sheelu_admin_bookings', { p_limit: limit });
export const adminPayments = (supabase) => call(supabase, 'sheelu_admin_payments');
export const adminAudit = (supabase, limit = 100) =>
  call(supabase, 'sheelu_admin_audit', { p_limit: limit });

/* ------------------------------------------------------- human error text */

const ERROR_TEXT = {
  AUTH_REQUIRED: 'Please sign in to continue.',
  ACCOUNT_SUSPENDED: 'This account is suspended. Contact support.',
  SALON_NOT_FOUND: 'That salon could not be found.',
  SALON_INACTIVE: 'This salon is not accepting bookings right now.',
  SERVICES_REQUIRED: 'Select at least one service.',
  SLOT_UNAVAILABLE: 'That time slot is no longer available. Pick another time.',
  ONLINE_PAYMENT_UNAVAILABLE: 'This salon does not accept online payment yet.',
  FORBIDDEN: 'You do not have permission to do that.',
  BOOKING_NOT_FOUND: 'That booking could not be found.',
  INVALID_STATUS: 'That status is not allowed.',
  CANNOT_CANCEL: 'This booking can no longer be cancelled.',
  PAYMENT_NOT_FOUND: 'That payment could not be found.',
  MESSAGE_REQUIRED: 'Write a message first.',
  FIELDS_REQUIRED: 'Please fill in every required field.',
  NAME_REQUIRED: 'A service name is required.',
  INVALID_PRICE: 'Enter a valid price.',
  SALON_NAME_REQUIRED: 'Enter your salon name.',
  ALREADY_OWNER: 'This account already manages a salon.',
  USER_NOT_FOUND: 'No account exists with that email.',
  INVALID_ROLE: 'That role is not allowed.',
  CANNOT_DEMOTE_SELF: 'You cannot remove your own Super Admin role.',
  CANNOT_SUSPEND_SELF: 'You cannot suspend your own account.',
  SUPER_ADMIN_EXISTS: 'A Super Admin already exists.',
  OWNER_REQUIRED: 'Only a salon owner can claim platform ownership.',
  TICKET_NOT_FOUND: 'That support ticket could not be found.',
};

export function friendlyError(error) {
  if (!error) return 'Something went wrong.';
  const raw = String(error.message || error.error_description || error);
  for (const [code, text] of Object.entries(ERROR_TEXT)) {
    if (raw.includes(code)) return text;
  }
  if (/invalid login credentials/i.test(raw)) return 'Wrong email or password.';
  if (/already registered|already exists/i.test(raw)) return 'That email already has an account.';
  if (/rate limit|too many/i.test(raw)) return 'Too many attempts. Try again in a minute.';
  if (/row-level security|permission denied/i.test(raw)) return 'You do not have permission to do that.';
  if (/could not find the function|schema cache|does not exist/i.test(raw)) {
    return 'The database update is not applied yet. Run supabase/schema.sql from Setup → Database.';
  }
  return raw;
}
