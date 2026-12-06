-- ============================================================================
-- SHEELU NEW HAIR — Supabase schema
-- Run this ONCE in: Supabase Dashboard → SQL Editor → New query → Run
-- It creates every table, security policy, trigger and the service price list.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Salon settings (key/value). WhatsApp number lives here so the owner can
--    change it from the admin dashboard without a redeploy.
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value) values ('whatsapp_number', '')
  on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('admin_emails', '')
  on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Customer / owner profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text,
  full_name     text not null default 'Customer',
  phone         text,
  role          text not null default 'customer' check (role in ('customer', 'admin')),
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);

create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_created_idx on public.profiles (created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Services and prices (seeded with the salon price list)
-- ---------------------------------------------------------------------------
create table if not exists public.services (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  name_en          text not null,
  name_hi          text not null,
  description_en   text,
  description_hi   text,
  price_inr        integer not null check (price_inr >= 0),
  duration_minutes integer not null default 30,
  sort_order       integer not null default 0,
  active           boolean not null default true
);

insert into public.services (slug, name_en, name_hi, description_en, description_hi, price_inr, duration_minutes, sort_order)
values
  ('haircut', 'Men''s Haircut', 'पुरुषों का हेयरकट',
   'Precision scissor and clipper cut, finished with a hot towel and styling.',
   'कैंची और क्लिपर से सटीक कट, गर्म तौलिया और स्टाइलिंग के साथ।', 60, 30, 1),
  ('beard-trim', 'Beard Trim', 'दाढ़ी ट्रिम',
   'Shape, line-up and trim for a clean, sharp beard line.',
   'साफ और शार्प दाढ़ी लाइन के लिए शेप, लाइन-अप और ट्रिम।', 30, 15, 2),
  ('facial', 'Men''s Facial', 'पुरुषों का फेशियल',
   'Deep cleanse, scrub and massage to refresh tired skin.',
   'थकी त्वचा को ताज़ा करने के लिए डीप क्लींज़, स्क्रब और मसाज।', 90, 40, 3),
  ('hair-spa', 'Hair Spa', 'हेयर स्पा',
   'Nourishing hair spa treatment for soft, strong and healthy hair.',
   'मुलायम, मजबूत और स्वस्थ बालों के लिए पोषणकारी हेयर स्पा।', 90, 40, 4),
  ('head-massage', 'Head Massage', 'हेड मसाज',
   'Relaxing head, neck and shoulder massage with warm oil.',
   'गर्म तेल के साथ सिर, गर्दन और कंधे की आरामदायक मसाज।', 50, 20, 5),
  ('extra-services', 'Extra Services', 'अतिरिक्त सेवाएँ',
   'Colour touch-up, shave, face wash, ear cleaning or hair wash add-ons.',
   'कलर टच-अप, शेव, फेस वॉश, कान सफ़ाई या हेयर वॉश जैसी अतिरिक्त सेवाएँ।', 20, 15, 6)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Appointment requests
-- ---------------------------------------------------------------------------
create table if not exists public.appointments (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references public.profiles (id) on delete cascade,
  customer_name    text not null,
  customer_phone   text,
  service_id       uuid references public.services (id) on delete set null,
  service_name     text not null,
  price_inr        integer not null default 0,
  appointment_date date not null,
  appointment_time time not null,
  notes            text,
  status           text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists appointments_slot_idx on public.appointments (appointment_date desc, appointment_time);
create index if not exists appointments_customer_idx on public.appointments (customer_id, created_at desc);
create index if not exists appointments_status_idx on public.appointments (status);

-- ---------------------------------------------------------------------------
-- 5. Login activity (shown to the owner in the admin dashboard)
-- ---------------------------------------------------------------------------
create table if not exists public.login_events (
  id         bigserial primary key,
  user_id    uuid references public.profiles (id) on delete cascade,
  email      text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists login_events_user_idx on public.login_events (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Helper functions
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- Creates a profile row for every new auth user and grants admin role when the
-- e-mail is listed in app_settings.admin_emails.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  admin_list text;
  assigned_role text := 'customer';
begin
  select value into admin_list from public.app_settings where key = 'admin_emails';
  if admin_list is not null and length(btrim(admin_list)) > 0 then
    if lower(new.email) = any (
      string_to_array(lower(regexp_replace(admin_list, '\s', '', 'g')), ',')
    ) then
      assigned_role := 'admin';
    end if;
  end if;

  insert into public.profiles (id, email, full_name, phone, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), 'Customer'),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    assigned_role
  )
  on conflict (id) do update set email = excluded.email;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Slot availability helper. The booking page calls this to hide taken times.
-- It is security definer on purpose: anonymous visitors only get the list of
-- taken times, never the appointment rows (which RLS keeps private).
create or replace function public.booked_slots(p_date date)
returns table (slot text)
language sql
security definer
set search_path = public
stable
as $$
  select to_char(a.appointment_time, 'HH24:MI') as slot
  from public.appointments a
  where a.appointment_date = p_date
    and a.status <> 'cancelled';
$$;

-- Records a successful sign-in. Called by the web app after login.
create or replace function public.record_login(p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  mail text;
begin
  if uid is null then
    return;
  end if;
  select email into mail from public.profiles where id = uid;
  insert into public.login_events (user_id, email, user_agent)
  values (uid, mail, left(coalesce(p_user_agent, ''), 400));
  update public.profiles set last_login_at = now() where id = uid;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists appointments_touch on public.appointments;
create trigger appointments_touch
  before update on public.appointments
  for each row execute function public.touch_updated_at();

-- Customers can edit their own profile but cannot promote themselves.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    new.role := old.role;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- ---------------------------------------------------------------------------
-- 7. Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.services      enable row level security;
alter table public.appointments  enable row level security;
alter table public.login_events  enable row level security;
alter table public.app_settings  enable row level security;

-- profiles: a customer sees/updates only their own row; the owner sees everyone.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (auth.uid() = id or public.is_admin());

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

-- services: public price list, only the owner can change it.
drop policy if exists services_read_all on public.services;
create policy services_read_all on public.services
  for select using (true);

drop policy if exists services_admin_write on public.services;
create policy services_admin_write on public.services
  for all using (public.is_admin()) with check (public.is_admin());

-- appointments: customers create/see their own, owner sees and updates all.
drop policy if exists appointments_insert_own on public.appointments;
create policy appointments_insert_own on public.appointments
  for insert with check (auth.uid() = customer_id);

drop policy if exists appointments_select_own_or_admin on public.appointments;
create policy appointments_select_own_or_admin on public.appointments
  for select using (auth.uid() = customer_id or public.is_admin());

drop policy if exists appointments_update_admin on public.appointments;
create policy appointments_update_admin on public.appointments
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists appointments_cancel_own on public.appointments;
create policy appointments_cancel_own on public.appointments
  for update
  using (auth.uid() = customer_id and status = 'pending')
  with check (auth.uid() = customer_id and status in ('pending', 'cancelled'));

-- login events: owner reads all, the app records the signed-in customer's own.
drop policy if exists login_events_admin_read on public.login_events;
create policy login_events_admin_read on public.login_events
  for select using (public.is_admin());

drop policy if exists login_events_insert_own on public.login_events;
create policy login_events_insert_own on public.login_events
  for insert with check (auth.uid() = user_id);

-- settings: readable (WhatsApp number is public info), only the owner can write.
drop policy if exists settings_read_all on public.app_settings;
create policy settings_read_all on public.app_settings
  for select using (true);

drop policy if exists settings_admin_write on public.app_settings;
create policy settings_admin_write on public.app_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.services, public.app_settings to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.appointments to authenticated;
grant select, insert on public.login_events to authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.record_login(text) to authenticated;
grant execute on function public.booked_slots(date) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. OWNER BOOTSTRAP — do this after registering the salon owner account
-- ---------------------------------------------------------------------------
-- 1) Register the owner account on the website (e.g. owner@sheelunewhair.com).
-- 2) Put that e-mail in the setting below (comma-separate several owners):
--
--    update public.app_settings
--       set value = 'owner@sheelunewhair.com', updated_at = now()
--     where key = 'admin_emails';
--
-- 3) Promote the account that already exists:
--
--    update public.profiles
--       set role = 'admin'
--     where lower(email) = 'owner@sheelunewhair.com';
--
-- 4) Set the salon WhatsApp number in international format (no + or spaces):
--
--    update public.app_settings
--       set value = '919876543210', updated_at = now()
--     where key = 'whatsapp_number';
--
-- The same values can be edited later from Admin → Settings inside the website.
-- ============================================================================
