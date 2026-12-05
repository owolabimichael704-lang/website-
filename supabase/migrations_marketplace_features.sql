alter table public.listings
  add column if not exists previous_price numeric(12, 2) check (previous_price is null or previous_price >= 0),
  add column if not exists includes text[] not null default '{}',
  add column if not exists questions text[] not null default array['Is it still available?', 'Can you share current screenshots?'],
  add column if not exists reviews jsonb not null default '[]' check (jsonb_typeof(reviews) = 'array'),
  add column if not exists view_count integer not null default 0,
  add column if not exists seller_name text not null default '',
  add column if not exists seller_reply_time text not null default '',
  add column if not exists is_new_today boolean not null default false;

alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings drop constraint if exists status_check;
alter table public.listings
  add constraint listings_status_check check (status in ('draft', 'active', 'reserved', 'sold'));
alter table public.listings drop constraint if exists active_listings_have_images;
alter table public.listings
  add constraint active_listings_have_images check (status not in ('active', 'reserved') or cardinality(images) > 0);

create table if not exists public.squad_requests (
  id uuid primary key default gen_random_uuid(),
  request_text text not null check (char_length(request_text) between 2 and 500),
  contact text not null check (char_length(contact) between 8 and 24),
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  reason text not null check (char_length(reason) between 2 and 600),
  status text not null default 'new' check (status in ('new', 'reviewing', 'resolved')),
  created_at timestamptz not null default now()
);

create table if not exists public.marketplace_stats (
  id text primary key default 'main' check (id = 'main'),
  completed_deals integer check (completed_deals is null or completed_deals >= 0),
  buyer_rating numeric(2, 1) check (buyer_rating is null or buyer_rating between 0 and 5),
  buyer_rating_count integer not null default 0 check (buyer_rating_count >= 0),
  updated_at timestamptz not null default now()
);
insert into public.marketplace_stats (id) values ('main') on conflict (id) do nothing;

update public.listings
set previous_price = 25000
where lower(name) = lower('Ronaldo Id')
  and currency = 'NGN'
  and price < 25000
  and previous_price is null;

alter table public.squad_requests
  add column if not exists contact text,
  add column if not exists status text not null default 'new';
alter table public.squad_requests drop constraint if exists squad_requests_status_check;
alter table public.squad_requests
  add constraint squad_requests_status_check check (status in ('new', 'contacted', 'closed'));

alter table public.listing_reports
  add column if not exists status text not null default 'new';
alter table public.listing_reports drop constraint if exists listing_reports_status_check;
alter table public.listing_reports
  add constraint listing_reports_status_check check (status in ('new', 'reviewing', 'resolved'));

grant insert on public.squad_requests, public.listing_reports to anon, authenticated;
grant select, update, delete on public.squad_requests, public.listing_reports to authenticated;
grant select on public.marketplace_stats to anon, authenticated;
grant insert, update on public.marketplace_stats to authenticated;
alter table public.squad_requests enable row level security;
alter table public.listing_reports enable row level security;
alter table public.marketplace_stats enable row level security;

drop policy if exists "Visitors submit squad requests" on public.squad_requests;
create policy "Visitors submit squad requests"
  on public.squad_requests for insert to anon, authenticated
  with check (status = 'new');
drop policy if exists "Admins review squad requests" on public.squad_requests;
create policy "Admins review squad requests"
  on public.squad_requests for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

drop policy if exists "Visitors submit listing reports" on public.listing_reports;
create policy "Visitors submit listing reports"
  on public.listing_reports for insert to anon, authenticated
  with check (status = 'new');
drop policy if exists "Admins review listing reports" on public.listing_reports;
create policy "Admins review listing reports"
  on public.listing_reports for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

drop policy if exists "Marketplace stats are public" on public.marketplace_stats;
create policy "Marketplace stats are public"
  on public.marketplace_stats for select
  using (true);
drop policy if exists "Admins manage marketplace stats" on public.marketplace_stats;
create policy "Admins manage marketplace stats"
  on public.marketplace_stats for all to authenticated
  using (public.is_touchline_admin())
  with check (public.is_touchline_admin());

drop policy if exists "Published listings are public" on public.listings;
create policy "Published listings are public"
  on public.listings for select
  using (status in ('active', 'reserved', 'sold') or public.is_touchline_admin());

create or replace function public.increment_listing_view(listing_id_input uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.listings
  set view_count = view_count + 1
  where id = listing_id_input and status in ('active', 'reserved', 'sold')
  returning view_count into updated_count;
  return coalesce(updated_count, 0);
end;
$$;

revoke all on function public.increment_listing_view(uuid) from public;
grant execute on function public.increment_listing_view(uuid) to anon, authenticated;