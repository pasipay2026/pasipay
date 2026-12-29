alter table public.tickets
  add column short_code text;

create unique index tickets_short_code_key
  on public.tickets (short_code)
  where short_code is not null;

create or replace function public.generate_ticket_short_code()
returns text
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  random_bytes bytea;
  raw_code text;
  candidate_code text;
  bit_offset integer;
  byte_index integer;
  alphabet_index integer;
begin
  loop
    random_bytes := gen_random_bytes(7);
    raw_code := '';

    for char_index in 0..8 loop
      bit_offset := char_index * 5;
      byte_index := bit_offset / 8;
      alphabet_index := (
        (
          (get_byte(random_bytes, byte_index) << 8)
          | get_byte(random_bytes, byte_index + 1)
        ) >> (11 - bit_offset % 8)
      ) & 31;
      raw_code := raw_code || substr(alphabet, alphabet_index + 1, 1);
    end loop;

    candidate_code := substr(raw_code, 1, 3) || '-'
      || substr(raw_code, 4, 3) || '-'
      || substr(raw_code, 7, 3);

    if not exists (
      select 1
      from public.tickets ticket
      where ticket.short_code = candidate_code
    ) then
      return candidate_code;
    end if;
  end loop;
end;
$$;

alter function public.generate_ticket_short_code() owner to postgres;
revoke all on function public.generate_ticket_short_code() from public, anon, authenticated;

drop trigger if exists tickets_updated_at on public.tickets;

do $$
declare
  ticket_record record;
begin
  for ticket_record in
    select ticket.id
    from public.tickets ticket
    order by ticket.id
  loop
    update public.tickets
    set short_code = public.generate_ticket_short_code()
    where id = ticket_record.id;
  end loop;
end;
$$;

alter table public.tickets
  alter column short_code set not null;

alter table public.tickets
  add constraint tickets_short_code_format_check
  check (short_code ~ '^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$');

create or replace function public.assign_ticket_short_code()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
begin
  new.short_code := public.generate_ticket_short_code();
  return new;
end;
$$;

alter function public.assign_ticket_short_code() owner to postgres;
revoke all on function public.assign_ticket_short_code() from public, anon, authenticated;

create trigger tickets_assign_short_code
before insert on public.tickets
for each row
execute function public.assign_ticket_short_code();

create trigger tickets_updated_at
before update on public.tickets
for each row
execute function public.set_updated_at();

