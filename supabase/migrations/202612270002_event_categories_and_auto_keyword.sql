alter table public.events
  add column category text,
  add constraint events_category_check
    check (category is null or category in ('concert', 'festival', 'match', 'travels'));

create or replace view public.public_events
with (security_barrier = 'true')
as
select
  e.id,
  e.name,
  e.description,
  e.venue,
  e.starts_at,
  payout.legal_name as seller_legal_name,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tt.id,
        'name', tt.name,
        'description', tt.description,
        'price_ugx', tt.price_ugx,
        'capacity', tt.capacity,
        'available_capacity',
        greatest(
          tt.capacity - (
            select count(*)::integer
            from public.tickets ticket
            where ticket.ticket_type_id = tt.id
              and ticket.status = any (array['active', 'used', 'replaced']::text[])
          ) - (
            select coalesce(sum(order_item.quantity), 0)::integer
            from public.order_items order_item
            join public.orders order_record
              on order_record.id = order_item.order_id
            where order_item.ticket_type_id = tt.id
              and order_record.status = 'pending'
              and order_record.expires_at > now()
          ),
          0
        )
      )
      order by tt.created_at
    ) filter (where tt.id is not null),
    '[]'::jsonb
  ) as ticket_types,
  e.gateway_fee_bearer,
  e.keyword,
  e.banner_image_url,
  e.additional_image_urls,
  e.category
from public.events e
join public.organizer_payout_accounts payout
  on payout.organizer_id = e.organizer_id
  and payout.kyc_status = 'verified'
  and payout.payout_destination_ciphertext is not null
  and payout.payout_destination_iv is not null
  and payout.payout_destination_auth_tag is not null
join public.profiles organizer
  on organizer.id = e.organizer_id
  and organizer.role = 'organizer'
  and organizer.status = 'active'
left join public.ticket_types tt
  on tt.event_id = e.id
  and tt.status = 'active'
where e.status = 'active'
group by e.id, payout.legal_name;

create or replace function public.create_event_draft_idempotent(
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb,
  p_gateway_fee_bearer text,
  p_keyword text,
  p_category text,
  p_banner_image_url text,
  p_additional_image_urls text[],
  p_location_map_url text,
  p_idempotency_key text
) returns uuid
language plpgsql
security definer
set search_path to 'public', 'extensions'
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
  if p_category is null
     or p_category not in ('concert', 'festival', 'match', 'travels') then
    raise exception 'valid event category required';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'name', p_name,
    'description', p_description,
    'venue', p_venue,
    'starts_at', p_starts_at,
    'ticket_types', p_ticket_types,
    'gateway_fee_bearer', p_gateway_fee_bearer,
    'keyword', p_keyword,
    'category', p_category,
    'banner_image_url', p_banner_image_url,
    'additional_image_urls', p_additional_image_urls,
    'location_map_url', p_location_map_url
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':create-event:' || p_idempotency_key,
    0
  ));

  select idempotency_record.request_hash, idempotency_record.resource_id
  into existing_hash, existing_resource
  from public.api_idempotency_records as idempotency_record
  where idempotency_record.owner_id = auth.uid()
    and idempotency_record.route = 'organizer.events.create'
    and idempotency_record.idempotency_key = p_idempotency_key;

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
    p_gateway_fee_bearer,
    p_keyword
  );

  update public.events
  set category = p_category,
      banner_image_url = p_banner_image_url,
      additional_image_urls = coalesce(p_additional_image_urls, '{}'::text[]),
      location_map_url = p_location_map_url
  where id = created_resource
    and organizer_id = auth.uid();

  if not found then
    raise exception 'event category, media, and location could not be saved';
  end if;

  insert into public.api_idempotency_records (
    owner_id, route, idempotency_key, request_hash, resource_id
  ) values (
    auth.uid(), 'organizer.events.create', p_idempotency_key, request_hash, created_resource
  );

  return created_resource;
end;
$$;

alter function public.create_event_draft_idempotent(
  text,
  text,
  text,
  timestamptz,
  jsonb,
  text,
  text,
  text,
  text,
  text[],
  text,
  text
) owner to postgres;

revoke all on function public.create_event_draft_idempotent(
  text,
  text,
  text,
  timestamptz,
  jsonb,
  text,
  text,
  text,
  text,
  text[],
  text,
  text
) from public;
grant execute on function public.create_event_draft_idempotent(
  text,
  text,
  text,
  timestamptz,
  jsonb,
  text,
  text,
  text,
  text,
  text[],
  text,
  text
) to authenticated;
grant execute on function public.create_event_draft_idempotent(
  text,
  text,
  text,
  timestamptz,
  jsonb,
  text,
  text,
  text,
  text,
  text[],
  text,
  text
) to service_role;
