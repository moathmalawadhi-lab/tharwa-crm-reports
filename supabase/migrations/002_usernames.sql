-- Accounts are created by the admin (no public sign-up). Everyone signs in with a username.

alter table public.profiles add column if not exists username text;
create unique index if not exists profiles_username_key on public.profiles (lower(username));

-- The existing admin gets a username.
update public.profiles set username = 'moath' where username is null and role = 'admin';

-- New accounts (made by the admin through the "users" function) carry their details in metadata.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from profiles where role = 'admin') into first_user;
  insert into profiles (id, email, full_name, username, role, status)
  values (new.id, coalesce(new.email, ''),
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          nullif(lower(new.raw_user_meta_data->>'username'), ''),
          case when first_user then 'admin'
               when new.raw_user_meta_data->>'role' = 'admin' then 'admin' else 'user' end,
          'active');
  return new;
end $$;

-- Anyone still waiting from the old sign-up flow becomes a normal, locked account the admin can open.
update public.profiles set status = 'disabled' where status = 'pending';