create or replace function public.check_ticket(
  p_ticket_code text,
  p_event_id uuid,
  p_channel text,
  p_request_id text default null,
  p_usher_id uuid default null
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
  resolved_usher uuid;
  existing_check record;
  normalized_code text := upper(trim(p_ticket_code));
begin
  if p_channel <> 'web' then
    raise exception 'invalid check channel';
  end if;

  if coalesce(auth.jwt()->>'role', '') = 'service_role' then
    resolved_usher := p_usher_id;
  else
    resolved_usher := auth.uid();
  end if;

  if p_request_id is not null then
    select check_in.* into existing_check
    from public.check_ins check_in
    where check_in.request_id = p_request_id;
    if found then
      select ticket_type.name into ticket_type_name
      from public.tickets ticket
      left join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
      where ticket.id = existing_check.ticket_id;
      return query
      select existing_check.ticket_id,
             existing_check.event_id,
             ticket_type_name,
             existing_check.result;
      return;
    end if;
  end if;

  if resolved_usher is null
     or not exists (
       select 1
       from public.profiles profile
       where profile.id = resolved_usher
         and profile.role = 'usher'
         and profile.status = 'active'
     )
     or not exists (
       select 1
       from public.usher_assignments assignment
       where assignment.usher_id = resolved_usher
         and assignment.event_id = p_event_id
         and assignment.status = 'active'
     ) then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'unauthorized', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'unauthorized'::text;
    return;
  end if;

  select ticket.*, ticket_type.name as ticket_type_name
  into ticket_record
  from public.tickets ticket
  join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
  where (ticket.ticket_code = normalized_code or ticket.short_code = normalized_code)
    and ticket.event_id = p_event_id
  for update of ticket;

  if not found then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'not_found'::text;
    return;
  end if;

  if ticket_record.status = 'used' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (ticket_record.id, ticket_record.event_id, resolved_usher, p_channel, 'already_used', p_request_id);
    return query select ticket_record.id, ticket_record.event_id, ticket_record.ticket_type_name, 'already_used'::text;
    return;
  end if;

  if ticket_record.status <> 'active' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (ticket_record.id, ticket_record.event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select ticket_record.id, ticket_record.event_id, ticket_record.ticket_type_name, 'not_found'::text;
    return;
  end if;

  update public.tickets
  set status = 'used', used_at = now(), updated_at = now()
  where id = ticket_record.id;

  insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
  values (ticket_record.id, ticket_record.event_id, resolved_usher, p_channel, 'valid', p_request_id);

  return query select ticket_record.id, ticket_record.event_id, ticket_record.ticket_type_name, 'valid'::text;
end;
$$;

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
  normalized_code text := upper(trim(p_ticket_code));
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
  where (ticket.ticket_code = normalized_code or ticket.short_code = normalized_code)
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
  normalized_code text := upper(trim(p_ticket_code));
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
  where (ticket.ticket_code = normalized_code or ticket.short_code = normalized_code)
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

create or replace function public.request_ticket_replacement(
  p_ticket_code text,
  p_phone_e164 text,
  p_security_code text
) returns table (
  replacement_id uuid,
  old_ticket_id uuid,
  fee_ugx bigint,
  expires_at timestamptz,
  result text
)
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  ticket_record record;
  order_record record;
  attempt_total integer;
  existing_record record;
  replacement_fee bigint;
  created_replacement_id uuid;
  normalized_code text := upper(trim(p_ticket_code));
begin
  if p_security_code !~ '^[0-9]{6}$'
     or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_replacement_input';
  end if;

  select ticket.*, ticket_type.price_ugx
  into ticket_record
  from public.tickets ticket
  join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
  where ticket.ticket_code = normalized_code
     or ticket.short_code = normalized_code
  for update of ticket;
  if not found then
    return query select null::uuid, null::uuid, null::bigint, null::timestamptz, 'not_found'::text;
    return;
  end if;

  select * into order_record
  from public.orders
  where id = ticket_record.order_id
  for update;

  if ticket_record.holder_phone_e164 <> p_phone_e164
     or order_record.buyer_phone_e164 <> p_phone_e164
     or ticket_record.status <> 'active' then
    return query select null::uuid, ticket_record.id, null::bigint, null::timestamptz, 'not_eligible'::text;
    return;
  end if;

  delete from public.security_code_attempts
  where updated_at < clock_timestamp() - interval '15 minutes';

  insert into public.security_code_attempts (order_id, window_started_at, attempt_count)
  values (ticket_record.order_id, clock_timestamp(), 1)
  on conflict (order_id) do update
  set window_started_at = case
        when public.security_code_attempts.window_started_at <= clock_timestamp() - interval '15 minutes'
        then clock_timestamp()
        else public.security_code_attempts.window_started_at
      end,
      attempt_count = case
        when public.security_code_attempts.window_started_at <= clock_timestamp() - interval '15 minutes'
        then 1
        else public.security_code_attempts.attempt_count + 1
      end,
      updated_at = clock_timestamp()
  returning attempt_count into attempt_total;

  if attempt_total > 5 then
    return query select null::uuid, ticket_record.id, null::bigint, null::timestamptz, 'locked'::text;
    return;
  end if;

  if order_record.security_code_hash is null
     or order_record.security_code_hash !~ '^\$2[aby]\$'
     or crypt(p_security_code, order_record.security_code_hash) <> order_record.security_code_hash then
    return query select null::uuid, ticket_record.id, null::bigint, null::timestamptz, 'pin_mismatch'::text;
    return;
  end if;

  select * into existing_record
  from public.ticket_replacements
  where old_ticket_id = ticket_record.id
    and status in ('requested', 'fee_pending')
    and (expires_at is null or expires_at > now())
  limit 1
  for update;
  if found then
    return query
    select existing_record.id, ticket_record.id, existing_record.fee_ugx,
           existing_record.expires_at, 'pending'::text;
    return;
  end if;

  replacement_fee := case when ticket_record.price_ugx <= 5000 then 1000 else 2000 end;

  insert into public.ticket_replacements (
    old_ticket_id, requested_phone_e164, fee_ugx,
    status, expires_at, channel
  ) values (
    ticket_record.id, p_phone_e164, replacement_fee,
    'fee_pending', now() + interval '10 minutes', 'web'
  )
  returning id into created_replacement_id;

  return query
  select created_replacement_id, ticket_record.id, replacement_fee,
         now() + interval '10 minutes', 'created'::text;
end;
$$;

alter function public.check_ticket(text, uuid, text, text, uuid) owner to postgres;
alter function public.check_ticket_qr(text, uuid, text) owner to postgres;
alter function public.check_ticket_with_code(text, uuid, text) owner to postgres;
alter function public.request_ticket_replacement(text, text, text) owner to postgres;

revoke all on function public.check_ticket(text, uuid, text, text, uuid) from public;
grant all on function public.check_ticket(text, uuid, text, text, uuid) to service_role;

revoke all on function public.check_ticket_qr(text, uuid, text) from public;
grant all on function public.check_ticket_qr(text, uuid, text) to authenticated, service_role;

revoke all on function public.check_ticket_with_code(text, uuid, text) from public;
grant all on function public.check_ticket_with_code(text, uuid, text) to authenticated, service_role;

revoke all on function public.request_ticket_replacement(text, text, text) from public;
grant all on function public.request_ticket_replacement(text, text, text) to authenticated, service_role;
