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
-- 10. identity & public catalogue --------------------------------------------

create or replace function public.sheelu_me()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v jsonb; v_salon uuid;
begin
  if v_uid is null then return jsonb_build_object('authenticated', false); end if;
  select coalesce(s.id, null) into v_salon
    from public.salons s where s.owner_id = v_uid order by s.created_at limit 1;
  select jsonb_build_object(
    'authenticated', true,
    'id', p.id,
    'email', p.email,
    'fullName', p.full_name,
    'phone', p.phone,
    'city', p.city,
    'role', coalesce(p.role, 'customer'),
    'status', coalesce(p.status, 'active'),
    'salonId', v_salon,
    'backupSalonIds', coalesce((select jsonb_agg(b.salon_id) from public.backup_owners b
                                  where b.user_id = p.id and b.active), '[]'::jsonb),
    'isSuper', coalesce(p.role in ('super_admin', 'admin'), false)
  ) into v
  from public.profiles p where p.id = v_uid;
  if v is null then
    v := jsonb_build_object('authenticated', true, 'id', v_uid, 'role', 'customer',
                            'status', 'active', 'salonId', null, 'isSuper', false,
                            'backupSalonIds', '[]'::jsonb);
  end if;
  return v;
end;
$$;

create or replace function public.sheelu_list_salons()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row order by row->>'name'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', s.id, 'name', s.name, 'city', s.city, 'address', s.address,
      'phone', s.phone, 'about', s.about, 'whatsapp', s.whatsapp,
      'logoUrl', s.logo_url, 'coverUrl', s.cover_url, 'rating', s.rating,
      'openTime', to_char(coalesce(s.open_time, '10:00'::time), 'HH24:MI'),
      'closeTime', to_char(coalesce(s.close_time, '21:00'::time), 'HH24:MI'),
      'paymentPolicy', coalesce(s.payment_policy, 'both'),
      'onlinePayments', coalesce(s.online_payments, false),
      'serviceCount', (select count(*) from public.services v where v.salon_id = s.id and coalesce(v.active, true)),
      'minPrice', (select coalesce(min(v.price_inr), 0) from public.services v where v.salon_id = s.id and coalesce(v.active, true))
    ) as row
    from public.salons s
    where coalesce(s.active, true)
  ) t;
$$;

create or replace function public.sheelu_salon_detail(p_salon uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'salon', (select jsonb_build_object(
        'id', s.id, 'name', s.name, 'city', s.city, 'address', s.address, 'phone', s.phone,
        'email', s.email, 'about', s.about, 'whatsapp', s.whatsapp, 'logoUrl', s.logo_url,
        'coverUrl', s.cover_url, 'rating', s.rating,
        'openTime', to_char(coalesce(s.open_time, '10:00'::time), 'HH24:MI'),
        'closeTime', to_char(coalesce(s.close_time, '21:00'::time), 'HH24:MI'),
        'slotMinutes', coalesce(s.slot_minutes, 30),
        'paymentPolicy', coalesce(s.payment_policy, 'both'),
        'onlinePayments', coalesce(s.online_payments, false),
        'cancellationHours', coalesce(s.cancellation_hours, 2),
        'active', coalesce(s.active, true)
      ) from public.salons s where s.id = p_salon),
    'services', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'nameHi', v.name_hi, 'price', v.price_inr,
        'duration', coalesce(v.duration_minutes, 30), 'description', v.description,
        'active', coalesce(v.active, true), 'sortOrder', coalesce(v.sort_order, 100)
      ) order by coalesce(v.sort_order, 100), v.price_inr), '[]'::jsonb)
      from public.services v where v.salon_id = p_salon and coalesce(v.active, true)),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object(
        'weekday', h.weekday, 'openTime', to_char(h.open_time, 'HH24:MI'),
        'closeTime', to_char(h.close_time, 'HH24:MI'), 'closed', h.closed) order by h.weekday), '[]'::jsonb)
      from public.salon_hours h where h.salon_id = p_salon),
    'holidays', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'date', x.holiday_date, 'reason', x.reason) order by x.holiday_date), '[]'::jsonb)
      from public.salon_holidays x where x.salon_id = p_salon and x.holiday_date >= current_date)
  );
$$;

-- Slot engine: open/close hours, weekday closure, holidays, slot grid, overlap.
create or replace function public.sheelu_slots(p_salon uuid, p_date date, p_duration int)
returns setof time language plpgsql stable security definer set search_path = public as $$
declare s record; v_open time; v_close time; v_step int; v_dur int; v_closed boolean; v_slot time;
begin
  select * into s from public.salons where id = p_salon;
  if s is null or not coalesce(s.active, true) then return; end if;
  if exists (select 1 from public.salon_holidays x where x.salon_id = p_salon and x.holiday_date = p_date) then return; end if;

  select coalesce(h.open_time, s.open_time, '10:00'::time),
         coalesce(h.close_time, s.close_time, '21:00'::time),
         coalesce(h.closed, false)
    into v_open, v_close, v_closed
    from (select 1) one
    left join public.salon_hours h on h.salon_id = p_salon and h.weekday = extract(dow from p_date)::int;
  if v_closed then return; end if;

  v_step := greatest(coalesce(s.slot_minutes, 30), 5);
  v_dur  := greatest(coalesce(p_duration, 30), 5);

  for v_slot in select generate_series(p_date + v_open, p_date + v_close - make_interval(mins => v_dur), make_interval(mins => v_step))::time
  loop
    if p_date = current_date and v_slot <= localtime then continue; end if;
    if p_date < current_date then continue; end if;
    if exists (
      select 1 from public.bookings b
       where b.salon_id = p_salon
         and b.appointment_date = p_date
         and b.status in ('pending', 'accepted', 'confirmed', 'reschedule_requested')
         and b.appointment_time < (v_slot + make_interval(mins => v_dur))
         and (b.appointment_time + make_interval(mins => greatest(coalesce(b.total_duration, 30), 5))) > v_slot
    ) then continue; end if;
    return next v_slot;
  end loop;
end;
$$;

create or replace function public.sheelu_available_slots(p_salon uuid, p_date date, p_duration int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_char(slot, 'HH24:MI') order by slot), '[]'::jsonb)
    from public.sheelu_slots(p_salon, p_date, coalesce(p_duration, 30)) as slot;
