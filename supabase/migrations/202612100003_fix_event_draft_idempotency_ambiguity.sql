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
set search_path = public, extensions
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
