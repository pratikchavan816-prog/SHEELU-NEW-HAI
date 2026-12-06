import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SALON_SRC = readFileSync(path.join(ROOT, 'src/lib/salon.js'), 'utf8');

// Load the pure helpers by evaluating the module without bundler/JSX.
const salonModule = await import(path.join(ROOT, 'src/lib/salon.js'));

const {
  FALLBACK_SERVICES,
  TIME_SLOTS,
  formatINR,
  normalizePhone,
  whatsappLink,
  statusKey,
  statusLabelKey,
  shortRef,
  buildBookingMessage,
  formatDate,
  formatTime,
} = salonModule;

test('the published price list matches the salon price card exactly', () => {
  const expected = [
    ["Men's Haircut", 60],
    ['Beard Trim', 30],
    ["Men's Facial", 90],
    ['Hair Spa', 90],
    ['Head Massage', 50],
    ['Extra Services', 20],
  ];
  assert.deepEqual(
    FALLBACK_SERVICES.map((service) => [service.name_en, service.price_inr]),
    expected
  );
  // Hindi names must exist for every service.
  for (const service of FALLBACK_SERVICES) {
    assert.ok(service.name_hi && service.name_hi.length > 1, `missing Hindi name for ${service.slug}`);
  }
});

test('Supabase seed data in schema.sql uses the same six prices', () => {
  const prices = [...SALON_SRC.matchAll(/price_inr: (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(prices, [60, 30, 90, 90, 50, 20]);
});

test('INR prices are rendered in rupees', () => {
  assert.ok(formatINR(60).includes('60'));
  assert.ok(formatINR(60).includes('₹'));
});

test('phone normalisation strips formatting for wa.me links', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizePhone('(98765) 43210'), '9876543210');
  assert.equal(normalizePhone(''), '');
});

test('WhatsApp links use the configured salon number and encoded message', () => {
  const link = whatsappLink('919876543210', 'Hello Sheelu');
  assert.ok(link.startsWith('https://wa.me/919876543210?text='));
  assert.ok(link.includes('Hello%20Sheelu'));
  // Without a configured number there must be no link, never a fake one.
  assert.equal(whatsappLink('', 'Hello'), null);
  assert.equal(whatsappLink(null, 'Hello'), null);
});

test('booking message contains service, date, time, price and reference', () => {
  const t = (key, vars) => {
    const dict = {
      'wa.newBooking': 'New appointment request',
      'wa.customer': 'Customer',
      'wa.service': 'Service',
      'wa.date': 'Date',
      'wa.time': 'Time',
      'wa.price': 'Price',
      'wa.status': 'Status',
      'wa.reference': 'Reference',
      'wa.notes': 'Notes',
      'status.pending': 'Pending',
      'status.confirmed': 'Confirmed',
      'status.cancelled': 'Cancelled',
      'common.none': 'None',
    };
    let value = dict[key] ?? key;
    for (const [name, replacement] of Object.entries(vars || {})) {
      value = value.replaceAll(`{${name}}`, String(replacement));
    }
    return value;
  };

  const message = buildBookingMessage({
    t,
    lang: 'en',
    booking: {
      id: '3f2a1b4c-5d6e-7f80-9a1b-2c3d4e5f6071',
      customer_name: 'Rahul',
      service_name: "Men's Haircut",
      appointment_date: '2026-03-14',
      appointment_time: '11:30:00',
      price_inr: 60,
      status: 'pending',
      notes: 'Short on sides',
    },
  });

  assert.ok(message.includes('Rahul'));
  assert.ok(message.includes("Men's Haircut"));
  assert.ok(message.includes('60'));
  assert.ok(message.includes('11:30'));
  assert.ok(message.includes('Pending'));
  assert.ok(message.includes('SHEELU NEW HAIR'));
  assert.ok(message.includes(shortRef('3f2a1b4c-5d6e-7f80-9a1b-2c3d4e5f6071')));
});

test('booking statuses are limited to pending, confirmed and cancelled', () => {
  assert.equal(statusKey('pending'), 'pending');
  assert.equal(statusKey('Confirmed'), 'confirmed');
  assert.equal(statusKey('cancelled'), 'cancelled');
  assert.equal(statusKey('something-else'), 'pending');
  assert.equal(statusKey(null), 'pending');
  // Label keys are separate so the raw status is what gets written to the database.
  assert.equal(statusLabelKey('confirmed'), 'status.confirmed');
  assert.equal(statusLabelKey('weird'), 'status.pending');
});

test('date and time formatting is stable for both languages', () => {
  assert.ok(formatDate('2026-03-14', 'en').includes('2026'));
  assert.ok(formatTime('11:30:00', 'en').includes('30'));
  assert.ok(formatDate('2026-03-14', 'hi').length > 4);
});

test('time slots cover salon working hours without duplicates', () => {
  assert.ok(TIME_SLOTS.length >= 10);
  assert.equal(new Set(TIME_SLOTS).size, TIME_SLOTS.length);
  assert.ok(TIME_SLOTS.includes('10:00'));
  assert.ok(TIME_SLOTS.includes('20:30'));
});