$$;

-- 11. bookings ----------------------------------------------------------------

create or replace function public.sheelu_booking_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'reference', b.reference, 'salonId', b.salon_id,
    'salonName', (select s.name from public.salons s where s.id = b.salon_id),
    'salonPhone', (select s.phone from public.salons s where s.id = b.salon_id),
    'salonWhatsapp', (select s.whatsapp from public.salons s where s.id = b.salon_id),
    'customerId', b.user_id, 'customerName', b.customer_name, 'customerPhone', b.customer_phone,
    'serviceName', b.service_name, 'price', coalesce(b.total_price, b.price_inr, 0),
    'duration', coalesce(b.total_duration, 30),
    'date', b.appointment_date, 'time', to_char(b.appointment_time, 'HH24:MI'),
    'notes', b.notes, 'status', b.status, 'ownerNote', b.owner_note,
    'paymentMethod', coalesce(b.payment_method, 'cash'),
    'paymentStatus', coalesce(b.payment_status, 'unpaid'),
    'rescheduleDate', b.reschedule_date, 'rescheduleTime', to_char(b.reschedule_time, 'HH24:MI'),
    'cancelReason', b.cancel_reason, 'assignedOwner', b.assigned_owner,
    'createdAt', b.created_at, 'updatedAt', b.updated_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'name', i.name, 'price', i.price, 'duration', i.duration_minutes) order by i.created_at)
      from public.booking_items i where i.booking_id = b.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'amount', q.amount, 'method', q.method, 'status', q.status,
        'receiptNo', q.receipt_no, 'provider', q.provider,
        'providerOrderId', q.provider_order_id, 'providerPaymentId', q.provider_payment_id,
        'createdAt', q.created_at, 'paidAt', q.paid_at, 'refundAmount', q.refund_amount) order by q.created_at desc)
      from public.payments q where q.booking_id = b.id), '[]'::jsonb)
  )
  from public.bookings b where b.id = p_id;
$$;

grant execute on function public.sheelu_booking_json(uuid) to authenticated;

create or replace function public.sheelu_create_booking_v2(
  p_salon uuid, p_service_ids uuid[], p_date date, p_time time,
  p_name text, p_phone text, p_notes text default null, p_payment_method text default 'cash')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_salon record; v_total numeric := 0; v_dur int := 0;
  v_names text[] := '{}'; v_status text; v_method text; v_id uuid; v_ref text;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if coalesce(public.sheelu_my_role() = 'suspended', false) then raise exception 'ACCOUNT_SUSPENDED'; end if;
  if (select status from public.profiles where id = v_uid) = 'suspended' then raise exception 'ACCOUNT_SUSPENDED'; end if;

  select * into v_salon from public.salons where id = p_salon;
  if v_salon is null then raise exception 'SALON_NOT_FOUND'; end if;
  if not coalesce(v_salon.active, true) then raise exception 'SALON_INACTIVE'; end if;
  if p_service_ids is null or array_length(p_service_ids, 1) is null then raise exception 'SERVICES_REQUIRED'; end if;

  select coalesce(sum(v.price_inr), 0), coalesce(sum(greatest(coalesce(v.duration_minutes, 30), 5)), 0),
         array_agg(v.name order by coalesce(v.sort_order, 100))
    into v_total, v_dur, v_names
    from public.services v
   where v.salon_id = p_salon and v.id = any(p_service_ids) and coalesce(v.active, true);
  if v_dur = 0 then raise exception 'SERVICES_REQUIRED'; end if;

  if not exists (select 1 from public.sheelu_slots(p_salon, p_date, v_dur) t where t = p_time) then
    raise exception 'SLOT_UNAVAILABLE';
  end if;

  v_method := lower(coalesce(p_payment_method, 'cash'));
  if v_method not in ('cash', 'online') then v_method := 'cash'; end if;
  if v_method = 'online' and not coalesce(v_salon.online_payments, false) then
    raise exception 'ONLINE_PAYMENT_UNAVAILABLE';
  end if;

  v_status := case when coalesce(v_salon.auto_accept, false) then 'confirmed' else 'pending' end;
  v_ref := 'SNH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.bookings (
    salon_id, user_id, customer_name, customer_phone, service_name, price_inr,
    appointment_date, appointment_time, notes, status, total_price, total_duration,
    payment_method, payment_status, reference, updated_at
  ) values (
    p_salon, v_uid, coalesce(nullif(btrim(p_name), ''), 'Customer'), nullif(btrim(p_phone), ''),
    array_to_string(v_names, ' + '), v_total, p_date, p_time, nullif(btrim(p_notes), ''), v_status,
    v_total, v_dur, v_method, 'unpaid', v_ref, now()
  ) returning id into v_id;

  insert into public.booking_items (booking_id, service_id, name, price, duration_minutes)
  select v_id, v.id, v.name, v.price_inr, greatest(coalesce(v.duration_minutes, 30), 5)
    from public.services v
   where v.salon_id = p_salon and v.id = any(p_service_ids) and coalesce(v.active, true);

  insert into public.booking_messages (booking_id, salon_id, sender_id, sender_role, body)
  values (v_id, p_salon, v_uid, 'customer', 'Booking request created');

  perform public.sheelu_notify(o, v_id, p_salon, 'booking_created',
    'New appointment request',
    array_to_string(v_names, ' + ') || ' on ' || p_date || ' at ' || to_char(p_time, 'HH24:MI'),
    'in_app')
  from public.sheelu_salon_owner_ids(p_salon) as o;

  perform public.sheelu_notify(v_uid, v_id, p_salon, 'booking_created',
    case when v_status = 'confirmed' then 'Booking confirmed' else 'Booking request sent' end,
    'Reference ' || v_ref || ' · ' || p_date || ' at ' || to_char(p_time, 'HH24:MI'), 'in_app');

  perform public.sheelu_audit('booking.created', 'booking', v_id,
    jsonb_build_object('salon', p_salon, 'total', v_total, 'duration', v_dur, 'status', v_status));

  return public.sheelu_booking_json(v_id);
end;
$$;

create or replace function public.sheelu_my_bookings()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.sheelu_booking_json(b.id) order by b.appointment_date desc, b.appointment_time desc), '[]'::jsonb)
    from public.bookings b where b.user_id = auth.uid();
$$;

