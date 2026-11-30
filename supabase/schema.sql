-- Tharwa CRM Reports — Supabase schema
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Safe to re-run (idempotent where possible).

create extension if not exists pgcrypto;

-- ───────────────────────── Tables ─────────────────────────

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  role        text not null default 'user'    check (role in ('admin','user')),
  status      text not null default 'pending' check (status in ('pending','active','disabled')),
  created_at  timestamptz not null default now()
);

-- One row per section of the tool. `kind` tells the worker which code runs it.
create table if not exists public.sections (
  key               text primary key,
  kind              text not null,
  name              text not null,
  description       text not null default '',
  enabled           boolean not null default true,
  supports_range    boolean not null default false,
  sort              int not null default 0,
  schedule_enabled  boolean not null default true,
  schedule_dow      int not null default 0 check (schedule_dow between 0 and 6), -- 0 = Sunday (Kuwait time)
  schedule_hour     int not null default 7 check (schedule_hour between 0 and 23)
);

create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  section_key   text not null references public.sections(key) on update cascade,
  title         text not null,
  period_start  date not null,
  period_end    date not null,
  kind          text not null check (kind in ('scheduled','custom')),
  status        text not null default 'pending' check (status in ('pending','running','done','failed')),
  requested_by  uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  error         text,
  item_count    int,
  data          jsonb,
  constraint period_ok check (period_end >= period_start)
);
create index if not exists reports_section_idx on public.reports (section_key, created_at desc);
create index if not exists reports_status_idx  on public.reports (status);

-- ───────────────────────── Default sections ─────────────────────────

insert into public.sections (key, kind, name, description, supports_range, sort)
values
  ('deaths',   'deaths',   'وفيات',              'أسماء المتوفين في الكويت من الصحف اليومية', true,  1),
  ('insiders', 'insiders', 'الأشخاص المطلعين',   'القائمة الكاملة للأشخاص المطلعين في الشركات المدرجة — بورصة الكويت', false, 2)
on conflict (key) do nothing;

-- ───────────────────────── Helpers ─────────────────────────

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active');
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and role = 'admin');
$$;

-- New sign-up → profile. The very first account becomes the admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from profiles where role = 'admin') into first_user;
  insert into profiles (id, email, full_name, role, status)
  values (new.id, coalesce(new.email,''), coalesce(new.raw_user_meta_data->>'full_name',''),
          case when first_user then 'admin' else 'user' end,
          case when first_user then 'active' else 'pending' end);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── Admin RPCs ─────────────────────────

-- Activate / disable a user (admin only). Admins cannot disable themselves.
create or replace function public.admin_set_status(target uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if target = auth.uid() then raise exception 'cannot change your own status'; end if;
  if new_status not in ('active','disabled','pending') then raise exception 'bad status'; end if;
  update profiles set status = new_status where id = target and role <> 'admin';
end $$;

-- Hand the admin role to another active user; the caller becomes a normal user.
create or replace function public.transfer_admin(target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if target = auth.uid() then raise exception 'already admin'; end if;
  if not exists (select 1 from profiles where id = target and status = 'active') then
    raise exception 'target must be an active user';
  end if;
  update profiles set role = 'admin' where id = target;
  update profiles set role = 'user'  where id = auth.uid();
end $$;

-- Remove a user's account entirely (admin only).
create or replace function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if target = auth.uid() then raise exception 'cannot delete yourself'; end if;
  delete from auth.users where id = target and id not in (select id from public.profiles where role = 'admin');
end $$;

-- ───────────────────────── Row-level security ─────────────────────────

alter table public.profiles     enable row level security;
alter table public.sections     enable row level security;
alter table public.reports      enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or is_admin());

drop policy if exists profiles_self_name on public.profiles;
create policy profiles_self_name on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
-- column guard: users may only change their own name
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

drop policy if exists sections_read on public.sections;
create policy sections_read on public.sections for select using (is_active());

drop policy if exists sections_admin on public.sections;
create policy sections_admin on public.sections for all using (is_admin()) with check (is_admin());

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select using (
  is_admin()
  or (is_active() and kind = 'scheduled')
  or (is_active() and requested_by = auth.uid())
);

-- Users may request a custom date-range report for a section that allows it.
drop policy if exists reports_request on public.reports;
create policy reports_request on public.reports for insert with check (
  is_active()
  and requested_by = auth.uid()
  and status = 'pending'
  and data is null
  and (
    is_admin()
    or (kind = 'custom' and exists (select 1 from sections s where s.key = section_key and s.enabled and s.supports_range))
  )
  and period_end - period_start <= 92
);

drop policy if exists reports_admin_delete on public.reports;
create policy reports_admin_delete on public.reports for delete using (is_admin());

-- Live updates for the report list
do $$ begin
  alter publication supabase_realtime add table public.reports;
exception when others then null; end $$;
