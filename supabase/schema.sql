create extension if not exists pgcrypto;

create table if not exists public.admin_users (
	user_id uuid primary key references auth.users (id) on delete cascade,
	created_at timestamptz not null default now()
);

create table if not exists public.listings (
	id uuid primary key default gen_random_uuid(),
	name text not null check (char_length(name) between 2 and 90),
	platform text not null check (platform in ('PlayStation', 'Xbox', 'Mobile', 'PC')),
	rating integer not null check (rating between 1 and 9999),
	price numeric(12, 2) not null check (price >= 0),
	previous_price numeric(12, 2) check (previous_price is null or previous_price >= 0),
	currency text not null default 'USD' check (currency in ('USD', 'NGN', 'GBP', 'EUR')),
	tag text not null default 'Available',
	players text[] not null default '{}',
	includes text[] not null default '{}',
	questions text[] not null default array['Is it still available?', 'Can you share current screenshots?'],
	reviews jsonb not null default '[]' check (jsonb_typeof(reviews) = 'array'),
	description text not null default '',
	images text[] not null default '{}',
	record text not null default '',
	condition text not null default '',
	whatsapp_number text not null check (whatsapp_number ~ '^[0-9]{8,15}$'),
	status text not null default 'draft' check (status in ('draft', 'active', 'reserved', 'sold')),
	view_count integer not null default 0 check (view_count >= 0),
	seller_name text not null default '',
	seller_reply_time text not null default '',
	is_new_today boolean not null default false,
	sort_order integer not null default 0,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	constraint active_listings_have_images check (status not in ('active', 'reserved') or cardinality(images) > 0)
);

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

create or replace function public.is_touchline_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
	select exists (
		select 1 from public.admin_users where user_id = (select auth.uid())
	);
$$;

revoke all on function public.is_touchline_admin() from public;
grant execute on function public.is_touchline_admin() to anon, authenticated;

grant select on public.listings to anon, authenticated;
grant insert, update, delete on public.listings to authenticated;
grant select on public.marketplace_stats to anon, authenticated;
grant insert, update on public.marketplace_stats to authenticated;
grant insert on public.squad_requests, public.listing_reports to anon, authenticated;
grant select, update, delete on public.squad_requests, public.listing_reports to authenticated;
alter table public.admin_users enable row level security;
alter table public.listings enable row level security;
alter table public.squad_requests enable row level security;
alter table public.listing_reports enable row level security;
alter table public.marketplace_stats enable row level security;

drop policy if exists "Published listings are public" on public.listings;
create policy "Published listings are public"
	on public.listings for select
	using (status in ('active', 'reserved', 'sold') or public.is_touchline_admin());

drop policy if exists "Admins insert listings" on public.listings;
create policy "Admins insert listings"
	on public.listings for insert to authenticated
	with check (public.is_touchline_admin());

drop policy if exists "Admins update listings" on public.listings;
create policy "Admins update listings"
	on public.listings for update to authenticated
	using (public.is_touchline_admin())
	with check (public.is_touchline_admin());

drop policy if exists "Admins delete listings" on public.listings;
create policy "Admins delete listings"
	on public.listings for delete to authenticated
	using (public.is_touchline_admin());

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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-images', 'listing-images', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set
	public = excluded.public,
	file_size_limit = excluded.file_size_limit,
	allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Listing images are public" on storage.objects;
create policy "Listing images are public"
	on storage.objects for select
	using (bucket_id = 'listing-images');

drop policy if exists "Admins upload listing images" on storage.objects;
create policy "Admins upload listing images"
	on storage.objects for insert to authenticated
	with check (bucket_id = 'listing-images' and public.is_touchline_admin());

drop policy if exists "Admins update listing images" on storage.objects;
create policy "Admins update listing images"
	on storage.objects for update to authenticated
	using (bucket_id = 'listing-images' and public.is_touchline_admin())
	with check (bucket_id = 'listing-images' and public.is_touchline_admin());

drop policy if exists "Admins delete listing images" on storage.objects;
create policy "Admins delete listing images"
	on storage.objects for delete to authenticated
	using (bucket_id = 'listing-images' and public.is_touchline_admin());

do $$
begin
	if not exists (
		select 1 from pg_publication_tables
		where pubname = 'supabase_realtime'
		  and schemaname = 'public'
		  and tablename = 'listings'
	) then
		alter publication supabase_realtime add table public.listings;
	end if;
end;
$$;