# SHEELU NEW HAIR — website, bookings & owner dashboard

Premium men's salon and barber shop website with **real Supabase authentication and
database**, English/Hindi language switch, appointment requests and an owner
dashboard. Black / dark navy / charcoal / gold theme, responsive on Android phones
and desktop.

> **Nothing is faked.** Registration, login, appointments, booking statuses and the
> customer/login lists in the owner dashboard are all Supabase Auth + Postgres.
> When Supabase is not configured, the app says so and shows the exact steps instead
> of pretending to work.

---

## 1. What is included

| Requirement | Where |
| --- | --- |
| Premium masculine black / navy / charcoal / gold theme | `src/styles.css` |
| English ⇄ हिन्दी switch (persisted) | `src/i18n.jsx`, header button |
| Customer registration + login (real Supabase Auth) | `src/pages/Register.jsx`, `src/pages/Login.jsx` |
| Services & prices (₹60 / ₹30 / ₹90 / ₹90 / ₹50 / ₹20) | `src/lib/salon.js`, `supabase/schema.sql` (seeded) |
| Appointment request: service + date + time | `src/pages/Booking.jsx` |
| Owner dashboard | `src/pages/Admin.jsx` (`/admin`) |
| Customer registrations + login information | `/admin` → Customers & logins, Login activity |
| All bookings with name / service / date / time / status | `/admin` → Appointment requests |
| Pending / Confirmed / Cancelled status control | `/admin` status selector (RLS-protected) |
| WhatsApp messaging with configurable salon number | `/admin` → Salon settings, plus per-booking WhatsApp buttons |
| Supabase for auth + database (no Netlify) | `src/lib/supabaseClient.js`, `supabase/schema.sql` |
| Free-tier friendly | Supabase Free + AppJet hosting; no paid services used |

Pages: `/` home · `/services` · `/book` · `/register` · `/login` · `/account` ·
`/admin` (owner only) · `/setup` (configuration guide).

---

## 2. Configuration (required before login/booking go live)

The app reads its public configuration at runtime from `GET /api/config`, so the
same build works everywhere and no key is hard-coded.

### 2.1 Supabase project

1. Create a free project at <https://supabase.com>.
2. **Project Settings → API**: copy the **Project URL** and the **anon public key**.
3. Add them as environment variables of this app (Settings → Environment variables,
   or a local `.env` for development — see `.env.example`):

   | Variable | Value |
   | --- | --- |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | the **anon public** key (never the service role key) |

4. **SQL Editor → New query**: paste all of `supabase/schema.sql` and run it.
   It creates `profiles`, `services` (with the six prices), `appointments`,
   `login_events`, `app_settings`, all Row Level Security policies, the
   sign-up → profile trigger and the `booked_slots` / `record_login` functions.

### 2.2 Owner (admin) account

The first person who registers becomes a **customer**. To make an account the owner:

1. Register normally in the app (for example with the salon's own email), then
2. In Supabase SQL Editor run:

   ```sql
   update public.profiles set role = 'admin' where email = 'owner@example.com';
   ```

Alternatively set the owner email(s) **before** registration in
`public.app_settings` (`key = 'admin_emails'`, `value = 'owner@example.com'`), and
the sign-up trigger assigns the admin role automatically. The owner dashboard lives
at `/admin` and is protected by role checks in the UI **and** by RLS in the database.

### 2.3 WhatsApp salon number

Two ways, both real:

* **Owner dashboard → Salon settings → Salon WhatsApp number** — saved to the
  `app_settings` table (`whatsapp_number`) and used immediately. Preferred.
* Or the `SALON_WHATSAPP_NUMBER` environment variable as a default
  (international format, digits only, e.g. `919876543210`).

The number drives every `wa.me` link. Messaging opens WhatsApp with the appointment
message pre-filled for the customer/owner to send — there is no paid WhatsApp API,
so delivery is done by the person tapping send (free tier friendly).

### 2.4 Optional variables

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
message generation, phone normalisation, status mapping, the config endpoint and
the presence of every table/RLS policy/status constraint in `supabase/schema.sql`.

---

## 4. How the data model works

* `profiles` — one row per auth user, created by the `on_auth_user_created` trigger
  from the registration metadata (name + phone). Holds `role` (`customer`/`admin`),
  `created_at` (registration time) and `last_login_at`.
* `login_events` — one row per real sign-in, written by the `record_login()` RPC from
  the browser after Supabase authenticates. This is the "login information" the
  owner sees (time + email + user agent). Sign-in times are also stored on
  `profiles.last_login_at`.
* `appointments` — one row per request: customer name/phone, service, price, date,
  time, notes and `status` (`pending` → `confirmed` / `cancelled`).
* `app_settings` — salon-wide settings (`whatsapp_number`, `admin_emails`).

RLS summary: a customer can read/update only their own profile, read/create their
own appointments and cancel (never confirm) them; admins can read every profile,
every appointment and every login event and can change any status. `services` and
`app_settings` are readable by everyone and writable by admins only.

---

## 5. Deployment

The repo includes a `Dockerfile` (Node Alpine, non-root, `PORT` from the platform,
serves `dist/` + `/api`). Set the deployment port to **3000**, add
`SUPABASE_URL` and `SUPABASE_ANON_KEY` to the app environment, deploy, then register
the owner account and promote it to `admin` as described in §2.2.

---

## 6. Still needs your input

1. `SUPABASE_URL` + `SUPABASE_ANON_KEY` in the app environment (see §2.1).
2. `supabase/schema.sql` executed once in that Supabase project.
3. The salon's real WhatsApp number (dashboard setting or env var).
4. The owner account promoted to `role = 'admin'` (§2.2).
5. Optional: real phone/address/map values, and a logo/photos if you want them added.