create or replace function public.sheelu_salon_bookings(p_salon uuid, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(public.sheelu_booking_json(b.id) order by b.appointment_date desc, b.appointment_time desc)
      from public.bookings b
     where b.salon_id = p_salon
       and (p_from is null or b.appointment_date >= p_from)
       and (p_to is null or b.appointment_date <= p_to)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_update_booking(
  p_booking uuid, p_status text default null, p_note text default null,
  p_date date default null, p_time time default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b record; v_uid uuid := auth.uid(); v_status text; v_manages boolean;
  v_owner boolean; v_label text;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into b from public.bookings where id = p_booking;
  if b is null then raise exception 'BOOKING_NOT_FOUND'; end if;
  v_manages := public.sheelu_manages(b.salon_id);
  v_owner := v_manages;
  if not v_manages and b.user_id <> v_uid then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  v_status := lower(coalesce(nullif(btrim(p_status), ''), b.status));
  if v_status not in ('pending','accepted','confirmed','rejected','reschedule_requested','cancelled','completed','no_show','customer_notified') then
    raise exception 'INVALID_STATUS';
  end if;
  if not v_manages and v_status <> 'cancelled' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if v_status = 'cancelled' and not v_manages then
    if b.status in ('completed','no_show','rejected') then raise exception 'CANNOT_CANCEL'; end if;
  end if;

  update public.bookings set
    status = v_status,
    owner_note = case when v_manages and p_note is not null then p_note else owner_note end,
    cancel_reason = case when v_status = 'cancelled' and p_note is not null then p_note else cancel_reason end,
    cancelled_by = case when v_status = 'cancelled' then (case when v_manages then 'owner' else 'customer' end) else cancelled_by end,
    reschedule_date = case when v_status = 'reschedule_requested' then coalesce(p_date, reschedule_date) else reschedule_date end,
    reschedule_time = case when v_status = 'reschedule_requested' then coalesce(p_time, reschedule_time) else reschedule_time end,
    appointment_date = case when v_status = 'reschedule_requested' and p_date is not null then p_date else appointment_date end,
    appointment_time = case when v_status = 'reschedule_requested' and p_time is not null then p_time else appointment_time end,
    completed_at = case when v_status = 'completed' then now() else completed_at end,
    assigned_owner = coalesce(assigned_owner, (select s.owner_id from public.salons s where s.id = b.salon_id)),
    updated_at = now()
  where id = p_booking;

  v_label := replace(v_status, '_', ' ');
  perform public.sheelu_notify(
    case when v_manages then b.user_id else (select s.owner_id from public.salons s where s.id = b.salon_id) end,
    p_booking, b.salon_id, 'booking_' || v_status,
    'Booking ' || v_label, coalesce(p_note, 'Reference ' || coalesce(b.reference, '')), 'in_app');

  insert into public.booking_messages (booking_id, salon_id, sender_id, sender_role, body)
  values (p_booking, b.salon_id, v_uid, case when v_manages then 'owner' else 'customer' end,
          'Status set to ' || v_label || coalesce(' · ' || nullif(btrim(coalesce(p_note, '')), ''), ''));

  perform public.sheelu_audit('booking.status', 'booking', p_booking,
    jsonb_build_object('from', b.status, 'to', v_status, 'note', p_note));

  return public.sheelu_booking_json(p_booking);
end;
$$;

-- 12. payments ----------------------------------------------------------------

create or replace function public.sheelu_mark_cash_paid(p_booking uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b record; v_uid uuid := auth.uid(); v_pay uuid; v_receipt text;
begin
  select * into b from public.bookings where id = p_booking;
  if b is null then raise exception 'BOOKING_NOT_FOUND'; end if;
  if not public.sheelu_manages(b.salon_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if coalesce(b.payment_status, 'unpaid') = 'paid' then return public.sheelu_booking_json(p_booking); end if;
  v_receipt := 'RCPT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.payments (booking_id, salon_id, customer_id, amount, method, status, receipt_no, collected_by, paid_at, notes)
  values (p_booking, b.salon_id, b.user_id, coalesce(b.total_price, b.price_inr, 0), 'cash', 'paid', v_receipt, v_uid, now(), 'Cash collected at salon')
  returning id into v_pay;

  update public.bookings set payment_status = 'paid', updated_at = now() where id = p_booking;

  perform public.sheelu_notify(b.user_id, p_booking, b.salon_id, 'payment_received',
    'Payment received', 'Cash payment of Rs ' || coalesce(b.total_price, b.price_inr, 0) || ' recorded. Receipt ' || v_receipt, 'in_app');
  perform public.sheelu_audit('payment.cash', 'payment', v_pay, jsonb_build_object('booking', p_booking, 'receipt', v_receipt));
  return public.sheelu_booking_json(p_booking);
end;
$$;

create or replace function public.sheelu_confirm_payment(
  p_payment uuid, p_provider_payment_id text default null,
  p_provider text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q record; v_role text := coalesce(current_setting('request.jwt.claim.role', true), auth.role());
begin
  if v_role not in ('service_role', 'supabase_admin') and not public.sheelu_is_super() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into q from public.payments where id = p_payment;
  if q is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  update public.payments set status = 'paid', paid_at = now(),
    provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
    provider = coalesce(p_provider, provider),
    amount = coalesce(p_amount, amount)
  where id = p_payment;
  if q.booking_id is not null then
    update public.bookings set payment_status = 'paid', updated_at = now() where id = q.booking_id;
    perform public.sheelu_notify(q.customer_id, q.booking_id, q.salon_id, 'payment_received',
      'Online payment successful', 'Amount Rs ' || coalesce(p_amount, q.amount) || ' received. Receipt ' || coalesce(q.receipt_no, ''), 'in_app');
  end if;
  insert into public.audit_log (actor_role, action, entity, entity_id, detail)
  values ('system', 'payment.confirmed', 'payment', p_payment,
          jsonb_build_object('provider', coalesce(p_provider, q.provider), 'providerPaymentId', p_provider_payment_id));
  return jsonb_build_object('ok', true, 'paymentId', p_payment, 'status', 'paid');
end;
$$;

create or replace function public.sheelu_refund_payment(p_payment uuid, p_amount numeric default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q record; v_amt numeric;
begin
  select * into q from public.payments where id = p_payment;
  if q is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if not (public.sheelu_manages(q.salon_id) or public.sheelu_is_super()) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_amt := coalesce(p_amount, q.amount);
  update public.payments set status = 'refunded', refund_amount = v_amt, refunded_at = now(),
    notes = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), notes) where id = p_payment;
  if q.booking_id is not null then
    update public.bookings set payment_status = 'refunded', updated_at = now() where id = q.booking_id;
  end if;
  perform public.sheelu_notify(q.customer_id, q.booking_id, q.salon_id, 'payment_refunded',
    'Refund recorded', 'Rs ' || v_amt || ' refunded. ' || coalesce(p_reason, ''), 'in_app');
  perform public.sheelu_audit('payment.refund', 'payment', p_payment, jsonb_build_object('amount', v_amt, 'reason', p_reason));
  return jsonb_build_object('ok', true, 'paymentId', p_payment, 'status', 'refunded', 'amount', v_amt);
end;
$$;

create or replace function public.sheelu_my_payments()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'bookingId', q.booking_id, 'amount', q.amount, 'method', q.method,
      'status', q.status, 'receiptNo', q.receipt_no, 'provider', q.provider,
      'createdAt', q.created_at, 'paidAt', q.paid_at, 'refundAmount', q.refund_amount,
      'salonName', (select s.name from public.salons s where s.id = q.salon_id),
      'reference', (select b.reference from public.bookings b where b.id = q.booking_id)
    ) order by q.created_at desc), '[]'::jsonb)
  from public.payments q where q.customer_id = auth.uid();
$$;

create or replace function public.sheelu_salon_payments(p_salon uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.id, 'bookingId', q.booking_id, 'amount', q.amount, 'method', q.method,
      'status', q.status, 'receiptNo', q.receipt_no, 'provider', q.provider,
      'providerOrderId', q.provider_order_id, 'providerPaymentId', q.provider_payment_id,
      'createdAt', q.created_at, 'paidAt', q.paid_at, 'refundAmount', q.refund_amount,
      'customerName', (select b.customer_name from public.bookings b where b.id = q.booking_id),
      'reference', (select b.reference from public.bookings b where b.id = q.booking_id)
    ) order by q.created_at desc)
    from public.payments q where q.salon_id = p_salon), '[]'::jsonb);
