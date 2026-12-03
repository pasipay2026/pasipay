alter table public.orders
  add column if not exists expires_at timestamptz,
  add column if not exists fee_bearer text,
  add column if not exists disclosed_seller_name text;

update public.orders
set expires_at = coalesce(expires_at, created_at + interval '15 minutes'),
    fee_bearer = coalesce(fee_bearer, 'buyer'),
    disclosed_seller_name = coalesce(disclosed_seller_name, 'PasiPay Seller')
where expires_at is null
   or fee_bearer is null
   or disclosed_seller_name is null;

alter table public.orders
  alter column expires_at set default (now() + interval '15 minutes'),
  alter column expires_at set not null,
  alter column fee_bearer set default 'buyer',
  alter column fee_bearer set not null,
  alter column disclosed_seller_name set default 'PasiPay Seller',
  alter column disclosed_seller_name set not null;

alter table public.orders
  drop constraint if exists orders_fee_bearer_check;

alter table public.orders
  add constraint orders_fee_bearer_check
  check (fee_bearer in ('buyer', 'organizer'));

alter table public.ticket_replacements
  add column if not exists expires_at timestamptz,
  add column if not exists payer_phone_e164 text,
  add column if not exists channel text;

alter table public.payment_transactions
  alter column order_id drop not null,
  add column if not exists kind text not null default 'ticket_sale'
    check (kind in ('ticket_sale', 'ticket_replacement')),
  add column if not exists replacement_id uuid references public.ticket_replacements(id);

alter table public.ledger_entries
  drop constraint if exists ledger_entries_entry_type_check;

alter table public.ledger_entries
  add constraint ledger_entries_entry_type_check
  check (entry_type in (
    'sale_split_credit',
    'agency_commission',
    'provider_fee',
    'provider_fee_recovery',
    'agency_commission_refund',
    'provider_fee_refund',
    'dispute_debit',
    'refund_debit',
    'offset_adjustment',
    'replacement_fee_credit'
  ));

create or replace function public.expire_pending_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer;
begin
  update public.orders
  set status = 'expired',
      updated_at = now()
  where status = 'pending'
    and expires_at <= now();
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_pending_orders() from public, anon, authenticated;
grant execute on function public.expire_pending_orders() to service_role;

