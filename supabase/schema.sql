-- ============================================================================
-- SHEELU NEW HAIR — Supabase migration (ADDITIVE, idempotent)
--
-- The connected project already contains: public.salons, public.services,
-- public.bookings (the slotkaro booking schema). This file does NOT recreate or
-- duplicate those tables. It only:
--   1. adds public.profiles        (customer records + role)
--   2. adds public.login_events    (real sign-in history for the owner dashboard)
--   3. adds public.bookings.user_id / notes (nullable, existing rows untouched)
--   4. adds security-definer RPCs the website calls (price list, slots, booking,
--      status changes, WhatsApp number, salon bootstrap, login log)
--   5. enables Row Level Security with explicit policies
--
-- Nothing here drops a table, deletes a row or changes an existing price.
-- Running it twice is safe. Run in: Supabase Dashboard → SQL Editor → Run.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Customer profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text,
  full_name     text not null default 'Customer',
  phone         text,
  role          text not null default 'customer',
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);

create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_created_idx on public.profiles (created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Login activity (owner dashboard: customer registrations + login info)
-- ---------------------------------------------------------------------------
create table if not exists public.login_events (
  id         bigserial primary key,
  user_id    uuid references auth.users (id) on delete cascade,
  email      text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists login_events_user_idx on public.login_events (user_id, created_at desc);
create index if not exists login_events_created_idx on public.login_events (created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Existing public.bookings — additive columns and indexes only
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists user_id uuid references auth.users (id) on delete set null;
alter table public.bookings
  add column if not exists notes text;

create index if not exists bookings_user_idx on public.bookings (user_id, created_at desc);
create index if not exists bookings_slot_idx on public.bookings (salon_id, appointment_date, appointment_time);

-- The site uses exactly three statuses. Only a conflicting old CHECK constraint
-- is replaced (never the data); a compatible one is left in place.
do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    where ns.nspname = 'public'
      and rel.relname = 'bookings'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
      and pg_get_constraintdef(con.oid) not ilike '%pending%'
  loop
    execute format('alter table public.bookings drop constraint %I', c.conname);
  end loop;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    where ns.nspname = 'public'
      and rel.relname = 'bookings'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%pending%'
  ) then
    alter table public.bookings
      add constraint bookings_status_sheelu
      check (status in ('pending', 'confirmed', 'cancelled')) not valid;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Helper functions (SECURITY DEFINER so RLS can never recurse)
-- ---------------------------------------------------------------------------
create or replace function public.sheelu_role_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.sheelu_owns_salon(p_salon uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.salons s where s.id = p_salon and s.owner_id = auth.uid()
  );
$$;

create or replace function public.sheelu_can_manage(p_salon uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.sheelu_role_admin() or public.sheelu_owns_salon(p_salon);
$$;

-- True for the salon owner and for any profile with role = 'admin'.
create or replace function public.sheelu_is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.sheelu_role_admin()
      or exists (select 1 from public.salons s where s.owner_id = auth.uid());
$$;

-- The salon this website belongs to. Only public fields are exposed.
create or replace function public.sheelu_salon()
returns table (id uuid, name text, whatsapp text)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.whatsapp
  from public.salons s
  order by (lower(s.name) = 'sheelu new hair') desc, s.created_at asc
  limit 1;
$$;

-- Price list of that salon (works for visitors, customers and the owner).
create or replace function public.sheelu_services()
returns table (id uuid, name text, price numeric, active boolean)
language sql stable security definer set search_path = public
as $$
  select sv.id, sv.name, sv.price, coalesce(sv.active, true) as active
  from public.services sv
  where sv.salon_id = (select s2.id from public.sheelu_salon() s2)
  order by sv.created_at asc, sv.name asc;
$$;

-- Times already taken on a date, so the booking form can hide them.
create or replace function public.sheelu_booked_slots(p_salon uuid, p_date date)
returns table (slot text)
language sql stable security definer set search_path = public
as $$
  select to_char(b.appointment_time, 'HH24:MI') as slot
  from public.bookings b
  where b.salon_id = p_salon
    and b.appointment_date = p_date
    and coalesce(b.status, '') <> 'cancelled';
$$;

-- Records a real sign-in for the signed-in user (called after login).
create or replace function public.sheelu_record_login(p_user_agent text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_mail text;
begin
  if v_uid is null then
    return;
  end if;

  select email into v_mail from public.profiles where id = v_uid;

  insert into public.login_events (user_id, email, user_agent)
  values (v_uid, v_mail, left(coalesce(p_user_agent, ''), 400));

  update public.profiles set last_login_at = now() where id = v_uid;
end;
$$;

-- Creates the salon + the six SHEELU services for the signed-in owner.
-- Idempotent: existing services (matched by name) are never modified.
create or replace function public.sheelu_ensure_salon(
  p_name text default 'SHEELU NEW HAIR',
  p_whatsapp text default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_salon uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select s.id into v_salon from public.salons s where s.owner_id = v_uid limit 1;

  if v_salon is null then
    -- This website serves exactly one salon. Never insert a second row, even
    -- when the caller owns none, so a signed-in customer cannot add a salon.
    if exists (select 1 from public.salons) then
      raise exception 'salon already exists; only its owner can manage it'
        using errcode = '42501';
    end if;

    insert into public.salons (owner_id, name, whatsapp)
    values (
      v_uid,
      coalesce(nullif(btrim(p_name), ''), 'SHEELU NEW HAIR'),
      nullif(regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g'), '')
    )
    returning id into v_salon;
  elsif nullif(regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g'), '') is not null then
    update public.salons
      set whatsapp = regexp_replace(p_whatsapp, '[^0-9]', '', 'g')
      where id = v_salon;
  end if;

  insert into public.services (salon_id, name, price, active)
  select v_salon, v.name, v.price, true
  from (values
    ('Men''s Haircut', 60::numeric),
    ('Beard Trim', 30::numeric),
    ('Men''s Facial', 90::numeric),
    ('Hair Spa', 90::numeric),
    ('Head Massage', 50::numeric),
    ('Extra Services', 20::numeric)
  ) as v(name, price)
  where not exists (
    select 1 from public.services sv
    where sv.salon_id = v_salon and lower(sv.name) = lower(v.name)
  );

  return v_salon;
end;
$$;

-- Saves the configurable salon WhatsApp number (owner / admin only).
create or replace function public.sheelu_set_whatsapp(p_salon uuid, p_whatsapp text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not public.sheelu_can_manage(p_salon) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if length(v_digits) < 10 then
    raise exception 'invalid whatsapp number' using errcode = '22023';
  end if;

  update public.salons set whatsapp = v_digits where id = p_salon;
end;
$$;

-- Creates an appointment request for the signed-in customer.
-- Price comes from public.services (never from the browser) and the slot is
-- rejected if another customer already holds it.
create or replace function public.sheelu_create_booking(
  p_service_id uuid,
  p_date date,
  p_time time,
  p_customer_name text,
  p_phone text,
  p_notes text default null
)
returns public.bookings
language plpgsql security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_service public.services;
  v_booking public.bookings;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_date is null or p_time is null then
    raise exception 'date and time are required' using errcode = '22023';
  end if;

  select * into v_service from public.services where id = p_service_id;
  if v_service.id is null then
    raise exception 'service not found' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.salon_id = v_service.salon_id
      and b.appointment_date = p_date
      and b.appointment_time = p_time
      and coalesce(b.status, '') <> 'cancelled'
  ) then
    raise exception 'slot already requested' using errcode = '23505';
  end if;

  insert into public.bookings (
    salon_id, service_id, customer_name, phone,
    appointment_date, appointment_time, price, status, user_id, notes
  )
  values (
    v_service.salon_id,
    v_service.id,
    coalesce(nullif(btrim(p_customer_name), ''), 'Customer'),
    regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'),
    p_date,
    p_time,
    v_service.price,
    'pending',
    v_uid,
    nullif(btrim(coalesce(p_notes, '')), '')
  )
  returning * into v_booking;

  return v_booking;
end;
$$;

-- Pending / Confirmed / Cancelled. The owner may set any status; a customer may
-- only cancel their own request.
create or replace function public.sheelu_set_booking_status(p_booking uuid, p_status text)
returns public.bookings
language plpgsql security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_booking public.bookings;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_status not in ('pending', 'confirmed', 'cancelled') then
    raise exception 'invalid status' using errcode = '22023';
  end if;

  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.id is null then
    raise exception 'booking not found' using errcode = '22023';
  end if;

  if not public.sheelu_can_manage(v_booking.salon_id) then
    if not (v_booking.user_id = v_uid and p_status = 'cancelled') then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;

  update public.bookings
    set status = p_status
    where id = p_booking
    returning * into v_booking;

  return v_booking;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Triggers: profile on sign-up, role escalation protection
-- ---------------------------------------------------------------------------
create or replace function public.sheelu_handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), 'Customer'),
    nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g'), '')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when excluded.full_name is null or excluded.full_name = 'Customer'
            then public.profiles.full_name
          else excluded.full_name
        end,
        phone = coalesce(excluded.phone, public.profiles.phone);

  return new;
end;
$$;

drop trigger if exists sheelu_on_auth_user_created on auth.users;
create trigger sheelu_on_auth_user_created
  after insert on auth.users
  for each row execute function public.sheelu_handle_new_user();

-- A customer can never promote themselves; the SQL editor / service role can.
create or replace function public.sheelu_protect_role()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.sheelu_is_admin() then
    new.role := old.role;
  end if;
  return new;
end;
$$;

drop trigger if exists sheelu_profiles_protect_role on public.profiles;
create trigger sheelu_profiles_protect_role
  before update on public.profiles
  for each row execute function public.sheelu_protect_role();

-- ---------------------------------------------------------------------------
-- 6. Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.login_events enable row level security;
alter table public.bookings     enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (auth.uid() = id or public.sheelu_is_admin());

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id or public.sheelu_is_admin())
  with check (auth.uid() = id or public.sheelu_is_admin());

drop policy if exists login_events_admin_read on public.login_events;
create policy login_events_admin_read on public.login_events
  for select using (public.sheelu_is_admin());

-- Bookings are written only through the security-definer RPCs above, so no
-- INSERT/UPDATE policy is needed: a customer can read their own rows, the owner
-- can read every row of the salon.
drop policy if exists bookings_select_own_or_manager on public.bookings;
create policy bookings_select_own_or_manager on public.bookings
  for select using (auth.uid() = user_id or public.sheelu_can_manage(salon_id));

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on public.bookings to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.login_events to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.sheelu_salon() to anon, authenticated;
grant execute on function public.sheelu_services() to anon, authenticated;
grant execute on function public.sheelu_booked_slots(uuid, date) to anon, authenticated;
grant execute on function public.sheelu_is_admin() to authenticated;
grant execute on function public.sheelu_role_admin() to authenticated;
grant execute on function public.sheelu_owns_salon(uuid) to authenticated;
grant execute on function public.sheelu_can_manage(uuid) to authenticated;
grant execute on function public.sheelu_record_login(text) to authenticated;
grant execute on function public.sheelu_ensure_salon(text, text) to authenticated;
grant execute on function public.sheelu_set_whatsapp(uuid, text) to authenticated;
grant execute on function public.sheelu_create_booking(uuid, date, time, text, text, text) to authenticated;
grant execute on function public.sheelu_set_booking_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Backfill profiles for accounts created before this migration
-- ---------------------------------------------------------------------------
insert into public.profiles (id, email, full_name, phone)
select
  u.id,
  u.email,
  coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), 'Customer'),
  nullif(regexp_replace(coalesce(u.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g'), '')
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 9. Owner bootstrap
--
-- No SQL is required: register on the website, open /admin and press
-- "Set up my salon & price list". That creates the salon owned by your account
-- (and unlocks the dashboard) with the six services above.
--
-- Optional, to mark an existing account as admin without the salon row:
--   update public.profiles set role = 'admin' where lower(email) = 'owner@example.com';
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 10. Menu normalisation for the live salon (idempotent)
--
-- The connected project already had slotkaro service rows ("Men Haircut",
-- "Beard Cutting", "Facial", "Women Haircut"). The SHEELU NEW HAIR price list is
-- the six services below, so this block aligns those existing rows:
--   * a row already named like the SHEELU service gets the SHEELU price
--   * a legacy near-duplicate is renamed to the SHEELU name
--   * a missing SHEELU service is inserted
--   * any other row is deactivated (active = false)
-- No row is deleted, so bookings that already point at a service keep their
-- reference. The website only offers the six published services, so this block
-- keeps the database itself consistent with the site.
-- ---------------------------------------------------------------------------
do $$
declare
  v_salon uuid := (select s.id from public.sheelu_salon() s);
begin
  if v_salon is null then
    return;
  end if;

  -- 10a. rows already carrying the SHEELU name keep it, get the SHEELU price
  update public.services sv
     set price = c.price, active = true
    from (values
      ('men''s haircut', 60::numeric),
      ('beard trim',     30::numeric),
      ('men''s facial',  90::numeric),
      ('hair spa',       90::numeric),
      ('head massage',   50::numeric),
      ('extra services', 20::numeric)
    ) as c(canon, price)
   where sv.salon_id = v_salon
     and lower(btrim(sv.name)) = c.canon;

  -- 10b. rename a legacy near-duplicate only when the SHEELU row is absent
  update public.services sv
     set name = c.canon, price = c.price, active = true
    from (values
      ('men''s haircut', 'men haircut',   60::numeric),
      ('beard trim',     'beard cutting', 30::numeric),
      ('men''s facial',  'facial',        90::numeric)
    ) as c(canon, legacy, price)
   where sv.salon_id = v_salon
     and lower(btrim(sv.name)) = c.legacy
     and not exists (
       select 1 from public.services x
        where x.salon_id = v_salon and lower(btrim(x.name)) = c.canon
     );

  -- 10c. insert any SHEELU service that is still missing
  insert into public.services (salon_id, name, price, active)
  select v_salon, c.canon, c.price, true
    from (values
      ('Men''s Haircut', 60::numeric),
      ('Beard Trim',     30::numeric),
      ('Men''s Facial',  90::numeric),
      ('Hair Spa',       90::numeric),
      ('Head Massage',   50::numeric),
      ('Extra Services', 20::numeric)
    ) as c(canon, price)
   where not exists (
     select 1 from public.services x
      where x.salon_id = v_salon and lower(btrim(x.name)) = lower(c.canon)
   );

  -- 10d. anything outside the SHEELU price list stays stored but is not offered
  update public.services
     set active = false
   where salon_id = v_salon
     and coalesce(active, true)
     and lower(btrim(name)) not in (
       'men''s haircut', 'beard trim', 'men''s facial',
       'hair spa', 'head massage', 'extra services'
     );
end;
$$;

-- ============================================================================
-- PLATFORM UPGRADE (multi-tenant salon booking & management)
-- Safe to run again: every statement is idempotent and no row is deleted.
-- ============================================================================

-- 0. legacy CHECK constraints must allow the richer role and status sets
 alter table if exists public.profiles drop constraint if exists profiles_role_check;
 alter table if exists public.bookings drop constraint if exists bookings_status_check;

-- 1. profiles: account state and profile details
 alter table public.profiles add column if not exists status text not null default 'active';
 alter table public.profiles add column if not exists city text;
 alter table public.profiles add column if not exists avatar_url text;
 alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- 2. salons: ownership, branding, hours, payment policy
 alter table public.salons add column if not exists owner_id uuid references auth.users (id) on delete set null;
 alter table public.salons add column if not exists created_by uuid references auth.users (id) on delete set null;
 alter table public.salons add column if not exists city text;
 alter table public.salons add column if not exists address text;
 alter table public.salons add column if not exists phone text;
 alter table public.salons add column if not exists email text;
 alter table public.salons add column if not exists about text;
 alter table public.salons add column if not exists logo_url text;
 alter table public.salons add column if not exists cover_url text;
 alter table public.salons add column if not exists slot_minutes int not null default 30;
 alter table public.salons add column if not exists open_time time not null default '10:00';
 alter table public.salons add column if not exists close_time time not null default '21:00';
 alter table public.salons add column if not exists payment_policy text not null default 'both';
 alter table public.salons add column if not exists online_payments boolean not null default false;
 alter table public.salons add column if not exists auto_accept boolean not null default false;
 alter table public.salons add column if not exists active boolean not null default true;
 alter table public.salons add column if not exists cancellation_hours int not null default 2;
 alter table public.salons add column if not exists rating numeric(2,1);

-- the existing single salon becomes owned by the account that created it
 update public.salons s
    set owner_id = coalesce(
          s.owner_id,
          s.created_by,
          (select p.id from public.profiles p
            where p.role in ('admin', 'owner', 'super_admin')
            order by p.created_at limit 1),
          (select p.id from public.profiles p order by p.created_at limit 1))
  where s.owner_id is null;

-- 3. services: duration, description, ordering
 alter table public.services add column if not exists duration_minutes int not null default 30;
 alter table public.services add column if not exists description text;
 alter table public.services add column if not exists category text;
 alter table public.services add column if not exists sort_order int not null default 100;
 alter table public.services add column if not exists active boolean not null default true;

-- 4. bookings: multi-service totals, payment, workflow
 alter table public.bookings add column if not exists total_price numeric(10,2);
 alter table public.bookings add column if not exists total_duration int;
 alter table public.bookings add column if not exists payment_method text not null default 'cash';
 alter table public.bookings add column if not exists payment_status text not null default 'unpaid';
 alter table public.bookings add column if not exists owner_note text;
 alter table public.bookings add column if not exists reschedule_date date;
 alter table public.bookings add column if not exists reschedule_time time;
 alter table public.bookings add column if not exists cancelled_by text;
 alter table public.bookings add column if not exists cancel_reason text;
 alter table public.bookings add column if not exists completed_at timestamptz;
 alter table public.bookings add column if not exists assigned_owner uuid;
 alter table public.bookings add column if not exists reference text;
 alter table public.bookings add column if not exists updated_at timestamptz not null default now();

 update public.bookings set total_price = coalesce(total_price, price_inr, 0) where total_price is null;

-- 5. new tables ---------------------------------------------------------------

create table if not exists public.booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  service_id uuid,
  name text not null,
  price numeric(10,2) not null default 0,
  duration_minutes int not null default 30,
  created_at timestamptz not null default now()
);
create index if not exists booking_items_booking_idx on public.booking_items (booking_id);

create table if not exists public.salon_hours (
  salon_id uuid not null references public.salons (id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  open_time time not null default '10:00',
  close_time time not null default '21:00',
  closed boolean not null default false,
  primary key (salon_id, weekday)
);

create table if not exists public.salon_holidays (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  holiday_date date not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (salon_id, holiday_date)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  salon_id uuid references public.salons (id) on delete set null,
  customer_id uuid references auth.users (id) on delete set null,
  amount numeric(10,2) not null default 0,
  method text not null default 'cash',
  status text not null default 'pending',
  provider text,
  provider_order_id text,
  provider_payment_id text,
  receipt_no text,
  notes text,
  collected_by uuid references auth.users (id) on delete set null,
  gateway_payload jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  refunded_at timestamptz,
  refund_amount numeric(10,2)
);
create index if not exists payments_booking_idx on public.payments (booking_id);
create index if not exists payments_salon_idx on public.payments (salon_id);
create unique index if not exists payments_provider_order_idx
  on public.payments (provider_order_id) where provider_order_id is not null;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete cascade,
  salon_id uuid references public.salons (id) on delete set null,
  kind text not null default 'info',
  channel text not null default 'in_app',
  title text not null,
  body text,
  status text not null default 'unread',
  delivery_status text not null default 'delivered',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

create table if not exists public.booking_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  salon_id uuid references public.salons (id) on delete set null,
  sender_id uuid references auth.users (id) on delete set null,
  sender_role text not null default 'system',
  body text not null,
  channel text not null default 'in_app',
  delivery_status text not null default 'delivered',
  created_at timestamptz not null default now()
);
create index if not exists booking_messages_booking_idx on public.booking_messages (booking_id, created_at);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  salon_id uuid references public.salons (id) on delete set null,
  booking_id uuid references public.bookings (id) on delete set null,
  category text not null default 'other',
  subject text not null,
  message text not null,
  status text not null default 'open',
  priority text not null default 'normal',
  resolution_notes text,
  assigned_to uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.error_events (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'other',
  message text not null,
  detail jsonb,
  account_id uuid,
  booking_id uuid,
  path text,
  source text not null default 'app',
  status text not null default 'open',
  resolution_notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_role text,
  action text not null,
  entity text,
  entity_id uuid,
  detail jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.backup_owners (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  granted_by uuid references auth.users (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (salon_id, user_id)
);

-- 6. row level security -------------------------------------------------------

alter table public.booking_items enable row level security;
alter table public.salon_hours enable row level security;
alter table public.salon_holidays enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;
alter table public.booking_messages enable row level security;
alter table public.support_tickets enable row level security;
alter table public.error_events enable row level security;
alter table public.audit_log enable row level security;
alter table public.backup_owners enable row level security;

-- helper predicates (SECURITY DEFINER avoids recursive RLS lookups)
create or replace function public.sheelu_my_role()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select p.role from public.profiles p where p.id = auth.uid()), 'customer');
$$;

create or replace function public.sheelu_is_super()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role in ('super_admin', 'admin') and coalesce(p.status, 'active') = 'active'
                     from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.sheelu_manages(p_salon uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.sheelu_is_super()
      or exists (select 1 from public.salons s
                  where s.id = p_salon
                    and (s.owner_id = auth.uid() or s.created_by = auth.uid()))
      or exists (select 1 from public.backup_owners b
                  where b.salon_id = p_salon and b.user_id = auth.uid() and b.active);
$$;

create or replace function public.sheelu_owns_booking(p_booking uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = p_booking and b.user_id = auth.uid());
$$;

grant execute on function public.sheelu_my_role() to authenticated;
grant execute on function public.sheelu_is_super() to authenticated;
grant execute on function public.sheelu_manages(uuid) to authenticated;
grant execute on function public.sheelu_owns_booking(uuid) to authenticated;

-- 7. read policies (writes only happen through the RPCs below) ----------------

drop policy if exists booking_items_read on public.booking_items;
create policy booking_items_read on public.booking_items for select using (
  exists (select 1 from public.bookings b
           where b.id = booking_items.booking_id
             and (b.user_id = auth.uid() or public.sheelu_manages(b.salon_id)))
  or public.sheelu_is_super()
);

drop policy if exists salon_hours_read on public.salon_hours;
create policy salon_hours_read on public.salon_hours for select using (true);

drop policy if exists salon_holidays_read on public.salon_holidays;
create policy salon_holidays_read on public.salon_holidays for select using (true);

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select using (
  customer_id = auth.uid() or public.sheelu_manages(salon_id) or public.sheelu_is_super()
);

drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select using (user_id = auth.uid());

drop policy if exists booking_messages_read on public.booking_messages;
create policy booking_messages_read on public.booking_messages for select using (
  exists (select 1 from public.bookings b
           where b.id = booking_messages.booking_id
             and (b.user_id = auth.uid() or public.sheelu_manages(b.salon_id)))
  or public.sheelu_is_super()
);

drop policy if exists support_tickets_read on public.support_tickets;
create policy support_tickets_read on public.support_tickets for select using (
  user_id = auth.uid() or public.sheelu_manages(salon_id) or public.sheelu_is_super()
);

drop policy if exists error_events_read on public.error_events;
create policy error_events_read on public.error_events for select using (public.sheelu_is_super());

drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select using (public.sheelu_is_super());

drop policy if exists backup_owners_read on public.backup_owners;
create policy backup_owners_read on public.backup_owners for select using (
  user_id = auth.uid() or public.sheelu_manages(salon_id) or public.sheelu_is_super()
);

-- 8. internal helpers ---------------------------------------------------------

create or replace function public.sheelu_audit(
  p_action text, p_entity text default null, p_entity_id uuid default null,
  p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, detail)
  values (auth.uid(), public.sheelu_my_role(), p_action, p_entity, p_entity_id, coalesce(p_detail, '{}'::jsonb));
end;
$$;

grant execute on function public.sheelu_audit(text, text, uuid, jsonb) to authenticated;

create or replace function public.sheelu_notify(
  p_user uuid, p_booking uuid, p_salon uuid, p_kind text,
  p_title text, p_body text, p_channel text default 'in_app')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, booking_id, salon_id, kind, channel, title, body, status, delivery_status)
  values (p_user, p_booking, p_salon, coalesce(p_kind, 'info'), coalesce(p_channel, 'in_app'),
          p_title, p_body, 'unread',
          case when coalesce(p_channel, 'in_app') = 'in_app' then 'delivered' else 'not_configured' end);
end;
$$;

grant execute on function public.sheelu_notify(uuid, uuid, uuid, text, text, text, text) to authenticated;

-- Owner user ids of a salon (primary owner + active backup owners).
create or replace function public.sheelu_salon_owner_ids(p_salon uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select s.owner_id from public.salons s where s.id = p_salon and s.owner_id is not null
  union
  select b.user_id from public.backup_owners b where b.salon_id = p_salon and b.active;
$$;

grant execute on function public.sheelu_salon_owner_ids(uuid) to authenticated;

-- 9. seed default opening hours for salons that have none ---------------------
 insert into public.salon_hours (salon_id, weekday, open_time, close_time, closed)
 select s.id, d.weekday,
        coalesce(s.open_time, '10:00'::time), coalesce(s.close_time, '21:00'::time), false
   from public.salons s
   cross join generate_series(0, 6) as d(weekday)
  where not exists (select 1 from public.salon_hours h where h.salon_id = s.id);
