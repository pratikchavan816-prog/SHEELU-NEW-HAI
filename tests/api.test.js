import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPriceList } from '../src/lib/api.js';

const SHEELU_PRICES = [
  ["Men's Haircut", 60],
  ['Beard Trim', 30],
  ["Men's Facial", 90],
  ['Hair Spa', 90],
  ['Head Massage', 50],
  ['Extra Services', 20],
];

// Shape of the live public.services rows in the connected Supabase project: the
// previous app stored "Men Haircut" / "Beard Cutting" / "Facial" / "Women Haircut".
const LIVE_ROWS = [
  { id: 's1', name: 'Men Haircut', price: 60, active: true },
  { id: 's2', name: 'Women Haircut', price: 80, active: true },
  { id: 's3', name: 'Beard Cutting', price: 30, active: true },
  { id: 's4', name: 'Facial', price: 90, active: true },
  { id: 's5', name: 'Hair Spa', price: 90, active: true },
  { id: 's6', name: 'Head Massage', price: 50, active: true },
  { id: 's7', name: 'Extra Services', price: 20, active: true },
];

test('live legacy rows map to the six published SHEELU services', () => {
  const published = mapPriceList(LIVE_ROWS).filter((service) => service.published);
  assert.deepEqual(
    published.map((service) => [service.name_en, service.price_inr]),
    SHEELU_PRICES
  );
  assert.ok(published.every((service) => service.inDb && service.active && service.dbId));
});

test('a leftover service from the previous app is not offered on the site', () => {
  const list = mapPriceList(LIVE_ROWS);
  const women = list.find((service) => service.name_en === 'Women Haircut');
  assert.equal(women.published, false);
  assert.equal(list.filter((service) => service.published).length, 6);
});

test('without a database the six prices are published but not bookable', () => {
  const list = mapPriceList([]);
  assert.deepEqual(
    list.filter((service) => service.published).map((service) => [service.name_en, service.price_inr]),
    SHEELU_PRICES
  );
  assert.ok(list.every((service) => service.published && !service.inDb && !service.active));
});

test('an exact SHEELU name wins over a legacy alias row', () => {
  const list = mapPriceList([
    { id: 'a', name: 'Men Haircut', price: 60, active: true },
    { id: 'b', name: "Men's Haircut", price: 65, active: true },
  ]);
  const haircut = list.find((service) => service.slug === 'haircut');
  assert.equal(haircut.dbId, 'b');
  assert.equal(haircut.price_inr, 65);
});