create or replace function public.create_reserved_order(
  p_event_id uuid,
  p_buyer_phone_e164 text,
  p_buyer_name text,
  p_security_code text,
  p_items jsonb,
  p_idempotency_key text,
  p_channel text default 'web'
)
returns table (
  order_id uuid,
  order_reference text,
  expires_at timestamptz,
  subtotal_ugx bigint,
  platform_fee_ugx bigint,
  provider_fee_ugx bigint,
  organizer_share_ugx bigint,
  total_paid_ugx bigint,
  disclosed_seller_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  event_record record;
  payout_record record;
  item record;
  ticket_type_record record;
  created_order_id uuid;
  created_order_reference text;
  subtotal bigint := 0;
  platform_fee bigint;
  provider_fee bigint;
  organizer_share bigint;
  total_paid bigint;
  committed bigint;
  requested_qty integer;
  existing_order record;
begin
  if p_buyer_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     or p_security_code !~ '^[0-9]{6}$'
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$'
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 20
     or p_channel not in ('web', 'sms') then
    raise exception 'invalid reservation input';
  end if;

  select * into existing_order
  from public.orders
  where idempotency_key = p_idempotency_key;
  if found then
    return query
    select o.id, o.order_reference, o.expires_at,
           o.subtotal_ugx, o.platform_fee_ugx, o.provider_fee_ugx,
           o.organizer_share_ugx, o.total_paid_ugx, o.disclosed_seller_name
    from public.orders o
    where o.id = existing_order.id;
    return;
  end if;

  select e.*, e.gateway_fee_bearer into event_record
  from public.events e
  where e.id = p_event_id
    and e.status = 'active';
  if not found then
    raise exception 'event_not_active';
  end if;

  select * into payout_record
  from public.organizer_payout_accounts
  where organizer_id = event_record.organizer_id
    and kyc_status = 'verified'
    and flutterwave_subaccount_id is not null;
  if not found then
    raise exception 'event_payout_not_verified';
  end if;

  for item in select * from jsonb_to_recordset(p_items) as x(ticket_type_id uuid, quantity integer)
  loop
    if item.quantity is null or item.quantity < 1 or item.quantity > 20 then
      raise exception 'invalid_ticket_quantity';
    end if;

    select * into ticket_type_record
    from public.ticket_types
    where id = item.ticket_type_id
      and event_id = p_event_id
      and status = 'active'
    for update;
    if not found then
      raise exception 'invalid_ticket_type';
    end if;

    select count(*) into committed
    from public.tickets t
    where t.ticket_type_id = ticket_type_record.id
      and t.status in ('active', 'used', 'replaced');

    committed := committed + coalesce((
      select sum(oi.quantity)
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.ticket_type_id = ticket_type_record.id
        and o.status = 'pending'
        and o.expires_at > now()
    ), 0);

    if committed + item.quantity > ticket_type_record.capacity then
      raise exception 'insufficient_capacity';
    end if;

    subtotal := subtotal + (ticket_type_record.price_ugx * item.quantity);
  end loop;

  platform_fee := round(subtotal * 7.0 / 100.0);
  provider_fee := round(subtotal * 3.0 / 100.0);
  organizer_share := subtotal - platform_fee - provider_fee;
  total_paid := subtotal + case event_record.gateway_fee_bearer
    when 'buyer' then provider_fee
    else 0
  end;

  if platform_fee < 0 or provider_fee < 0 or organizer_share < 0
     or platform_fee + organizer_share + provider_fee <> subtotal then
    raise exception 'invalid_fee_breakdown';
  end if;

  created_order_reference := 'PP-' || upper(replace(encode(gen_random_bytes(18), 'base64'), '/', ''));

  insert into public.orders (
    order_reference, event_id, buyer_phone_e164, buyer_name,
    security_code_hash, status, expires_at, fee_bearer,
    disclosed_seller_name, subtotal_ugx, platform_fee_ugx,
    organizer_share_ugx, provider_fee_ugx, total_paid_ugx, idempotency_key
  ) values (
    created_order_reference, p_event_id, p_buyer_phone_e164,
    nullif(trim(p_buyer_name), ''), crypt(p_security_code, gen_salt('bf', 10)),
    'pending', now() + interval '15 minutes', event_record.gateway_fee_bearer,
    payout_record.legal_name, subtotal, platform_fee,
    organizer_share, provider_fee, total_paid, p_idempotency_key
  )
  returning id into created_order_id;

  for item in select * from jsonb_to_recordset(p_items) as x(ticket_type_id uuid, quantity integer)
  loop
    select * into ticket_type_record
    from public.ticket_types
    where id = item.ticket_type_id;

    insert into public.order_items (
      order_id, ticket_type_id, quantity, unit_price_ugx, line_total_ugx
    ) values (
      created_order_id, ticket_type_record.id, item.quantity,
      ticket_type_record.price_ugx, ticket_type_record.price_ugx * item.quantity
    );
  end loop;

  return query
  select o.id, o.order_reference, o.expires_at,
         o.subtotal_ugx, o.platform_fee_ugx, o.provider_fee_ugx,
         o.organizer_share_ugx, o.total_paid_ugx, o.disclosed_seller_name
  from public.orders o
  where o.id = created_order_id;
end;
$$;

revoke all on function public.create_reserved_order(uuid, text, text, text, jsonb, text, text) from public, anon;
grant execute on function public.create_reserved_order(uuid, text, text, text, jsonb, text, text) to anon, authenticated;

create or replace function public.fulfill_paid_order(
  p_order_id uuid,
  p_provider_transaction_id text,
  p_provider_reference text
)
returns table (
  already_fulfilled boolean,
  ticket_count integer,
  order_reference text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  order_record record;
  payment_record record;
  item_record record;
  new_ticket_id uuid;
  new_ticket_code text;
  ticket_index integer;
  total_issued integer := 0;
begin
  select * into payment_record
  from public.payment_transactions
  where order_id = p_order_id
    and (provider_transaction_id = p_provider_transaction_id or provider_reference = p_provider_reference)
  for update;

  if not found then
    raise exception 'payment_transaction_not_found';
  end if;

  if payment_record.status = 'succeeded' then
    select count(*)::integer into total_issued
    from public.tickets
    where order_id = p_order_id;
    select o.order_reference into order_reference
    from public.orders o
    where o.id = p_order_id;
    return query select true, total_issued, order_reference;
    return;
  end if;

  select * into order_record
  from public.orders
  where id = p_order_id
  for update;
  if not found or order_record.status not in ('pending', 'expired', 'paid') then
    raise exception 'invalid_order_state';
  end if;

  update public.payment_transactions
  set status = 'succeeded',
      settlement_status = 'pending_t1',
      provider_transaction_id = p_provider_transaction_id,
      provider_reference = p_provider_reference,
      confirmed_at = coalesce(confirmed_at, now())
  where id = payment_record.id;

  update public.orders
  set status = 'paid',
      paid_at = coalesce(paid_at, now())
  where id = p_order_id;

  for item_record in
    select oi.*, tt.event_id
    from public.order_items oi
    join public.ticket_types tt on tt.id = oi.ticket_type_id
    where oi.order_id = p_order_id
  loop
    for ticket_index in 1..item_record.quantity
    loop
      loop
        new_ticket_code := 'PP-' || upper(
          replace(
            replace(encode(gen_random_bytes(8), 'base64'), '/', ''),
            '+',
            ''
          )
        );
        new_ticket_code := regexp_replace(new_ticket_code, '[^A-Z0-9]', '', 'g');
        if length(new_ticket_code) < 12 then
          new_ticket_code := new_ticket_code || substr(upper(encode(gen_random_bytes(8), 'hex')), 1, 12);
        end if;
        new_ticket_code := substr(new_ticket_code, 1, 22);
        exit when not exists (
          select 1 from public.tickets where ticket_code = new_ticket_code
        );
      end loop;

      insert into public.tickets (
        ticket_code, order_id, order_item_id, event_id, ticket_type_id,
        holder_phone_e164, status
      ) values (
        new_ticket_code, p_order_id, item_record.id, item_record.event_id,
        item_record.ticket_type_id, order_record.buyer_phone_e164, 'active'
      )
      returning id into new_ticket_id;
      total_issued := total_issued + 1;
    end loop;
  end loop;

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  )
  select order_record.event_id, p_order_id, 'organizer',
         (select organizer_id from public.events where id = order_record.event_id),
         'sale_split_credit', order_record.organizer_share_ugx,
         'payment_transaction', payment_record.id
  where order_record.organizer_share_ugx <> 0;

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  ) values (
    order_record.event_id, p_order_id, 'platform', null,
    'agency_commission', order_record.platform_fee_ugx,
    'payment_transaction', payment_record.id
  );

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  )
  select order_record.event_id, p_order_id, 'platform', null,
         'provider_fee_recovery', order_record.provider_fee_ugx,
         'payment_transaction', payment_record.id
  where order_record.provider_fee_ugx <> 0;

  insert into public.sms_messages (
    provider_message_id, direction, phone_e164, message_type,
    related_order_id, status
  ) values (
    'PENDING-' || p_order_id::text,
    'outbound', order_record.buyer_phone_e164,
    'ticket_confirmation', p_order_id, 'queued'
  );

  return query select false, total_issued, order_record.order_reference;