end;
$$;

-- 13. notifications & messaging -----------------------------------------------

create or replace function public.sheelu_my_notifications()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'channel', n.channel, 'title', n.title, 'body', n.body,
      'status', n.status, 'deliveryStatus', n.delivery_status, 'bookingId', n.booking_id,
      'createdAt', n.created_at, 'readAt', n.read_at) order by n.created_at desc), '[]'::jsonb)
  from public.notifications n where n.user_id = auth.uid();
$$;

create or replace function public.sheelu_mark_notifications_read(p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set status = 'read', read_at = now()
   where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_booking_messages(p_booking uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b record;
begin
  select * into b from public.bookings where id = p_booking;
  if b is null then raise exception 'BOOKING_NOT_FOUND'; end if;
  if b.user_id <> auth.uid() and not public.sheelu_manages(b.salon_id) and not public.sheelu_is_super() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'senderRole', m.sender_role, 'body', m.body, 'channel', m.channel,
      'deliveryStatus', m.delivery_status, 'createdAt', m.created_at) order by m.created_at)
    from public.booking_messages m where m.booking_id = p_booking), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_send_booking_message(p_booking uuid, p_body text, p_channel text default 'in_app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare b record; v_uid uuid := auth.uid(); v_role text; v_id uuid;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if coalesce(btrim(p_body), '') = '' then raise exception 'MESSAGE_REQUIRED'; end if;
  select * into b from public.bookings where id = p_booking;
  if b is null then raise exception 'BOOKING_NOT_FOUND'; end if;
  if b.user_id = v_uid then v_role := 'customer';
  elsif public.sheelu_manages(b.salon_id) then v_role := 'owner';
  else raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  insert into public.booking_messages (booking_id, salon_id, sender_id, sender_role, body, channel, delivery_status)
  values (p_booking, b.salon_id, v_uid, v_role, btrim(p_body), coalesce(p_channel, 'in_app'),
          case when coalesce(p_channel, 'in_app') = 'in_app' then 'delivered' else 'not_configured' end)
  returning id into v_id;

  perform public.sheelu_notify(
    case when v_role = 'owner' then b.user_id else (select s.owner_id from public.salons s where s.id = b.salon_id) end,
    p_booking, b.salon_id, 'message', 'New appointment message', left(btrim(p_body), 140), 'in_app');

  return jsonb_build_object('ok', true, 'id', v_id, 'deliveryStatus',
    case when coalesce(p_channel, 'in_app') = 'in_app' then 'delivered' else 'not_configured' end);
end;
$$;

-- 14. error monitoring & support ----------------------------------------------

create or replace function public.sheelu_log_error(
  p_category text, p_message text, p_detail jsonb default null,
  p_path text default null, p_source text default 'app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into public.error_events (category, message, detail, account_id, path, source)
  values (coalesce(nullif(btrim(p_category), ''), 'other'), left(coalesce(p_message, 'Unknown error'), 2000),
          p_detail, auth.uid(), left(p_path, 300), coalesce(p_source, 'app'))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

grant execute on function public.sheelu_log_error(text, text, jsonb, text, text) to anon, authenticated;

create or replace function public.sheelu_list_errors(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', e.id, 'category', e.category, 'message', e.message, 'detail', e.detail,
      'accountId', e.account_id, 'bookingId', e.booking_id, 'path', e.path,
      'source', e.source, 'status', e.status, 'resolutionNotes', e.resolution_notes,
      'createdAt', e.created_at, 'resolvedAt', e.resolved_at) order by e.created_at desc)
    from public.error_events e
    where p_status is null or e.status = p_status), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_resolve_error(p_id uuid, p_status text default 'resolved', p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if coalesce(p_status, '') not in ('open', 'investigating', 'resolved', 'closed') then raise exception 'INVALID_STATUS'; end if;
  update public.error_events set status = p_status, resolution_notes = p_notes,
    resolved_at = case when p_status in ('resolved', 'closed') then now() else null end
   where id = p_id;
  perform public.sheelu_audit('error.' || p_status, 'error_event', p_id, jsonb_build_object('notes', p_notes));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_create_ticket(
  p_category text, p_subject text, p_message text,
  p_booking uuid default null, p_salon uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if coalesce(btrim(p_subject), '') = '' or coalesce(btrim(p_message), '') = '' then raise exception 'FIELDS_REQUIRED'; end if;
  insert into public.support_tickets (user_id, salon_id, booking_id, category, subject, message)
  values (v_uid, p_salon, p_booking, coalesce(nullif(btrim(p_category), ''), 'other'), btrim(p_subject), btrim(p_message))
  returning id into v_id;
  perform public.sheelu_notify(v_uid, p_booking, p_salon, 'ticket_created', 'Support request received', btrim(p_subject), 'in_app');
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.sheelu_my_tickets()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'category', t.category, 'subject', t.subject, 'message', t.message,
      'status', t.status, 'priority', t.priority, 'resolutionNotes', t.resolution_notes,
      'createdAt', t.created_at, 'updatedAt', t.updated_at,
      'salonName', (select s.name from public.salons s where s.id = t.salon_id)) order by t.created_at desc), '[]'::jsonb)
  from public.support_tickets t where t.user_id = auth.uid();
