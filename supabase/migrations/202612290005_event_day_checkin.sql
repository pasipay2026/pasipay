create or replace function public.event_checkin_opens_at(p_event_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select date_trunc(
    'day',
    event.starts_at at time zone 'Africa/Kampala'
  ) at time zone 'Africa/Kampala'
  from public.events event
  where event.id = p_event_id;
$$;

revoke all on function public.event_checkin_opens_at(uuid) from public;

create or replace function public.check_ticket_qr(
  p_ticket_code text,
  p_event_id uuid,
  p_request_id text
) returns table (
  ticket_id uuid,
  event_id uuid,
  ticket_type_name text,
  result text
)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  ticket_record record;
  usher_id uuid := auth.uid();
begin
  if p_ticket_code is null or length(p_ticket_code) > 128
     or p_event_id is null
     or p_request_id is null or length(p_request_id) < 8 then
    raise exception 'invalid QR check-in input';
  end if;

  if usher_id is null
     or not exists (
       select 1 from public.profiles
       where id = usher_id and role = 'usher' and status = 'active'
     )
     or not exists (
       select 1 from public.usher_assignments
       where usher_assignments.usher_id = usher_id
         and usher_assignments.event_id = p_event_id
         and usher_assignments.status = 'active'
     ) then
    return query select null::uuid, p_event_id, null::text, 'unauthorized'::text;
    return;
  end if;

  if now() < public.event_checkin_opens_at(p_event_id) then
    return query select null::uuid, p_event_id, null::text, 'event_not_started'::text;
    return;
  end if;

  select ticket.*, ticket_type.name as type_name
  into ticket_record
  from public.tickets ticket
  join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
  where ticket.ticket_code = upper(trim(p_ticket_code))
    and ticket.event_id = p_event_id
  for update of ticket;

  if not found then
    insert into public.check_ins (event_id, usher_id, channel, result, request_id)
    values (p_event_id, usher_id, 'qr', 'not_found', p_request_id)
    on conflict (request_id) do nothing;
    return query select null::uuid, p_event_id, null::text, 'not_found'::text;
    return;
  end if;

  if ticket_record.status = 'used' then
    insert into public.check_ins (ticket_id, event_id, usher_id, channel, result, request_id)
    values (ticket_record.id, p_event_id, usher_id, 'qr', 'already_used', p_request_id)
    on conflict (request_id) do nothing;
    return query select ticket_record.id, p_event_id, ticket_record.type_name, 'already_used'::text;
    return;
  end if;

  if ticket_record.status <> 'active' then
    insert into public.check_ins (ticket_id, event_id, usher_id, channel, result, request_id)
    values (ticket_record.id, p_event_id, usher_id, 'qr', 'not_found', p_request_id)
    on conflict (request_id) do nothing;
    return query select ticket_record.id, p_event_id, ticket_record.type_name, 'not_found'::text;
    return;
  end if;

  update public.tickets
  set status = 'used', used_at = now(), updated_at = now()
  where id = ticket_record.id;
  insert into public.check_ins (ticket_id, event_id, usher_id, channel, result, request_id)
  values (ticket_record.id, p_event_id, usher_id, 'qr', 'valid', p_request_id)
  on conflict (request_id) do nothing;
  return query select ticket_record.id, p_event_id, ticket_record.type_name, 'valid'::text;
end;
$$;

create or replace function public.check_ticket_with_code(
  p_ticket_code text,
  p_event_id uuid,
  p_security_code text
) returns table (
  ticket_id uuid,
  event_id uuid,
  ticket_type_name text,
  result text,
  security_code_matches boolean
)
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  ticket_order_id uuid;
  stored_code_hash text;
  failed_attempts integer;
  check_request_id text := gen_random_uuid()::text;
begin
  if p_security_code !~ '^[0-9]{6}$' then
    raise exception 'security code must contain six digits';
  end if;

  if auth.uid() is null
     or not exists (
       select 1 from public.profiles
       where id = auth.uid() and role = 'usher' and status = 'active'
     )
     or not exists (
       select 1 from public.usher_assignments
       where usher_id = auth.uid()
         and event_id = p_event_id
         and status = 'active'
     ) then
    return query
    select checked.ticket_id, checked.event_id, checked.ticket_type_name,
           checked.result, false
    from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) checked;
    return;
  end if;

  if now() < public.event_checkin_opens_at(p_event_id) then
    return query
    select null::uuid, p_event_id, null::text, 'event_not_started'::text, false;
    return;
  end if;

  select ticket.order_id, order_record.security_code_hash
  into ticket_order_id, stored_code_hash
  from public.tickets ticket
  join public.orders order_record on order_record.id = ticket.order_id
  where ticket.ticket_code = upper(trim(p_ticket_code))
    and ticket.event_id = p_event_id
  for update of ticket;

  if not found then
    return query
    select checked.ticket_id, checked.event_id, checked.ticket_type_name,
           checked.result, false
    from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) checked;
    return;
  end if;

  if stored_code_hash is null
     or stored_code_hash !~ '^\$2[aby]\$'
     or crypt(p_security_code, stored_code_hash) <> stored_code_hash then
    failed_attempts := public.record_security_code_failure(ticket_order_id);
    if failed_attempts > 5 then
      return query
      select null::uuid, p_event_id, null::text, 'security_code_locked'::text, false;
      return;
    end if;
    return query
    select null::uuid, p_event_id, null::text, 'security_code_mismatch'::text, false;
    return;
  end if;

  return query
  select checked.ticket_id, checked.event_id, checked.ticket_type_name,
         checked.result, true
  from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) checked;
end;
$$;
