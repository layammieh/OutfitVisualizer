-- Paste into Supabase > SQL Editor > Run. Safe to run more than once.

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  figure  jsonb not null default '{}'
);

create table if not exists public.garments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('top', 'bottom')),
  name       text not null check (char_length(name) between 1 and 60),
  image_path text not null,
  metrics    jsonb not null,
  fit        jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists garments_user on public.garments (user_id, created_at desc);

-- Deleting a garment keeps the outfit in the history, just without that piece.
create table if not exists public.outfits (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  worn_on    date not null,
  name       text not null default '' check (char_length(name) <= 60),
  top_id     uuid references public.garments (id) on delete set null,
  bottom_id  uuid references public.garments (id) on delete set null,
  top_fit    jsonb,
  bottom_fit jsonb,
  tucked     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists outfits_user on public.outfits (user_id, worn_on desc);

-- Each person can only touch their own rows.
alter table public.profiles enable row level security;
alter table public.garments enable row level security;
alter table public.outfits  enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own garments" on public.garments;
create policy "own garments" on public.garments for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own outfits" on public.outfits;
create policy "own outfits" on public.outfits for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.profiles, public.garments, public.outfits from anon;
grant select, insert, update, delete
  on public.profiles, public.garments, public.outfits to authenticated;

-- Private bucket for photos, stored as <user id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('garments', 'garments', false, 5242880, array['image/webp', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "own garment photos" on storage.objects;
create policy "own garment photos" on storage.objects for all to authenticated
  using (bucket_id = 'garments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'garments' and (storage.foldername(name))[1] = (select auth.uid())::text);