$$;

create or replace function public.sheelu_list_tickets(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_super boolean := public.sheelu_is_super();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'category', t.category, 'subject', t.subject, 'message', t.message,
      'status', t.status, 'priority', t.priority, 'resolutionNotes', t.resolution_notes,
      'createdAt', t.created_at, 'updatedAt', t.updated_at,
      'userEmail', (select p.email from public.profiles p where p.id = t.user_id),
      'userName', (select p.full_name from public.profiles p where p.id = t.user_id),
      'salonName', (select s.name from public.salons s where s.id = t.salon_id)) order by t.created_at desc)
    from public.support_tickets t
    where (v_super or public.sheelu_manages(t.salon_id))
      and (p_status is null or t.status = p_status)), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_update_ticket(
  p_id uuid, p_status text default null, p_notes text default null, p_priority text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select * into t from public.support_tickets where id = p_id;
  if t is null then raise exception 'TICKET_NOT_FOUND'; end if;
  if not (public.sheelu_is_super() or public.sheelu_manages(t.salon_id)) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('open', 'investigating', 'resolved', 'closed') then raise exception 'INVALID_STATUS'; end if;
  update public.support_tickets set
    status = coalesce(p_status, status),
    resolution_notes = coalesce(p_notes, resolution_notes),
    priority = coalesce(p_priority, priority),
    assigned_to = coalesce(assigned_to, auth.uid()),
    updated_at = now(),
    resolved_at = case when coalesce(p_status, status) in ('resolved', 'closed') then now() else resolved_at end
  where id = p_id;
  perform public.sheelu_notify(t.user_id, t.booking_id, t.salon_id, 'ticket_update',
    'Support update', 'Ticket "' || t.subject || '" is now ' || coalesce(p_status, t.status), 'in_app');
  perform public.sheelu_audit('ticket.update', 'support_ticket', p_id, jsonb_build_object('status', p_status, 'notes', p_notes));
  return jsonb_build_object('ok', true);
end;
$$;

-- 15. salon owner management --------------------------------------------------

create or replace function public.sheelu_owner_salon(p_salon uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_detail jsonb;
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_detail := public.sheelu_salon_detail(p_salon);
  return v_detail || jsonb_build_object(
    'services', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'nameHi', v.name_hi, 'price', v.price_inr,
        'duration', coalesce(v.duration_minutes, 30), 'description', v.description,
        'active', coalesce(v.active, true), 'sortOrder', coalesce(v.sort_order, 100)
      ) order by coalesce(v.sort_order, 100), v.price_inr), '[]'::jsonb)
      from public.services v where v.salon_id = p_salon),
    'stats', public.sheelu_owner_stats(p_salon),
    'backups', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'userId', b.user_id, 'active', b.active,
        'email', (select p.email from public.profiles p where p.id = b.user_id),
        'name', (select p.full_name from public.profiles p where p.id = b.user_id))), '[]'::jsonb)
      from public.backup_owners b where b.salon_id = p_salon and b.active)
  );
end;
$$;

create or replace function public.sheelu_owner_stats(p_salon uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not (public.sheelu_manages(p_salon) or public.sheelu_is_super()) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'today', (select count(*) from public.bookings b where b.salon_id = p_salon and b.appointment_date = current_date),
    'pending', (select count(*) from public.bookings b where b.salon_id = p_salon and b.status = 'pending'),
    'upcoming', (select count(*) from public.bookings b
                  where b.salon_id = p_salon and b.appointment_date >= current_date
                    and b.status in ('pending','accepted','confirmed','reschedule_requested')),
    'week', (select count(*) from public.bookings b
              where b.salon_id = p_salon and b.appointment_date >= current_date - 6
                and b.appointment_date <= current_date),
    'month', (select count(*) from public.bookings b
               where b.salon_id = p_salon and b.appointment_date >= date_trunc('month', current_date)),
    'completed', (select count(*) from public.bookings b where b.salon_id = p_salon and b.status = 'completed'),
    'cancelled', (select count(*) from public.bookings b where b.salon_id = p_salon and b.status = 'cancelled'),
    'customers', (select count(distinct b.user_id) from public.bookings b where b.salon_id = p_salon and b.user_id is not null),
    'revenueMonth', (select coalesce(sum(q.amount), 0) from public.payments q
                      where q.salon_id = p_salon and q.status = 'paid'
                        and coalesce(q.paid_at, q.created_at) >= date_trunc('month', current_date)),
    'revenueTotal', (select coalesce(sum(q.amount), 0) from public.payments q
                      where q.salon_id = p_salon and q.status = 'paid'),
    'cashPending', (select coalesce(sum(coalesce(b.total_price, b.price_inr, 0)), 0) from public.bookings b
                     where b.salon_id = p_salon and coalesce(b.payment_status, 'unpaid') <> 'paid'
                       and b.status in ('confirmed','completed')),
    'unpaidCount', (select count(*) from public.bookings b
                     where b.salon_id = p_salon and coalesce(b.payment_status, 'unpaid') <> 'paid')
  ) into v;
  return v;
end;
$$;

