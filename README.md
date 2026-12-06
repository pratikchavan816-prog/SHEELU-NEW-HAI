# SHEELU NEW HAIR — website, bookings & owner dashboard

Premium men's salon and barber shop website with **real Supabase authentication and
database**, English/Hindi language switch, appointment requests and an owner
dashboard. Black / dark navy / charcoal / gold theme, responsive on Android phones
and desktop.

> **Nothing is faked.** Registration, login, appointment requests, booking statuses
> and the customer/login lists in the owner dashboard are all Supabase Auth +
> Postgres. When Supabase is not configured, or the migration below has not been
> run, the app says so and shows the exact steps instead of pretending to work.

---

## 1. What is included

| Requirement | Where |
| --- | --- |
| Premium masculine black / navy / charcoal / gold theme | `src/styles.css` |
| English ⇄ हिन्दी switch (persisted) | `src/i18n.jsx`, header button |
| Customer registration + login (real Supabase Auth) | `src/pages/Register.jsx`, `src/pages/Login.jsx` |
| Services & prices (₹60 / ₹30 / ₹90 / ₹90 / ₹50 / ₹20) | `src/lib/salon.js`, `public.services` (seeded by the migration) |
| Appointment request: service + date + time | `src/pages/Booking.jsx` → `sheelu_create_booking()` |
| Owner dashboard | `src/pages/Admin.jsx` (`/admin`) |
| Customer registrations + login information | `/admin` → Customers, Login activity (`profiles`, `login_events`) |
| All appointment requests with name / service / date / time / status | `/admin` → Appointments (`public.bookings`) |
| Pending / Confirmed / Cancelled status control | `/admin` status selector → `sheelu_set_booking_status()` |
| WhatsApp messaging with configurable salon number | `/admin` → Salon settings (`salons.whatsapp`), plus per-booking WhatsApp buttons |
| Supabase for auth + database (no Netlify) | `src/lib/supabaseClient.js`, `supabase/schema.sql` |
| Free-tier friendly | Supabase Free + AppJet hosting; no paid services used |

Pages: `/` home · `/services` · `/book` · `/register` · `/login` · `/account` ·
`/admin` (owner) · `/setup` (configuration guide).

---

## 2. Configuration

The app reads its public configuration at runtime from `GET /api/config`, so the same
build works everywhere and no key is hard-coded.

### 2.1 Supabase project

1. Connect a Supabase project (Settings → Supabase) or add these variables in
   Settings → Environment variables (see `.env.example` for local development):

   | Variable | Value |
   | --- | --- |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | the **anon public** key (never the service role key) |

2. Run `supabase/schema.sql` once in that project (Supabase Dashboard → SQL Editor).

### 2.2 What the migration does (and does not do)

The connected database is the existing **slotkaro** schema, which already has
`public.salons`, `public.services` and `public.bookings`. `supabase/schema.sql` is an
**additive, idempotent** migration: it never drops a table, deletes a row or changes
an existing price, and running it twice is safe.

| Object | Change |
| --- | --- |
| `public.profiles` | **created** — one row per auth user (name, phone, `role`, `created_at`, `last_login_at`) |
| `public.login_events` | **created** — one row per real sign-in (email, user agent, time) |
| `public.bookings` | `user_id` + `notes` columns added (nullable), slot index, three-status CHECK |
| `public.salons` / `public.services` | untouched; read through RPCs, written by the owner only |
| RPCs | `sheelu_salon`, `sheelu_services`, `sheelu_booked_slots`, `sheelu_create_booking`, `sheelu_set_booking_status`, `sheelu_record_login`, `sheelu_ensure_salon`, `sheelu_set_whatsapp`, `sheelu_is_admin` |
| Triggers | sign-up → profile row, role-escalation protection |
| RLS | enabled on `profiles`, `login_events`, `bookings` with explicit policies |

