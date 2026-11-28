-- RECLAIM DATABASE SETUP
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New query.
-- It creates profiles, reports, claims, Row Level Security and image storage policies.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Community member' check (char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('lost','found')),
  item_name text not null check (char_length(item_name) between 2 and 80),
  category text not null check (category in ('Electronics','Accessories','Documents','Clothing','Books','Other')),
  event_date date not null,
  location text not null check (char_length(location) between 2 and 100),
  description text not null default '' check (char_length(description) <= 700),
  image_path text,
  status text not null default 'open' check (status in ('open','resolved','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.claims (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  claimant_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(message) between 10 and 700),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  unique (report_id, claimant_id)
);

create index if not exists reports_open_created_idx on public.reports(status, created_at desc);
create index if not exists reports_user_idx on public.reports(user_id);
create index if not exists claims_claimant_idx on public.claims(claimant_id);
create index if not exists claims_owner_idx on public.claims(owner_id);

-- Create a profile automatically when a new Auth user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), 'Community member')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.reports enable row level security;
alter table public.claims enable row level security;


-- Prevent a report owner from rewriting who submitted a claim or which report it concerns.
create or replace function public.protect_claim_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.report_id <> old.report_id
     or new.claimant_id <> old.claimant_id
     or new.owner_id <> old.owner_id
     or new.message <> old.message then
    raise exception 'Claim identity and message cannot be changed after submission';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_claim_identity_trigger on public.claims;
create trigger protect_claim_identity_trigger
before update on public.claims
for each row execute procedure public.protect_claim_identity();

-- Profiles: a signed-in user can read basic names and edit only their own profile.
drop policy if exists "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles"
on public.profiles for select to authenticated using (true);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
on public.profiles for insert to authenticated with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Reports: anyone can read open reports; only the owner can create/edit/delete their rows.
drop policy if exists "Anyone can read open reports" on public.reports;
create policy "Anyone can read open reports"
on public.reports for select to anon, authenticated using (status = 'open' or auth.uid() = user_id);

drop policy if exists "Signed-in users can create own reports" on public.reports;
create policy "Signed-in users can create own reports"
on public.reports for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Owners can update own reports" on public.reports;
create policy "Owners can update own reports"
on public.reports for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owners can delete own reports" on public.reports;
create policy "Owners can delete own reports"
on public.reports for delete to authenticated using (auth.uid() = user_id);

-- Claims: claimant and report owner can read a claim. Claimant creates; report owner reviews.
drop policy if exists "Involved users can read claims" on public.claims;
create policy "Involved users can read claims"
on public.claims for select to authenticated
using (auth.uid() = claimant_id or auth.uid() = owner_id);

drop policy if exists "Signed-in users can submit claims" on public.claims;
create policy "Signed-in users can submit claims"
on public.claims for insert to authenticated
with check (
  auth.uid() = claimant_id
  and claimant_id <> owner_id
  and exists (
    select 1 from public.reports r
    where r.id = report_id and r.user_id = owner_id and r.type = 'found' and r.status = 'open'
  )
);

drop policy if exists "Report owners can review claims" on public.claims;
create policy "Report owners can review claims"
on public.claims for update to authenticated
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id and status in ('approved','rejected'));

-- Private-by-default image bucket. Public report photos are readable; uploads/deletes are owner-folder scoped.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-images', 'report-images', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 4194304,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Anyone can view report images" on storage.objects;
create policy "Anyone can view report images"
on storage.objects for select to anon, authenticated
using (bucket_id = 'report-images');

drop policy if exists "Users upload images to own folder" on storage.objects;
create policy "Users upload images to own folder"
on storage.objects for insert to authenticated
with check (bucket_id = 'report-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users update images in own folder" on storage.objects;
create policy "Users update images in own folder"
on storage.objects for update to authenticated
using (bucket_id = 'report-images' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'report-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users delete images in own folder" on storage.objects;
create policy "Users delete images in own folder"
on storage.objects for delete to authenticated
using (bucket_id = 'report-images' and (storage.foldername(name))[1] = auth.uid()::text);
