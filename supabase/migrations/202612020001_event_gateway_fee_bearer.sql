alter table public.events
add column gateway_fee_bearer text not null default 'organizer'
check (gateway_fee_bearer in ('organizer', 'buyer'));

create or replace function public.create_event_draft(
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb,
  p_gateway_fee_bearer text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_event_id uuid;
begin
  if p_gateway_fee_bearer not in ('organizer', 'buyer') then
    raise exception 'gateway fee bearer must be organizer or buyer';
  end if;

  created_event_id := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types
  );

  update public.events
  set gateway_fee_bearer = p_gateway_fee_bearer
  where id = created_event_id
    and organizer_id = auth.uid();

  if not found then
    raise exception 'created event draft could not be updated';
  end if;

  return created_event_id;
end;
$$;

create or replace function public.update_event_draft(
  p_event_id uuid,
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb,
  p_gateway_fee_bearer text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_gateway_fee_bearer not in ('organizer', 'buyer') then
    raise exception 'gateway fee bearer must be organizer or buyer';
  end if;

  perform public.update_event_draft(
    p_event_id,
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types
  );

  update public.events
  set gateway_fee_bearer = p_gateway_fee_bearer
  where id = p_event_id
    and organizer_id = auth.uid()
    and status = 'draft';

  if not found then
    raise exception 'owned draft event was not found';
  end if;
end;
$$;

revoke all on function public.create_event_draft(text, text, text, timestamptz, jsonb)
from public, anon, authenticated;
revoke all on function public.update_event_draft(uuid, text, text, text, timestamptz, jsonb)
from public, anon, authenticated;

revoke all on function public.create_event_draft(text, text, text, timestamptz, jsonb, text)
from public, anon;
grant execute on function public.create_event_draft(text, text, text, timestamptz, jsonb, text)
to authenticated;
revoke all on function public.update_event_draft(uuid, text, text, text, timestamptz, jsonb, text)
from public, anon;
grant execute on function public.update_event_draft(uuid, text, text, text, timestamptz, jsonb, text)
to authenticated;

create or replace view public.public_events
with (security_barrier = true)
as
select
  e.id,
  e.name,
  e.description,
  e.venue,
  e.starts_at,
  p.legal_name as seller_legal_name,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tt.id,
        'name', tt.name,
        'description', tt.description,
        'price_ugx', tt.price_ugx,
        'capacity', tt.capacity
      )
      order by tt.created_at
    ) filter (where tt.id is not null),
    '[]'::jsonb
  ) as ticket_types,
  e.gateway_fee_bearer
from public.events e
join public.organizer_payout_accounts p
  on p.organizer_id = e.organizer_id
 and p.kyc_status = 'verified'
 and p.flutterwave_subaccount_id is not null
join public.profiles organizer
  on organizer.id = e.organizer_id
 and organizer.role = 'organizer'
 and organizer.status = 'active'
left join public.ticket_types tt
  on tt.event_id = e.id
 and tt.status = 'active'
where e.status = 'active'
group by e.id, p.legal_name;

revoke all on public.public_events from public;
grant select on public.public_events to anon, authenticated;