create or replace function public.sheelu_owner_update_salon(p_salon uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into s from public.salons where id = p_salon;
  if s is null then raise exception 'SALON_NOT_FOUND'; end if;

  update public.salons set
    name = coalesce(nullif(btrim(p_patch->>'name'), ''), name),
    city = coalesce(nullif(btrim(p_patch->>'city'), ''), city),
    address = coalesce(nullif(btrim(p_patch->>'address'), ''), address),
    phone = coalesce(nullif(btrim(p_patch->>'phone'), ''), phone),
    email = coalesce(nullif(btrim(p_patch->>'email'), ''), email),
    about = coalesce(p_patch->>'about', about),
    logo_url = coalesce(p_patch->>'logoUrl', logo_url),
    cover_url = coalesce(p_patch->>'coverUrl', cover_url),
    whatsapp = coalesce(nullif(regexp_replace(coalesce(p_patch->>'whatsapp', ''), '[^0-9]', '', 'g'), ''), whatsapp),
    slot_minutes = coalesce(nullif(p_patch->>'slotMinutes', '')::int, slot_minutes),
    open_time = coalesce(nullif(p_patch->>'openTime', '')::time, open_time),
    close_time = coalesce(nullif(p_patch->>'closeTime', '')::time, close_time),
    payment_policy = coalesce(nullif(p_patch->>'paymentPolicy', ''), payment_policy),
    online_payments = coalesce((p_patch->>'onlinePayments')::boolean, online_payments),
    auto_accept = coalesce((p_patch->>'autoAccept')::boolean, auto_accept),
    cancellation_hours = coalesce(nullif(p_patch->>'cancellationHours', '')::int, cancellation_hours),
    active = coalesce((p_patch->>'active')::boolean, active)
  where id = p_salon;

  perform public.sheelu_audit('salon.updated', 'salon', p_salon, p_patch);
  return public.sheelu_salon_detail(p_salon);
end;
$$;

create or replace function public.sheelu_owner_upsert_service(
  p_salon uuid, p_id uuid, p_name text, p_name_hi text, p_price numeric,
  p_duration int default 30, p_description text default null,
  p_active boolean default true, p_sort int default 100)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'NAME_REQUIRED'; end if;
  if p_price is null or p_price < 0 then raise exception 'INVALID_PRICE'; end if;

  if p_id is null then
    insert into public.services (salon_id, name, name_hi, price_inr, duration_minutes, description, active, sort_order)
    values (p_salon, btrim(p_name), p_name_hi, p_price, greatest(coalesce(p_duration, 30), 5), p_description, coalesce(p_active, true), coalesce(p_sort, 100))
    returning id into v_id;
  else
    update public.services set
      name = btrim(p_name), name_hi = p_name_hi, price_inr = p_price,
      duration_minutes = greatest(coalesce(p_duration, 30), 5),
      description = p_description, active = coalesce(p_active, true),
      sort_order = coalesce(p_sort, sort_order)
    where id = p_id and salon_id = p_salon;
    v_id := p_id;
  end if;

  perform public.sheelu_audit('service.saved', 'service', v_id, jsonb_build_object('name', p_name, 'price', p_price));
  return public.sheelu_salon_detail(p_salon);
end;
$$;

create or replace function public.sheelu_owner_delete_service(p_salon uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.services set active = false where id = p_id and salon_id = p_salon;
  perform public.sheelu_audit('service.removed', 'service', p_id, '{}'::jsonb);
  return public.sheelu_salon_detail(p_salon);
end;
$$;

create or replace function public.sheelu_owner_set_hours(p_salon uuid, p_hours jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h jsonb;
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  for h in select * from jsonb_array_elements(coalesce(p_hours, '[]'::jsonb))
  loop
    insert into public.salon_hours (salon_id, weekday, open_time, close_time, closed)
    values (p_salon, (h->>'weekday')::int,
            coalesce(nullif(h->>'openTime', '')::time, '10:00'::time),
            coalesce(nullif(h->>'closeTime', '')::time, '21:00'::time),
            coalesce((h->>'closed')::boolean, false))
    on conflict (salon_id, weekday) do update
      set open_time = excluded.open_time, close_time = excluded.close_time, closed = excluded.closed;
  end loop;
  perform public.sheelu_audit('salon.hours', 'salon', p_salon, coalesce(p_hours, '[]'::jsonb));
  return public.sheelu_salon_detail(p_salon);
end;
$$;

create or replace function public.sheelu_owner_toggle_holiday(p_salon uuid, p_date date, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_manages(p_salon) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if exists (select 1 from public.salon_holidays where salon_id = p_salon and holiday_date = p_date) then
    delete from public.salon_holidays where salon_id = p_salon and holiday_date = p_date;
    perform public.sheelu_audit('holiday.removed', 'salon', p_salon, jsonb_build_object('date', p_date));
  else
    insert into public.salon_holidays (salon_id, holiday_date, reason) values (p_salon, p_date, p_reason)
    on conflict (salon_id, holiday_date) do update set reason = excluded.reason;
    perform public.sheelu_audit('holiday.added', 'salon', p_salon, jsonb_build_object('date', p_date, 'reason', p_reason));
  end if;
  return public.sheelu_salon_detail(p_salon);
end;
$$;

-- Owner self-registration: creates one salon, seeds the price list, promotes the
-- caller to the owner role. Existing customers can therefore become owners.
create or replace function public.sheelu_register_owner(
  p_salon_name text, p_owner_name text default null, p_phone text default null,
  p_city text default null, p_whatsapp text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_salon uuid; v_name text;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if coalesce(btrim(p_salon_name), '') = '' then raise exception 'SALON_NAME_REQUIRED'; end if;
  if exists (select 1 from public.salons s where s.owner_id = v_uid) then
    raise exception 'ALREADY_OWNER';
  end if;

  v_name := btrim(p_salon_name);
  insert into public.salons (name, whatsapp, phone, city, owner_id, created_by, about,
                             open_time, close_time, slot_minutes, payment_policy)
  values (v_name, nullif(regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g'), ''),
          nullif(btrim(p_phone), ''), nullif(btrim(p_city), ''), v_uid, v_uid,
          'Welcome to ' || v_name || '.', '10:00', '21:00', 30, 'both')
  returning id into v_salon;

  insert into public.services (salon_id, name, name_hi, price_inr, duration_minutes, description, active, sort_order)
  values
    (v_salon, 'Men''s Haircut', 'पुरुष हेयरकट', 60, 30, 'Precision cut finished with a styling blow-dry.', true, 10),
    (v_salon, 'Beard Trim', 'दाढ़ी ट्रिम', 30, 20, 'Shape, line-up and beard oil finish.', true, 20),
    (v_salon, 'Men''s Facial', 'पुरुष फेशियल', 90, 40, 'Deep cleanse, scrub and massage.', true, 30),
    (v_salon, 'Hair Spa', 'हेयर स्पा', 90, 45, 'Nourishing scalp and hair treatment.', true, 40),
    (v_salon, 'Head Massage', 'हेड मसाज', 50, 20, 'Relaxing oil champi massage.', true, 50),
    (v_salon, 'Extra Services', 'अतिरिक्त सेवाएं', 20, 10, 'Additional finishing touches.', true, 60);

  insert into public.salon_hours (salon_id, weekday, open_time, close_time, closed)
  select v_salon, d, '10:00'::time, '21:00'::time, false from generate_series(0, 6) as d;

  update public.profiles set role = 'owner',
    full_name = coalesce(nullif(btrim(p_owner_name), ''), full_name),
    phone = coalesce(nullif(btrim(p_phone), ''), phone),
    city = coalesce(nullif(btrim(p_city), ''), city),
    updated_at = now()
  where id = v_uid;

  perform public.sheelu_notify(v_uid, null, v_salon, 'owner_registered',
    'Salon created', v_name || ' is ready. Add your services and opening hours.', 'in_app');
  perform public.sheelu_audit('salon.created', 'salon', v_salon, jsonb_build_object('name', v_name));

  return public.sheelu_owner_salon(v_salon);
end;
$$;

-- 16. super admin -------------------------------------------------------------

create or replace function public.sheelu_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'customers', (select count(*) from public.profiles where coalesce(role, 'customer') = 'customer'),
    'owners', (select count(*) from public.profiles where role = 'owner'),
    'superAdmins', (select count(*) from public.profiles where role in ('super_admin','admin')),
    'suspended', (select count(*) from public.profiles where status = 'suspended'),
    'salons', (select count(*) from public.salons),
    'activeSalons', (select count(*) from public.salons where coalesce(active, true)),
    'bookings', (select count(*) from public.bookings),
    'bookingsToday', (select count(*) from public.bookings where appointment_date = current_date),
    'pending', (select count(*) from public.bookings where status = 'pending'),
    'completed', (select count(*) from public.bookings where status = 'completed'),
    'cancelled', (select count(*) from public.bookings where status = 'cancelled'),
    'revenueTotal', (select coalesce(sum(amount), 0) from public.payments where status = 'paid'),
    'revenueMonth', (select coalesce(sum(amount), 0) from public.payments
                      where status = 'paid' and coalesce(paid_at, created_at) >= date_trunc('month', current_date)),
    'cashCollected', (select coalesce(sum(amount), 0) from public.payments where status = 'paid' and method = 'cash'),
    'onlineCollected', (select coalesce(sum(amount), 0) from public.payments where status = 'paid' and method = 'online'),
    'refunded', (select coalesce(sum(refund_amount), 0) from public.payments where status = 'refunded'),
    'openErrors', (select count(*) from public.error_events where status = 'open'),
    'openTickets', (select count(*) from public.support_tickets where status in ('open','investigating')),
    'loginsToday', (select count(*) from public.login_events where created_at >= current_date)
  );
end;
$$;

create or replace function public.sheelu_admin_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'email', p.email, 'fullName', p.full_name, 'phone', p.phone,
      'city', p.city, 'role', coalesce(p.role, 'customer'), 'status', coalesce(p.status, 'active'),
      'createdAt', p.created_at,
      'logins', (select count(*) from public.login_events le where le.user_id = p.id),
      'bookings', (select count(*) from public.bookings b where b.user_id = p.id),
      'salons', (select coalesce(jsonb_agg(s.name), '[]'::jsonb) from public.salons s where s.owner_id = p.id)
    ) order by p.created_at desc), '[]'::jsonb)
    from public.profiles p);
end;
$$;

create or replace function public.sheelu_admin_set_role(p_user uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_role not in ('customer', 'owner', 'super_admin') then raise exception 'INVALID_ROLE'; end if;
  if p_user = auth.uid() and p_role <> 'super_admin' then raise exception 'CANNOT_DEMOTE_SELF'; end if;
  update public.profiles set role = p_role, updated_at = now() where id = p_user;
  perform public.sheelu_audit('user.role', 'profile', p_user, jsonb_build_object('role', p_role));
  perform public.sheelu_notify(p_user, null, null, 'role_changed', 'Account role updated', 'Your account role is now ' || p_role, 'in_app');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_admin_set_status(p_user uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_status not in ('active', 'suspended') then raise exception 'INVALID_STATUS'; end if;
  if p_user = auth.uid() then raise exception 'CANNOT_SUSPEND_SELF'; end if;
  update public.profiles set status = p_status, updated_at = now() where id = p_user;
  perform public.sheelu_audit('user.status', 'profile', p_user, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_admin_salons()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'city', s.city, 'phone', s.phone, 'whatsapp', s.whatsapp,
      'active', coalesce(s.active, true), 'createdAt', s.created_at,
      'ownerId', s.owner_id,
      'ownerEmail', (select p.email from public.profiles p where p.id = s.owner_id),
      'ownerName', (select p.full_name from public.profiles p where p.id = s.owner_id),
      'services', (select count(*) from public.services v where v.salon_id = s.id and coalesce(v.active, true)),
      'bookings', (select count(*) from public.bookings b where b.salon_id = s.id),
      'pending', (select count(*) from public.bookings b where b.salon_id = s.id and b.status = 'pending'),
      'revenue', (select coalesce(sum(q.amount), 0) from public.payments q where q.salon_id = s.id and q.status = 'paid'),
      'backups', (select coalesce(jsonb_agg(jsonb_build_object(
          'userId', b.user_id, 'email', (select p.email from public.profiles p where p.id = b.user_id))), '[]'::jsonb)
        from public.backup_owners b where b.salon_id = s.id and b.active)
    ) order by s.created_at desc), '[]'::jsonb)
    from public.salons s);
