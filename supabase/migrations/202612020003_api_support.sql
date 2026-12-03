create table public.api_rate_limit_windows (
  key_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);

create table public.api_idempotency_records (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  route text not null,
  idempotency_key text not null,
  request_hash text not null,
  resource_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, route, idempotency_key)
);

alter table public.api_idempotency_records enable row level security;
revoke all on public.api_idempotency_records from public, anon, authenticated;

alter table public.api_rate_limit_windows enable row level security;
revoke all on public.api_rate_limit_windows from public, anon, authenticated;
create index api_rate_limit_windows_updated_idx
on public.api_rate_limit_windows(updated_at);

create or replace function public.consume_api_rate_limit(
  p_key_hash text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  now_at timestamptz := clock_timestamp();
  current_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;
  if p_key_hash !~ '^[a-f0-9]{64}$'
     or p_max_requests < 1
     or p_window_seconds < 1 then
    raise exception 'invalid rate limit parameters';
  end if;

  delete from public.api_rate_limit_windows
  where updated_at < now_at - interval '1 day';

  insert into public.api_rate_limit_windows (key_hash, window_started_at, request_count, updated_at)
  values (p_key_hash, now_at, 1, now_at)
  on conflict (key_hash) do update
  set window_started_at = case
        when api_rate_limit_windows.window_started_at
          <= now_at - make_interval(secs => p_window_seconds)
        then now_at
        else api_rate_limit_windows.window_started_at
      end,
      request_count = case
        when api_rate_limit_windows.window_started_at
          <= now_at - make_interval(secs => p_window_seconds)
        then 1
        else api_rate_limit_windows.request_count + 1
      end,
      updated_at = now_at
  returning request_count into current_count;

  return current_count <= p_max_requests;
end;
$$;

revoke all on function public.consume_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, integer, integer) to service_role;

create or replace function public.get_public_order_status(p_reference text)
returns table (
  order_reference text,
  status text,
  total_paid_ugx bigint,
  created_at timestamptz,
  paid_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select o.order_reference, o.status, o.total_paid_ugx, o.created_at, o.paid_at
  from public.orders o
  where p_reference ~ '^[A-Za-z0-9_-]{32,128}$'
    and o.order_reference = p_reference
  limit 1;
$$;

revoke all on function public.get_public_order_status(text) from public;
grant execute on function public.get_public_order_status(text) to anon, authenticated;

create or replace function public.get_ledger_totals(p_event_id uuid default null)
returns table (entry_type text, total_ugx text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  actor_role text;
begin
  select role::text into actor_role
  from public.profiles
  where id = auth.uid() and status = 'active';

  if actor_role is null then
    raise exception 'active account required';
  end if;
  if actor_role = 'organizer' then
    if p_event_id is null then
      return query
      select le.entry_type, sum(le.amount_ugx)::text
      from public.ledger_entries le
      where le.owner_type = 'organizer'
        and le.owner_id = auth.uid()
      group by le.entry_type;
      return;
    end if;
    if not public.owns_event(p_event_id) then
      raise exception 'event not found';
    end if;
  elsif actor_role not in ('admin', 'chief_admin') then
    raise exception 'platform staff or Organizer required';
  end if;

  return query
  select le.entry_type, sum(le.amount_ugx)::text
  from public.ledger_entries le
  where p_event_id is null or le.event_id = p_event_id
  group by le.entry_type;
end;
$$;

create or replace function public.get_payment_records(
  p_event_id uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  transaction_id uuid,
  order_reference text,
  event_id uuid,
  event_name text,
  amount_ugx bigint,
  status text,
  settlement_status text,
  created_at timestamptz,
  confirmed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  actor_role text;
begin
  select role::text into actor_role
  from public.profiles
  where id = auth.uid() and status = 'active';

  if actor_role is null or p_limit < 1 or p_limit > 100 or p_offset < 0 then
    raise exception 'valid active account and pagination required';
  end if;
  if p_event_id is null and actor_role not in ('admin', 'chief_admin') then
    raise exception 'platform staff required';
  end if;
  if p_event_id is not null
     and actor_role not in ('admin', 'chief_admin')
     and not public.owns_event(p_event_id) then
    raise exception 'event not found';
  end if;

  return query
  select pt.id, o.order_reference, e.id, e.name, pt.amount_ugx,
         pt.status, pt.settlement_status, pt.created_at, pt.confirmed_at
  from public.payment_transactions pt
  join public.orders o on o.id = pt.order_id
  join public.events e on e.id = o.event_id
  where p_event_id is null or e.id = p_event_id
  order by pt.created_at desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function public.get_ledger_totals(uuid) from public, anon;
grant execute on function public.get_ledger_totals(uuid) to authenticated;
revoke all on function public.get_payment_records(uuid, integer, integer) from public, anon;
grant execute on function public.get_payment_records(uuid, integer, integer) to authenticated;

create or replace function public.create_event_draft_idempotent(
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb,
  p_gateway_fee_bearer text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  request_hash text;
  existing_hash text;
  existing_resource uuid;
  created_resource uuid;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;
  if p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$' then
    raise exception 'valid idempotency key required';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'name', p_name,
    'description', p_description,
    'venue', p_venue,
    'starts_at', p_starts_at,
    'ticket_types', p_ticket_types,
    'gateway_fee_bearer', p_gateway_fee_bearer
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':create-event:' || p_idempotency_key,
    0
  ));

  select request_hash, resource_id
  into existing_hash, existing_resource
  from public.api_idempotency_records
  where owner_id = auth.uid()
    and route = 'organizer.events.create'
    and idempotency_key = p_idempotency_key;

  if found then
    if existing_hash <> request_hash then
      raise exception 'idempotency key was already used with a different request';
    end if;
    return existing_resource;
  end if;

  created_resource := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types,
    p_gateway_fee_bearer
  );

  insert into public.api_idempotency_records (
    owner_id, route, idempotency_key, request_hash, resource_id
  ) values (
    auth.uid(), 'organizer.events.create', p_idempotency_key, request_hash, created_resource
  );

  return created_resource;
end;
$$;

revoke all on function public.create_event_draft_idempotent(text, text, text, timestamptz, jsonb, text, text)
from public, anon;
grant execute on function public.create_event_draft_idempotent(text, text, text, timestamptz, jsonb, text, text)
to authenticated;