All writes go through `SECURITY DEFINER` functions, so a browser can never insert a
booking with a forged price, confirm its own appointment or read another customer's
data. The booking price always comes from `public.services`.

### 2.3 Owner (admin) account — no SQL needed

The salon row cannot exist before an owner does, so the migration does not seed it:

1. Register on the website with the salon's own email.
2. Open `/admin` and press **Create salon & price list**.

That calls `sheelu_ensure_salon()`, which creates the salon owned by your account
plus the six services, and unlocks the dashboard. Anyone who owns a salon, or whose
profile has `role = 'admin'`, is an owner; every other account is a customer.
Optional manual alternative:

```sql
update public.profiles set role = 'admin' where lower(email) = 'owner@example.com';
```

### 2.4 WhatsApp salon number

**Owner dashboard → Salon settings → Salon WhatsApp number** (saved to
`salons.whatsapp` through `sheelu_set_whatsapp`, owner-only) — or the
`SALON_WHATSAPP_NUMBER` environment variable as a default. Digits only, international
format, e.g. `919876543210`. The number drives every `wa.me` link: messaging opens
WhatsApp with the appointment message pre-filled and the person taps send, so no paid
WhatsApp API is required.

### 2.5 Optional variables

| Variable | Purpose |
| --- | --- |
| `SALON_PHONE` | Click-to-call number in the footer and home page |
| `SALON_ADDRESS` | Shop address shown in the footer/contact block |
| `SALON_MAP_URL` | Google Maps link for the address |
| `SALON_WHATSAPP_NUMBER` | Default salon WhatsApp number |

---

## 3. Run locally

```bash
npm install
npm run build      # build the client into dist/
SUPABASE_URL=... SUPABASE_ANON_KEY=... npm start   # http://localhost:3000
```

`npm run dev` starts the Vite dev server (proxying `/api` to port 3000); run
`npm start` in a second terminal for `/api/config`.

Tests (no network, no Supabase project needed):

```bash
npm test
```

They cover the price list, Hindi/English dictionary coverage, WhatsApp link and
message generation, phone normalisation, status mapping, the config endpoint and the
migration contract (no duplicate tables, RLS, RPCs, three statuses).

---

## 4. How the data model works

* `salons` — the shop row: `name`, `whatsapp`, `owner_id`. Read by visitors through
  `sheelu_salon()`; the owner is the account in `owner_id`.
* `services` — the price list (`name`, `price`, `active`) for that salon, created by
  `sheelu_ensure_salon()` with the six SHEELU prices.
* `bookings` — one row per appointment request: customer name/phone, `service_id`,
  price captured from the database, `appointment_date`, `appointment_time`, `notes`,
  `user_id` (the signed-in customer) and `status` (`pending` → `confirmed` /
  `cancelled`).
* `profiles` — one row per auth user, created by the `sheelu_handle_new_user` trigger
  from the registration metadata. Holds `role`, `created_at` (registration time) and
  `last_login_at`.
* `login_events` — one row per real sign-in written by `sheelu_record_login()` after
  Supabase authenticates. This is the login information the owner sees.

RLS summary: a customer reads/updates only their own profile, reads only their own
bookings and may only cancel them; the salon owner reads every profile, login event
and booking of the salon and may set any status. `services` and the salon row are
readable by visitors, writable only by the owner.

---

## 5. Deployment

The repo includes a `Dockerfile` (Node Alpine, non-root, platform `PORT`, serves
`dist/` + `/api`). Port **3000**, variables `SUPABASE_URL` and `SUPABASE_ANON_KEY`,
then run `supabase/schema.sql` once and create the salon from `/admin` (§2.3).

---

## 6. Still needs your input

1. `supabase/schema.sql` executed once in the connected project (review link is
   prepared for you).
2. The salon row + price list, created by pressing the setup button on `/admin` with
   the owner account (§2.3).
3. The salon's real WhatsApp number (§2.4).
4. Optional: real phone/address/map values, and a logo/photos if you want them added.