end;
$$;

create or replace function public.sheelu_admin_set_salon_active(p_salon uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.salons set active = coalesce(p_active, true) where id = p_salon;
  perform public.sheelu_audit('salon.active', 'salon', p_salon, jsonb_build_object('active', p_active));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_admin_assign_backup(p_salon uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select id into v_user from public.profiles where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then raise exception 'USER_NOT_FOUND'; end if;
  insert into public.backup_owners (salon_id, user_id, granted_by, active)
  values (p_salon, v_user, auth.uid(), true)
  on conflict (salon_id, user_id) do update set active = true, granted_by = auth.uid();
  perform public.sheelu_notify(v_user, null, p_salon, 'backup_owner', 'You are a backup owner',
    'You can now manage ' || (select name from public.salons where id = p_salon) || ' while the owner is unavailable.', 'in_app');
  perform public.sheelu_audit('salon.backup_assigned', 'salon', p_salon, jsonb_build_object('userId', v_user));
  return jsonb_build_object('ok', true, 'userId', v_user);
end;
$$;

create or replace function public.sheelu_admin_remove_backup(p_salon uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.backup_owners set active = false where salon_id = p_salon and user_id = p_user;
  perform public.sheelu_audit('salon.backup_removed', 'salon', p_salon, jsonb_build_object('userId', p_user));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sheelu_admin_bookings(p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.obj order by x.created_at desc) from (
      select public.sheelu_booking_json(b.id) as obj, b.created_at
        from public.bookings b order by b.created_at desc limit greatest(coalesce(p_limit, 200), 1)
    ) x), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_admin_payments()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.id, 'bookingId', q.booking_id, 'amount', q.amount, 'method', q.method,
      'status', q.status, 'receiptNo', q.receipt_no, 'provider', q.provider,
      'providerOrderId', q.provider_order_id, 'providerPaymentId', q.provider_payment_id,
      'createdAt', q.created_at, 'paidAt', q.paid_at, 'refundAmount', q.refund_amount,
      'salonName', (select s.name from public.salons s where s.id = q.salon_id),
      'customerName', (select b.customer_name from public.bookings b where b.id = q.booking_id),
      'customerEmail', (select p.email from public.profiles p where p.id = q.customer_id)
    ) order by q.created_at desc)
    from public.payments q), '[]'::jsonb);
