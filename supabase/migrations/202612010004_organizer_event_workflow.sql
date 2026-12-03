create or replace function public.create_event_draft(
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_event_id uuid;
  ticket jsonb;
  ticket_name text;
  ticket_price bigint;
  ticket_capacity integer;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;

  if nullif(trim(p_name), '') is null
     or length(trim(p_name)) > 160
     or nullif(trim(p_venue), '') is null
     or length(trim(p_venue)) > 240
     or p_starts_at is null then
    raise exception 'valid event name, venue, and start time are required';
  end if;

  if jsonb_typeof(p_ticket_types) <> 'array'
     or jsonb_array_length(p_ticket_types) < 1
     or jsonb_array_length(p_ticket_types) > 20 then
    raise exception 'provide between 1 and 20 ticket types';
  end if;

  insert into public.events (
    organizer_id,
    name,
    description,
    venue,
    starts_at,
    status,
    currency
  ) values (
    auth.uid(),
    trim(p_name),
    nullif(trim(p_description), ''),
    trim(p_venue),
    p_starts_at,
    'draft',
    'UGX'
  )
  returning id into created_event_id;

  for ticket in select value from jsonb_array_elements(p_ticket_types)
  loop
    ticket_name := nullif(trim(ticket->>'name'), '');
    if ticket_name is null or length(ticket_name) > 120 then
      raise exception 'each ticket type requires a name of at most 120 characters';
    end if;

    if coalesce(ticket->>'price_ugx', '') !~ '^[0-9]{1,12}$'
       or coalesce(ticket->>'capacity', '') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'ticket prices and capacities must be valid whole numbers';
    end if;

    ticket_price := (ticket->>'price_ugx')::bigint;
    ticket_capacity := (ticket->>'capacity')::integer;

    insert into public.ticket_types (
      event_id,
      name,
      price_ugx,
      capacity,
      status
    ) values (
      created_event_id,
      ticket_name,
      ticket_price,
      ticket_capacity,
      'active'
    );
  end loop;

  return created_event_id;
end;
$$;

create or replace function public.update_event_draft(
  p_event_id uuid,
  p_name text,
  p_description text,
  p_venue text,
  p_starts_at timestamptz,
  p_ticket_types jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ticket jsonb;
  ticket_name text;
  ticket_price bigint;
  ticket_capacity integer;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;

  if nullif(trim(p_name), '') is null
     or length(trim(p_name)) > 160
     or nullif(trim(p_venue), '') is null
     or length(trim(p_venue)) > 240
     or p_starts_at is null then
    raise exception 'valid event name, venue, and start time are required';
  end if;

  if jsonb_typeof(p_ticket_types) <> 'array'
     or jsonb_array_length(p_ticket_types) < 1
     or jsonb_array_length(p_ticket_types) > 20 then
    raise exception 'provide between 1 and 20 ticket types';
  end if;

  update public.events
  set name = trim(p_name),
      description = nullif(trim(p_description), ''),
      venue = trim(p_venue),
      starts_at = p_starts_at
  where id = p_event_id
    and organizer_id = auth.uid()
    and status = 'draft';

  if not found then
    raise exception 'owned draft event was not found';
  end if;

  if exists (
    select 1
    from public.order_items oi
    join public.ticket_types tt on tt.id = oi.ticket_type_id
    join public.orders o on o.id = oi.order_id
    where tt.event_id = p_event_id
      and o.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
  ) then
    raise exception 'events with completed sales cannot be changed through draft editing';
  end if;

  delete from public.ticket_types where event_id = p_event_id;

  for ticket in select value from jsonb_array_elements(p_ticket_types)
  loop
    ticket_name := nullif(trim(ticket->>'name'), '');
    if ticket_name is null or length(ticket_name) > 120 then
      raise exception 'each ticket type requires a name of at most 120 characters';
    end if;

    if coalesce(ticket->>'price_ugx', '') !~ '^[0-9]{1,12}$'
       or coalesce(ticket->>'capacity', '') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'ticket prices and capacities must be valid whole numbers';
    end if;

    ticket_price := (ticket->>'price_ugx')::bigint;
    ticket_capacity := (ticket->>'capacity')::integer;

    insert into public.ticket_types (
      event_id,
      name,
      price_ugx,
      capacity,
      status
    ) values (
      p_event_id,
      ticket_name,
      ticket_price,
      ticket_capacity,
      'active'
    );
  end loop;
end;
$$;

revoke all on function public.create_event_draft(text, text, text, timestamptz, jsonb)
from public, anon;
grant execute on function public.create_event_draft(text, text, text, timestamptz, jsonb)
to authenticated;

revoke all on function public.update_event_draft(uuid, text, text, text, timestamptz, jsonb)
from public, anon;
grant execute on function public.update_event_draft(uuid, text, text, text, timestamptz, jsonb)
to authenticated;