end;
$$;

revoke all on function public.fulfill_paid_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fulfill_paid_order(uuid, text, text) to service_role;

create or replace function public.complete_ticket_replacement(
  p_old_ticket_id uuid,
  p_payment_transaction_id uuid,
  p_request_id text default null
)
returns table (
  new_ticket_id uuid,
  new_ticket_code text,
  fee_ugx bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  old_ticket record;
  replacement record;
  payment_record record;
  replacement_fee bigint;
  face_value bigint;
  created_ticket_id uuid;
  created_ticket_code text;
begin
  select t.*, tt.price_ugx
  into old_ticket
  from public.tickets t
  join public.ticket_types tt on tt.id = t.ticket_type_id
  where t.id = p_old_ticket_id
  for update of t;

  if not found or old_ticket.status <> 'active' then
    raise exception 'ticket_not_replaceable';
  end if;

  select * into payment_record
  from public.payment_transactions
  where id = p_payment_transaction_id
    and kind = 'ticket_replacement'
    and status = 'succeeded'
  for update;
  if not found then
    raise exception 'replacement_payment_not_succeeded';
  end if;

  select * into replacement
  from public.ticket_replacements
  where old_ticket_id = p_old_ticket_id
    and status in ('requested', 'fee_pending')
  order by created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'replacement_request_not_found';
  end if;
  if replacement.expires_at is not null and replacement.expires_at <= now() then
    update public.ticket_replacements
    set status = 'failed'
    where id = replacement.id;
    raise exception 'replacement_expired';
  end if;

  replacement_fee := case
    when old_ticket.price_ugx <= 5000 then 1000
    else 2000
  end;

  loop
    created_ticket_code := 'PP-' || upper(
      regexp_replace(replace(replace(encode(gen_random_bytes(10), 'base64'), '/', ''), '+', ''), '[^A-Z0-9]', '', 'g')
    );
    if length(created_ticket_code) > 22 then
      created_ticket_code := substr(created_ticket_code, 1, 22);
    end if;
    exit when not exists (
      select 1 from public.tickets where ticket_code = created_ticket_code
    );
  end loop;

  insert into public.tickets (
    ticket_code, order_id, order_item_id, event_id, ticket_type_id,
    holder_phone_e164, status
  )
  select created_ticket_code, t.order_id, t.order_item_id, t.event_id,
         t.ticket_type_id, t.holder_phone_e164, 'active'
  from public.tickets t
  where t.id = p_old_ticket_id
  returning id into created_ticket_id;

  update public.tickets
  set status = 'replaced',
      replaced_by_ticket_id = created_ticket_id,
      updated_at = now()
  where id = p_old_ticket_id;

  update public.ticket_replacements
  set status = 'completed',
      new_ticket_id = created_ticket_id,
      fee_ugx = replacement_fee,
      payment_transaction_id = p_payment_transaction_id,
      completed_at = now()
  where id = replacement.id;

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  ) values (
    old_ticket.event_id, old_ticket.order_id, 'platform', null,
    'replacement_fee_credit', replacement_fee,
    'ticket_replacement', replacement.id
  );

  return query select created_ticket_id, created_ticket_code, replacement_fee;
