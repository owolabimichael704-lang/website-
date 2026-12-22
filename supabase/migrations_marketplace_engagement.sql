alter table public.listings
  add column if not exists is_verified boolean not null default false;

create table if not exists public.listing_interest (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  whatsapp_taps integer not null default 0 check (whatsapp_taps >= 0),
  updated_at timestamptz not null default now()
);
alter table public.listing_interest enable row level security;
revoke all on public.listing_interest from public, anon, authenticated;
grant select, insert, update, delete on public.listing_interest to service_role;

create or replace function public.increment_listing_whatsapp_tap(p_listing_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  tap_count integer;
begin
  if not exists (
    select 1 from public.listings
    where id = p_listing_id and status in ('active', 'reserved')
  ) then
    return 0;
  end if;

  insert into public.listing_interest (listing_id, whatsapp_taps)
  values (p_listing_id, 1)
  on conflict (listing_id) do update
    set whatsapp_taps = public.listing_interest.whatsapp_taps + 1,
        updated_at = now()
  returning whatsapp_taps into tap_count;
  return tap_count;
end;
$$;
revoke all on function public.increment_listing_whatsapp_tap(uuid) from public;
grant execute on function public.increment_listing_whatsapp_tap(uuid) to anon, authenticated;

create or replace function public.get_listing_interest_stats()
returns table (
  listing_id uuid,
  view_count bigint,
  whatsapp_taps integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_touchline_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
    select l.id, l.view_count::bigint, coalesce(i.whatsapp_taps, 0)
    from public.listings l
    left join public.listing_interest i on i.listing_id = l.id
    where l.status in ('active', 'reserved', 'sold')
    order by coalesce(i.whatsapp_taps, 0) desc, l.view_count desc;
end;
$$;
revoke all on function public.get_listing_interest_stats() from public, anon;
grant execute on function public.get_listing_interest_stats() to authenticated;

alter table public.account_submissions
  add column if not exists duplicate_of uuid references public.account_submissions(id) on delete set null,
  add column if not exists duplicate_image_count integer not null default 0 check (duplicate_image_count >= 0);

create table if not exists public.submission_image_fingerprints (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  submission_id uuid not null references public.account_submissions(id) on delete cascade,
  object_path text not null,
  created_at timestamptz not null default now()
);
create index if not exists submission_image_fingerprints_submission_idx
  on public.submission_image_fingerprints (submission_id);
alter table public.submission_image_fingerprints enable row level security;
revoke all on public.submission_image_fingerprints from public, anon, authenticated;
grant select, insert, delete on public.submission_image_fingerprints to service_role;

create or replace function public.finalize_account_submission(
  p_submission_id uuid,
  p_fingerprints jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_submission public.account_submissions%rowtype;
  item jsonb;
  duplicate_id uuid;
  prior_submission_id uuid;
  duplicate_count integer := 0;
begin
  if coalesce(jsonb_typeof(p_fingerprints), '') <> 'array' then
    raise exception 'Image fingerprints must be an array';
  end if;

  select * into current_submission
  from public.account_submissions
  where id = p_submission_id
  for update;
  if not found or current_submission.status <> 'uploading' then
    raise exception 'Uploading submission not found';
  end if;

  for item in select value from jsonb_array_elements(p_fingerprints)
  loop
    if coalesce(item->>'sha256', '') !~ '^[0-9a-f]{64}$'
      or not exists (
        select 1
        from jsonb_array_elements(current_submission.media_metadata) as media(value)
        where media.value->>'path' = item->>'path'
          and coalesce((media.value->>'isImage')::boolean, false)
      ) then
      raise exception 'Invalid screenshot fingerprint';
    end if;

    perform pg_advisory_xact_lock(hashtext(item->>'sha256'));

    select fingerprint.submission_id into prior_submission_id
    from public.submission_image_fingerprints fingerprint
    join public.account_submissions prior
      on prior.id = fingerprint.submission_id
    where fingerprint.sha256 = item->>'sha256'
      and fingerprint.submission_id <> p_submission_id
      and prior.status in ('pending', 'approved', 'rejected')
    order by prior.created_at asc
    limit 1;

    if found then
      duplicate_id := coalesce(duplicate_id, prior_submission_id);
      duplicate_count := duplicate_count + 1;
    else
      insert into public.submission_image_fingerprints (sha256, submission_id, object_path)
      values (item->>'sha256', p_submission_id, item->>'path')
      on conflict (sha256) do nothing;
    end if;
  end loop;

  update public.account_submissions
  set status = 'pending',
      duplicate_of = duplicate_id,
      duplicate_image_count = duplicate_count
  where id = p_submission_id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', duplicate_count > 0,
    'duplicate_of', duplicate_id,
    'duplicate_image_count', duplicate_count
  );
end;
$$;
revoke all on function public.finalize_account_submission(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_account_submission(uuid, jsonb) to service_role;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
