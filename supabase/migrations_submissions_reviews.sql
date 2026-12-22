alter table public.listings
  alter column rating drop not null;
alter table public.listings
  drop constraint if exists listings_rating_check;
alter table public.listings
  add constraint listings_rating_check check (rating is null or rating between 1 and 9999);

create table if not exists public.account_submissions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 90),
  platform text not null check (platform in ('Mobile', 'PlayStation', 'Xbox', 'PC')),
  rating integer check (rating is null or rating between 1 and 9999),
  description text not null default '' check (char_length(description) <= 500),
  price numeric(12, 2) not null check (price >= 0),
  seller_name text not null check (char_length(seller_name) between 2 and 100),
  seller_email text not null check (char_length(seller_email) <= 254),
  seller_whatsapp text not null check (seller_whatsapp ~ '^234[789][0-9]{9}$'),
  images text[] not null default '{}',
  video_path text,
  media_metadata jsonb not null default '[]'::jsonb check (jsonb_typeof(media_metadata) = 'array'),
  status text not null default 'pending' check (status in ('uploading', 'pending', 'approved', 'rejected', 'failed')),
  rejection_reason text,
  listing_id uuid references public.listings(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists account_submissions_status_created_at_idx
  on public.account_submissions (status, created_at desc);
alter table public.account_submissions enable row level security;
revoke all on public.account_submissions from anon, authenticated;
grant select, update, delete on public.account_submissions to authenticated;
grant select, insert, update, delete on public.account_submissions to service_role;

drop policy if exists "Admins review account submissions" on public.account_submissions;
create policy "Admins review account submissions"
  on public.account_submissions for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

create table if not exists public.submission_rate_limits (
  ip_hash text primary key check (char_length(ip_hash) = 64),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);
alter table public.submission_rate_limits enable row level security;
revoke all on public.submission_rate_limits from anon, authenticated;

create or replace function public.consume_submission_rate_limit(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
begin
  insert into public.submission_rate_limits (ip_hash, window_started_at, request_count)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when public.submission_rate_limits.window_started_at < now() - interval '1 hour' then now()
          else public.submission_rate_limits.window_started_at
        end,
        request_count = case
          when public.submission_rate_limits.window_started_at < now() - interval '1 hour' then 1
          else public.submission_rate_limits.request_count + 1
        end,
        updated_at = now()
  returning request_count into current_count;
  return current_count <= 3;
end;
$$;

revoke all on function public.consume_submission_rate_limit(text) from public, anon, authenticated;
grant execute on function public.consume_submission_rate_limit(text) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'submission-media',
  'submission-media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins view submission media" on storage.objects;
create policy "Admins view submission media"
  on storage.objects for select to authenticated
  using (bucket_id = 'submission-media' and public.is_touchline_admin());

drop policy if exists "Admins manage submission media" on storage.objects;
create policy "Admins manage submission media"
  on storage.objects for all to authenticated
  using (bucket_id = 'submission-media' and public.is_touchline_admin())
  with check (bucket_id = 'submission-media' and public.is_touchline_admin());

create table if not exists public.marketplace_settings (
  id text primary key default 'main' check (id = 'main'),
  contact_target text not null default 'seller' check (contact_target in ('seller', 'owner')),
  owner_whatsapp_number text not null default '2348119825949'
    check (owner_whatsapp_number ~ '^[0-9]{8,15}$'),
  updated_at timestamptz not null default now()
);
insert into public.marketplace_settings (id) values ('main') on conflict (id) do nothing;
grant select on public.marketplace_settings to anon, authenticated;
grant insert, update on public.marketplace_settings to authenticated;
alter table public.marketplace_settings enable row level security;
drop policy if exists "Marketplace contact setting is public" on public.marketplace_settings;
create policy "Marketplace contact setting is public"
  on public.marketplace_settings for select using (true);
drop policy if exists "Admins manage marketplace contact setting" on public.marketplace_settings;
create policy "Admins manage marketplace contact setting"
  on public.marketplace_settings for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

create table if not exists public.buyer_reviews (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  review_text text not null check (char_length(review_text) between 2 and 1000),
  rating integer check (rating is null or rating between 1 and 5),
  screenshot_url text,
  review_date date not null default current_date,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists buyer_reviews_visible_date_idx
  on public.buyer_reviews (is_visible, review_date desc);
alter table public.buyer_reviews enable row level security;
grant select on public.buyer_reviews to anon, authenticated;
grant insert, update, delete on public.buyer_reviews to authenticated;
drop policy if exists "Visible buyer reviews are public" on public.buyer_reviews;
create policy "Visible buyer reviews are public"
  on public.buyer_reviews for select
  using (is_visible or public.is_touchline_admin());
drop policy if exists "Admins manage buyer reviews" on public.buyer_reviews;
create policy "Admins manage buyer reviews"
  on public.buyer_reviews for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

create or replace function public.approve_account_submission(p_submission_id uuid, p_listing jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_listing_id uuid := coalesce(nullif(p_listing->>'id', '')::uuid, gen_random_uuid());
  submission_created_at timestamptz;
begin
  if not public.is_touchline_admin() then
    raise exception 'Administrator access required';
  end if;

  select created_at into submission_created_at
  from public.account_submissions
  where id = p_submission_id and status = 'pending'
  for update;
  if not found then
    raise exception 'Pending submission not found';
  end if;

  insert into public.listings (
    id, name, platform, rating, price, currency, tag, players, includes,
    questions, reviews, description, images, record, condition, whatsapp_number,
    status, view_count, seller_name, seller_reply_time, is_new_today, sort_order,
    created_at, updated_at
  ) values (
    created_listing_id,
    p_listing->>'name',
    p_listing->>'platform',
    nullif(p_listing->>'rating', '')::integer,
    (p_listing->>'price')::numeric,
    'NGN',
    'Available',
    coalesce(array(select jsonb_array_elements_text(p_listing->'players')), '{}'),
    coalesce(array(select jsonb_array_elements_text(p_listing->'includes')), '{}'),
    coalesce(array(select jsonb_array_elements_text(p_listing->'questions')), array['Is it still available?', 'Can you share current screenshots?']),
    '[]'::jsonb,
    coalesce(p_listing->>'description', ''),
    coalesce(array(select jsonb_array_elements_text(p_listing->'images')), '{}'),
    '',
    'Seller-provided account',
    p_listing->>'whatsapp_number',
    'active',
    0,
    p_listing->>'seller_name',
    '',
    false,
    0,
    submission_created_at,
    now()
  );

  update public.account_submissions
  set status = 'approved', listing_id = created_listing_id, reviewed_at = now()
  where id = p_submission_id;
  return created_listing_id;
end;
$$;

revoke all on function public.approve_account_submission(uuid, jsonb) from public, anon;
grant execute on function public.approve_account_submission(uuid, jsonb) to authenticated;