end;
$$;

revoke all on function public.complete_ticket_replacement(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_ticket_replacement(uuid, uuid, text) to service_role;

create or replace function public.request_ticket_replacement(
  p_ticket_code text,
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
  ticket_record record;
  order_record record;
  attempt_total integer;
  existing_record record;
  replacement_fee bigint;
  created_replacement_id uuid;
begin
  if p_security_code !~ '^[0-9]{6}$'
     or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_replacement_input';
  end if;

  select t.*, tt.price_ugx
  into ticket_record
  from public.tickets t
  join public.ticket_types tt on tt.id = t.ticket_type_id
  where t.ticket_code = upper(trim(p_ticket_code))
  for update of t;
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

revoke all on function public.request_ticket_replacement(text, text, text) from public, anon, authenticated;
grant execute on function public.request_ticket_replacement(text, text, text) to anon, authenticated;

create or replace function public.check_ticket_sms(
  p_ticket_code text,
  p_phone_e164 text,
  p_security_code text,
  p_request_id text
)
returns table (
  ticket_id uuid,
  event_id uuid,
  ticket_type_name text,
  result text,
  security_code_matches boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  ticket_record record;
  usher_record record;
  order_record record;
  attempt_total integer;
  check_request_id text;
begin
  if p_security_code !~ '^[0-9]{6}$' then
    raise exception 'security code must contain six digits';
  end if;

  check_request_id := coalesce(nullif(trim(p_request_id), ''), gen_random_uuid()::text);

  select t.*, tt.name as type_name
  into ticket_record
  from public.tickets t
  join public.ticket_types tt on tt.id = t.ticket_type_id
  where t.ticket_code = upper(trim(p_ticket_code))
  for update of t;
  if not found then
    return query
    select c.ticket_id, c.event_id, c.ticket_type_name, c.result, false
    from public.check_ticket(p_ticket_code, null::uuid, 'sms', check_request_id, null) c;
    return;
  end if;

  select p.*
  into usher_record
  from public.profiles p
  where p.phone_e164 = p_phone_e164
    and p.role = 'usher'
    and p.status = 'active';
  if not found or not exists (
    select 1
    from public.usher_assignments ua
    where ua.usher_id = usher_record.id
      and ua.event_id = ticket_record.event_id
      and ua.status = 'active'
  ) then
    return query
    select c.ticket_id, c.event_id, c.ticket_type_name, c.result, false
    from public.check_ticket(ticket_record.ticket_code, ticket_record.event_id, 'sms', check_request_id, usher_record.id) c;
    return;
  end if;

  select * into order_record
  from public.orders
  where id = ticket_record.order_id
  for update;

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
    return query select null::uuid, ticket_record.event_id, ticket_record.type_name, 'security_code_locked'::text, false;
    return;
  end if;

  if order_record.security_code_hash is null
     or order_record.security_code_hash !~ '^\$2[aby]\$'
     or crypt(p_security_code, order_record.security_code_hash) <> order_record.security_code_hash then
    return query
    select c.ticket_id, c.event_id, c.ticket_type_name, c.result, false
    from public.check_ticket(ticket_record.ticket_code, ticket_record.event_id, 'sms', check_request_id, usher_record.id) c;
    return;
  end if;

  return query
  select c.ticket_id, c.event_id, c.ticket_type_name, c.result, true
  from public.check_ticket(ticket_record.ticket_code, ticket_record.event_id, 'sms', check_request_id, usher_record.id) c;
end;
$$;

revoke all on function public.check_ticket_sms(text, text, text, text) from public, anon, authenticated;
grant execute on function public.check_ticket_sms(text, text, text, text) to service_role;
