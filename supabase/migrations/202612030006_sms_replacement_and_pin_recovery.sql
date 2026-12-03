create table public.sms_security_code_attempts (
  phone_e164 text primary key,
  window_started_at timestamptz not null,
  attempt_count integer not null check (attempt_count > 0),
  updated_at timestamptz not null default now()
);

alter table public.sms_security_code_attempts enable row level security;
revoke all on public.sms_security_code_attempts from public, anon, authenticated;
grant all on public.sms_security_code_attempts to service_role;

create table public.security_code_recovery_challenges (
  order_id uuid primary key references public.orders(id) on delete cascade,
  phone_e164 text not null,
  otp_hash text not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  expires_at timestamptz not null,
  last_sent_at timestamptz not null default now(),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.security_code_recovery_challenges enable row level security;
revoke all on public.security_code_recovery_challenges from public, anon, authenticated;
grant all on public.security_code_recovery_challenges to service_role;

alter table public.sms_messages
  add column if not exists reply_text text;

create or replace function public.request_ticket_replacement_sms(
  p_phone_e164 text,
  p_security_code text
)
returns table (
  replacement_id uuid,
  old_ticket_id uuid,
  fee_ugx bigint,
  expires_at timestamptz,
  result text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  now_at timestamptz := clock_timestamp();
  attempts integer;
  ticket_record record;
  existing_record public.ticket_replacements%rowtype;
  created_replacement_id uuid;
  replacement_fee bigint;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     or p_security_code !~ '^[0-9]{6}$' then
    raise exception 'valid SMS replacement request required';
  end if;

  delete from public.sms_security_code_attempts
  where updated_at < now_at - interval '15 minutes';

  insert into public.sms_security_code_attempts (
    phone_e164, window_started_at, attempt_count, updated_at
  ) values (p_phone_e164, now_at, 1, now_at)
  on conflict (phone_e164) do update
  set window_started_at = case
        when public.sms_security_code_attempts.window_started_at <= now_at - interval '15 minutes'
        then now_at
        else public.sms_security_code_attempts.window_started_at
      end,
      attempt_count = case
        when public.sms_security_code_attempts.window_started_at <= now_at - interval '15 minutes'
        then 1
        else public.sms_security_code_attempts.attempt_count + 1
      end,
      updated_at = now_at
  returning attempt_count into attempts;

  if attempts > 5 then
    return query select null::uuid, null::uuid, null::bigint, null::timestamptz, 'locked'::text;
    return;
  end if;

  select ticket.id, ticket.order_id, ticket.created_at, ticket.status,
         ticket.holder_phone_e164, ticket_type.price_ugx,
         order_record.security_code_hash
  into ticket_record
  from public.tickets ticket
  join public.orders order_record on order_record.id = ticket.order_id
  join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
  where ticket.holder_phone_e164 = p_phone_e164
    and ticket.status = 'active'
    and order_record.buyer_phone_e164 = p_phone_e164
    and order_record.status = 'paid'
    and order_record.security_code_hash ~ '^\$2[aby]\$'
    and crypt(p_security_code, order_record.security_code_hash) = order_record.security_code_hash
  order by ticket.created_at asc, ticket.id asc
  limit 1
  for update of ticket skip locked;

  if not found then
    return query select null::uuid, null::uuid, null::bigint, null::timestamptz, 'not_found'::text;
    return;
  end if;

  select * into existing_record
  from public.ticket_replacements
  where old_ticket_id = ticket_record.id
    and status = 'fee_pending'
    and expires_at > now_at
  order by created_at desc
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
    old_ticket_id, requested_phone_e164, payer_phone_e164, fee_ugx,
    status, expires_at, channel
  ) values (
    ticket_record.id, p_phone_e164, p_phone_e164, replacement_fee,
    'fee_pending', now_at + interval '10 minutes', 'sms'
  )
  returning id into created_replacement_id;

  return query
  select created_replacement_id, ticket_record.id, replacement_fee,
         now_at + interval '10 minutes', 'created'::text;
end;
$$;

revoke all on function public.request_ticket_replacement_sms(text, text) from public, anon, authenticated;
grant execute on function public.request_ticket_replacement_sms(text, text) to service_role;

create or replace function public.create_security_code_recovery_challenge(
  p_order_reference text,
  p_phone_e164 text,
  p_otp text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  order_uuid uuid;
  now_at timestamptz := clock_timestamp();
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or p_order_reference !~ '^[A-Za-z0-9_-]{32,128}$'
     or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     or p_otp !~ '^[0-9]{6}$' then
    raise exception 'valid recovery request required';
  end if;

  delete from public.security_code_recovery_challenges
  where created_at < now_at - interval '1 day';

  select order_record.id into order_uuid
  from public.orders order_record
  where order_record.order_reference = p_order_reference
    and order_record.buyer_phone_e164 = p_phone_e164
    and order_record.status in ('paid', 'disputed')
  for update;

  if not found then
    return false;
  end if;

  insert into public.security_code_recovery_challenges (
    order_id, phone_e164, otp_hash, attempt_count, expires_at, last_sent_at, consumed_at
  ) values (
    order_uuid, p_phone_e164, crypt(p_otp, gen_salt('bf')),
    0, now_at + interval '5 minutes', now_at, null
  )
  on conflict (order_id) do update
  set phone_e164 = excluded.phone_e164,
      otp_hash = excluded.otp_hash,
      attempt_count = 0,
      expires_at = excluded.expires_at,
      last_sent_at = excluded.last_sent_at,
      consumed_at = null;

  return true;
end;
$$;

revoke all on function public.create_security_code_recovery_challenge(text, text, text) from public, anon, authenticated;
grant execute on function public.create_security_code_recovery_challenge(text, text, text) to service_role;

create or replace function public.confirm_security_code_recovery(
  p_order_reference text,
  p_phone_e164 text,
  p_otp text,
  p_new_security_code text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  order_record public.orders%rowtype;
  challenge public.security_code_recovery_challenges%rowtype;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or p_order_reference !~ '^[A-Za-z0-9_-]{32,128}$'
     or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     or p_otp !~ '^[0-9]{6}$'
     or p_new_security_code !~ '^[0-9]{6}$' then
    raise exception 'valid recovery confirmation required';
  end if;

  select * into order_record
  from public.orders
  where order_reference = p_order_reference
    and buyer_phone_e164 = p_phone_e164
    and status in ('paid', 'disputed')
  for update;
  if not found then
    return 'invalid';
  end if;

  select * into challenge
  from public.security_code_recovery_challenges
  where order_id = order_record.id
    and phone_e164 = p_phone_e164
  for update;
  if not found or challenge.consumed_at is not null then
    return 'invalid';
  end if;
  if challenge.expires_at <= clock_timestamp() then
    return 'expired';
  end if;
  if challenge.attempt_count >= 5 then
    return 'locked';
  end if;
  if crypt(p_otp, challenge.otp_hash) <> challenge.otp_hash then
    update public.security_code_recovery_challenges
    set attempt_count = attempt_count + 1
    where order_id = order_record.id;
    return 'invalid';
  end if;

  update public.orders
  set security_code_hash = crypt(p_new_security_code, gen_salt('bf')),
      updated_at = clock_timestamp()
  where id = order_record.id;
  update public.security_code_recovery_challenges
  set consumed_at = clock_timestamp()
  where order_id = order_record.id;
  delete from public.security_code_attempts
  where order_id = order_record.id;

  return 'updated';
end;
$$;

revoke all on function public.confirm_security_code_recovery(text, text, text, text) from public, anon, authenticated;
grant execute on function public.confirm_security_code_recovery(text, text, text, text) to service_role;
