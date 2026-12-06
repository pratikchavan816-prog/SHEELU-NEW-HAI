export const SALON = {
  name: 'SHEELU NEW HAIR',
  tagline: "Premium Men's Salon & Barber Shop",
  hours: [
    { day: 'mon', open: '10:00', close: '21:00' },
    { day: 'tue', open: '10:00', close: '21:00' },
    { day: 'wed', open: '10:00', close: '21:00' },
    { day: 'thu', open: '10:00', close: '21:00' },
    { day: 'fri', open: '10:00', close: '21:00' },
    { day: 'sat', open: '10:00', close: '22:00' },
    { day: 'sun', open: '10:00', close: '22:00' },
  ],
};

/**
 * Canonical price list. These rows are seeded into Supabase (supabase/schema.sql)
 * and are used as the marketing/price source when the database is not connected yet.
 */
export const FALLBACK_SERVICES = [
  {
    slug: 'haircut',
    name_en: "Men's Haircut",
    name_hi: 'पुरुषों का हेयरकट',
    description_en: 'Precision scissor and clipper cut, finished with a hot towel and styling.',
    description_hi: 'कैंची और क्लिपर से सटीक कट, गर्म तौलिया और स्टाइलिंग के साथ।',
    price_inr: 60,
    duration_minutes: 30,
    sort_order: 1,
  },
  {
    slug: 'beard-trim',
    name_en: 'Beard Trim',
    name_hi: 'दाढ़ी ट्रिम',
    description_en: 'Shape, line-up and trim for a clean, sharp beard line.',
    description_hi: 'साफ और शार्प दाढ़ी लाइन के लिए शेप, लाइन-अप और ट्रिम।',
    price_inr: 30,
    duration_minutes: 15,
    sort_order: 2,
  },
  {
    slug: 'facial',
    name_en: "Men's Facial",
    name_hi: 'पुरुषों का फेशियल',
    description_en: 'Deep cleanse, scrub and massage to refresh tired skin.',
    description_hi: 'थकी त्वचा को ताज़ा करने के लिए डीप क्लींज़, स्क्रब और मसाज।',
    price_inr: 90,
    duration_minutes: 40,
    sort_order: 3,
  },
  {
    slug: 'hair-spa',
    name_en: 'Hair Spa',
    name_hi: 'हेयर स्पा',
    description_en: 'Nourishing hair spa treatment for soft, strong and healthy hair.',
    description_hi: 'मुलायम, मजबूत और स्वस्थ बालों के लिए पोषणकारी हेयर स्पा।',
    price_inr: 90,
    duration_minutes: 40,
    sort_order: 4,
  },
  {
    slug: 'head-massage',
    name_en: 'Head Massage',
    name_hi: 'हेड मसाज',
    description_en: 'Relaxing head, neck and shoulder massage with warm oil.',
    description_hi: 'गर्म तेल के साथ सिर, गर्दन और कंधे की आरामदायक मसाज।',
    price_inr: 50,
    duration_minutes: 20,
    sort_order: 5,
  },
  {
    slug: 'extra-services',
    name_en: 'Extra Services',
    name_hi: 'अतिरिक्त सेवाएँ',
    description_en: 'Colour touch-up, shave, face wash, ear cleaning or hair wash add-ons.',
    description_hi: 'कलर टच-अप, शेव, फेस वॉश, कान सफ़ाई या हेयर वॉश जैसी अतिरिक्त सेवाएँ।',
    price_inr: 20,
    duration_minutes: 15,
    sort_order: 6,
  },
];

/**
 * Other names the live public.services rows use for the six services above.
 *
 * The connected project already contained slotkaro rows ("Men Haircut",
 * "Beard Cutting", "Facial"), so a live row is matched through these aliases and
 * the SHEELU name and price are shown. Names are compared with every
 * non-alphanumeric character removed and lower-cased, so "Men's Haircut" and
 * "Men Haircut" both resolve to the same service.
 */
export const SERVICE_ALIASES = {
  haircut: ["men's haircut", 'men haircut', 'mens haircut'],
  'beard-trim': ['beard trim', 'beard cutting'],
  facial: ["men's facial", 'men facial', 'facial'],
  'hair-spa': ['hair spa'],
  'head-massage': ['head massage'],
  'extra-services': ['extra services', 'extra service'],
};

export const TIME_SLOTS = (() => {
  const slots = [];
  for (let minutes = 10 * 60; minutes <= 20 * 60 + 30; minutes += 30) {
    const h = String(Math.floor(minutes / 60)).padStart(2, '0');
    const m = String(minutes % 60).padStart(2, '0');
    slots.push(`${h}:${m}`);
  }
  return slots;
})();

export function formatINR(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '₹0';
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function normalizePhone(raw) {
  return String(raw || '').replace(/[^\d]/g, '');
}

/** Builds a wa.me deep link, or null when the salon number is not configured. */
export function whatsappLink(number, message) {
  const digits = normalizePhone(number);
  if (!digits) return null;
  const text = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${text}`;
}

export function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
}

export function maxBookingISO(daysAhead = 60) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10);
}

export function formatDate(dateStr, lang = 'en') {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(timeStr, lang = 'en') {
  if (!timeStr) return '';
  const [hRaw, mRaw = '00'] = String(timeStr).split(':');
  const h = Number(hRaw);
  if (!Number.isFinite(h)) return timeStr;
  const suffix = h >= 12 ? (lang === 'hi' ? 'शाम' : 'PM') : lang === 'hi' ? 'सुबह' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mRaw.slice(0, 2)} ${suffix}`;
}

export function formatDateTime(value, lang = 'en') {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function serviceName(service, lang = 'en') {
  if (!service) return '';
  return lang === 'hi' ? service.name_hi || service.name_en : service.name_en;
}

export function serviceDescription(service, lang = 'en') {
  if (!service) return '';
  return lang === 'hi' ? service.description_hi || service.description_en : service.description_en;
}

export function statusKey(status) {
  const value = String(status || '').toLowerCase();
  return value === 'confirmed' || value === 'cancelled' ? value : 'pending';
}

/** Translation key for a booking status label. */
export function statusLabelKey(status) {
  return `status.${statusKey(status)}`;
}

/** Message body sent to the salon (or to a customer from the admin dashboard). */
export function buildBookingMessage({ t, lang, booking, salonName = SALON.name }) {
  const lines = [
    `${salonName} — ${t('wa.heading')}`,
    '',
    `${t('wa.name')}: ${booking.customer_name}`,
    `${t('wa.service')}: ${booking.service_name}`,
    `${t('wa.date')}: ${formatDate(booking.appointment_date, lang)}`,
    `${t('wa.time')}: ${formatTime(booking.appointment_time, lang)}`,
    `${t('wa.price')}: ${formatINR(booking.price_inr)}`,
  ];
  if (booking.status) lines.push(`${t('wa.status')}: ${t(statusLabelKey(booking.status))}`);
  if (booking.id) lines.push(`${t('wa.reference')}: ${String(booking.id).slice(0, 8).toUpperCase()}`);
  if (booking.notes) lines.push(`${t('wa.notes')}: ${booking.notes}`);
  return lines.join('\n');
}

export function shortRef(id) {
  return String(id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
}