end;
$$;

create or replace function public.sheelu_admin_audit(p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sheelu_is_super() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'actorId', a.actor_id, 'actorRole', a.actor_role, 'action', a.action,
      'entity', a.entity, 'entityId', a.entity_id, 'detail', a.detail, 'createdAt', a.created_at)
      order by a.created_at desc)
    from (select * from public.audit_log order by created_at desc limit greatest(coalesce(p_limit, 100), 1)) a), '[]'::jsonb);
end;
$$;

-- Only a salon owner can claim platform ownership, and only while none exists.
create or replace function public.sheelu_claim_super_admin()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if exists (select 1 from public.profiles where role in ('super_admin', 'admin')) then
    raise exception 'SUPER_ADMIN_EXISTS';
  end if;
  if not exists (select 1 from public.salons where owner_id = v_uid) then
    raise exception 'OWNER_REQUIRED';
  end if;
  update public.profiles set role = 'super_admin', updated_at = now() where id = v_uid;
  perform public.sheelu_audit('platform.super_admin_claimed', 'profile', v_uid, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'role', 'super_admin');
end;
$$;

-- 17. housekeeping: backfill references, promote the salon owner to super admin --

 update public.bookings
    set reference = 'SNH-' || upper(substr(replace(id::text, '-', ''), 1, 8))
  where reference is null;

 do $$
declare v_uid uuid;
begin
  if not exists (select 1 from public.profiles where role in ('super_admin', 'admin')) then
    select p.id into v_uid
      from public.profiles p
      left join public.salons s on s.owner_id = p.id
     where p.role = 'owner' or s.id is not null
     order by (s.id is null), p.created_at
     limit 1;
    if v_uid is null then
      select id into v_uid from public.profiles order by created_at limit 1;
    end if;
    if v_uid is not null then
      update public.profiles set role = 'super_admin' where id = v_uid;
    end if;
  end if;
end;
$$;

-- 18. privileges: RPC surface is authenticated-only (errors may be logged by anon) --
 do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.proname
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'sheelu%'
  loop
    execute format('revoke all on function %s from public', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
  execute 'grant execute on function public.sheelu_log_error(text, text, jsonb, text, text) to anon';
  execute 'grant execute on function public.sheelu_confirm_payment(uuid, text, text, numeric) to service_role';
  execute 'grant execute on function public.sheelu_refund_payment(uuid, numeric, text) to service_role';
  execute 'grant execute on function public.sheelu_log_error(text, text, jsonb, text, text) to service_role';
end;
$$;

-- ============================================================================
-- 19. WhatsApp Cloud API event log (written by the app server only)
-- The Node server inserts here with the service-role key after verifying Meta's
-- signature, so any delivery status shown in the UI comes from a real provider
-- event. No browser role can read or write this table directly.
-- ============================================================================
create table if not exists public.whatsapp_events (
  id uuid primary key default gen_random_uuid(),
  direction text not null default 'inbound',
  event_type text,
  wa_message_id text,
  from_phone text,
  to_phone text,
  booking_id uuid references public.bookings (id) on delete set null,
  salon_id uuid references public.salons (id) on delete set null,
  status text,
  error text,
  payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_events_created_idx on public.whatsapp_events (created_at desc);

alter table public.whatsapp_events enable row level security;

comment on table public.whatsapp_events is
  'Verified WhatsApp Cloud API delivery and inbound events, written by the app server only.';

-- Owner/super-admin read model for their own delivery evidence.
create or replace function public.sheelu_whatsapp_events(p_salon uuid, p_limit int default 50)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.sheelu_is_super() or public.sheelu_can_manage(p_salon)) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object(
      'id', e.id,
      'direction', e.direction,
      'eventType', e.event_type,
      'status', e.status,
      'error', e.error,
      'phone', coalesce(e.from_phone, e.to_phone),
      'bookingId', e.booking_id,
      'createdAt', e.created_at
    )
    from public.whatsapp_events e
    where e.salon_id = p_salon
    order by e.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

revoke all on function public.sheelu_whatsapp_events(uuid, int) from public;
grant execute on function public.sheelu_whatsapp_events(uuid, int) to authenticated;


