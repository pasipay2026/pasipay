alter table public.orders
  add column if not exists idempotency_request_hash text;

alter table public.payment_transactions
  add column if not exists settled_at timestamptz,
  add column if not exists settlement_reference text;

alter table public.sms_messages
  add column if not exists attempt_count integer not null default 0
    check (attempt_count >= 0),
  add column if not exists last_attempt_at timestamptz,
  add column if not exists next_attempt_at timestamptz;

create table if not exists public.flutterwave_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'failed')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.flutterwave_webhook_events enable row level security;
revoke all on public.flutterwave_webhook_events from public, anon, authenticated;
grant all on public.flutterwave_webhook_events to service_role;

create or replace function public.get_event_revenue(p_event_id uuid)
returns table (
gross_face_value_ugx text,
platform_commission_ugx text,
provider_fee_ugx text,
organizer_net_allocated_ugx text,
organizer_net_settled_ugx text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_account('organizer')
     or not public.owns_event(p_event_id) then
    raise exception 'active Organizer must own the event';
  end if;

  return query
  select
    coalesce((
      select sum(case when order_record.status = 'refunded' then 0 else order_record.subtotal_ugx end)
      from public.orders order_record
      where order_record.event_id = p_event_id
        and order_record.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
    ), 0)::text,
    coalesce(sum(entry.amount_ugx) filter (
      where entry.entry_type in ('agency_commission', 'agency_commission_refund')
        and entry.owner_type = 'platform'
    ), 0)::text,
    coalesce(sum(entry.amount_ugx) filter (
      where entry.entry_type in ('provider_fee_recovery', 'provider_fee_refund')
        and entry.owner_type = 'platform'
    ), 0)::text,
    coalesce(sum(entry.amount_ugx) filter (
      where entry.owner_type = 'organizer'
        and entry.entry_type in ('sale_split_credit', 'refund_debit', 'dispute_debit')
    ), 0)::text,
    coalesce(sum(entry.amount_ugx) filter (
      where entry.owner_type = 'organizer'
        and (
          (entry.entry_type = 'sale_split_credit' and transaction.settlement_status = 'settled_split')
          or entry.entry_type in ('refund_debit', 'dispute_debit')
        )
    ), 0)::text
  from public.ledger_entries entry
  left join public.payment_transactions transaction
    on entry.reference_type = 'payment_transaction'
   and entry.reference_id = transaction.id
  where entry.event_id = p_event_id;
end;
$$;

revoke all on function public.get_event_revenue(uuid) from public, anon;
grant execute on function public.get_event_revenue(uuid) to authenticated;

create index if not exists sms_messages_retry_idx
  on public.sms_messages(status, next_attempt_at)
  where direction = 'outbound';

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
  event_record public.events%rowtype;
  payout_record public.organizer_payout_accounts%rowtype;
  item record;
  ticket_type_record public.ticket_types%rowtype;
  existing_order public.orders%rowtype;
  created_order_id uuid;
  created_order_reference text;
  request_items jsonb;
  request_hash text;
  subtotal bigint := 0;
  platform_fee bigint;
  provider_fee bigint;
  organizer_share bigint;
  total_paid bigint;
  committed bigint;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  if p_buyer_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     or p_security_code !~ '^[0-9]{6}$'
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$'
     or p_items is null
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 20
     or p_channel not in ('web', 'sms')
     or p_channel is null then
    raise exception 'invalid reservation input';
  end if;

  select jsonb_agg(
    jsonb_build_object('ticket_type_id', item.ticket_type_id, 'quantity', item.quantity)
    order by item.ticket_type_id
  )
  into request_items
  from (
    select ticket_type_id, sum(quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    group by ticket_type_id
  ) item;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    where ticket_type_id is null or quantity is null or quantity < 1 or quantity > 20
  ) or exists (
    select 1
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    group by ticket_type_id
    having sum(quantity) > 20
  ) then
    raise exception 'invalid_ticket_quantity';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'event_id', p_event_id,
    'buyer_phone_e164', p_buyer_phone_e164,
    'buyer_name', nullif(trim(p_buyer_name), ''),
    'items', request_items
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended('guest-order:' || p_idempotency_key, 0));
  select * into existing_order
  from public.orders
  where idempotency_key = p_idempotency_key;

  if found then
    if existing_order.idempotency_request_hash is distinct from request_hash
       or crypt(p_security_code, existing_order.security_code_hash) <> existing_order.security_code_hash then
      raise exception 'idempotency_key_reused';
    end if;
    return query
    select existing_order.id, existing_order.order_reference, existing_order.expires_at,
           existing_order.subtotal_ugx, existing_order.platform_fee_ugx,
           existing_order.provider_fee_ugx, existing_order.organizer_share_ugx,
           existing_order.total_paid_ugx, existing_order.disclosed_seller_name;
    return;
  end if;

  select * into event_record
  from public.events
  where id = p_event_id and status = 'active';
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

  perform ticket_type.id
  from public.ticket_types ticket_type
  join (
    select distinct requested.ticket_type_id
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
  ) requested on requested.ticket_type_id = ticket_type.id
  where ticket_type.event_id = p_event_id
  order by ticket_type.id
  for update of ticket_type;

  for item in
    select requested.ticket_type_id, sum(requested.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    group by requested.ticket_type_id
    order by requested.ticket_type_id
  loop
    select * into ticket_type_record
    from public.ticket_types
    where id = item.ticket_type_id
      and event_id = p_event_id
      and status = 'active';
    if not found then
      raise exception 'invalid_ticket_type';
    end if;

    select count(*) into committed
    from public.tickets ticket
    where ticket.ticket_type_id = ticket_type_record.id
      and ticket.status in ('active', 'used', 'replaced');

    committed := committed + coalesce((
      select sum(order_item.quantity)
      from public.order_items order_item
      join public.orders existing on existing.id = order_item.order_id
      where order_item.ticket_type_id = ticket_type_record.id
        and existing.status = 'pending'
        and existing.expires_at > now()
    ), 0);

    if committed + item.quantity > ticket_type_record.capacity then
      raise exception 'insufficient_capacity';
    end if;

    subtotal := subtotal + (ticket_type_record.price_ugx * item.quantity);
  end loop;

  platform_fee := round(subtotal * 7.0 / 100.0);
  provider_fee := round(subtotal * 3.0 / 100.0);
  organizer_share := subtotal - platform_fee
    - case when event_record.gateway_fee_bearer = 'organizer' then provider_fee else 0 end;
  total_paid := subtotal
    + case when event_record.gateway_fee_bearer = 'buyer' then provider_fee else 0 end;

  if platform_fee < 0 or provider_fee < 0 or organizer_share < 0
     or total_paid < subtotal then
    raise exception 'invalid_fee_breakdown';
  end if;

  created_order_reference := 'PP-' || upper(encode(gen_random_bytes(18), 'hex'));

  insert into public.orders (
    order_reference, event_id, buyer_phone_e164, buyer_name,
    security_code_hash, status, expires_at, fee_bearer,
    disclosed_seller_name, subtotal_ugx, platform_fee_ugx,
    organizer_share_ugx, provider_fee_ugx, total_paid_ugx,
    idempotency_key, idempotency_request_hash
  ) values (
    created_order_reference, p_event_id, p_buyer_phone_e164,
    nullif(trim(p_buyer_name), ''), crypt(p_security_code, gen_salt('bf', 10)),
    'pending', now() + interval '15 minutes', event_record.gateway_fee_bearer,
    payout_record.legal_name, subtotal, platform_fee,
    organizer_share, provider_fee, total_paid,
    p_idempotency_key, request_hash
  )
  returning id into created_order_id;

  for item in
    select requested.ticket_type_id, sum(requested.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    group by requested.ticket_type_id
    order by requested.ticket_type_id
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
  select created.id, created.order_reference, created.expires_at,
         created.subtotal_ugx, created.platform_fee_ugx,
         created.provider_fee_ugx, created.organizer_share_ugx,
         created.total_paid_ugx, created.disclosed_seller_name
  from public.orders created
  where created.id = created_order_id;
end;
$$;

revoke all on function public.create_reserved_order(uuid, text, text, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.create_reserved_order(uuid, text, text, text, jsonb, text, text)
  to service_role;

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
  order_record public.orders%rowtype;
  payment_record public.payment_transactions%rowtype;
  item_record record;
  ticket_type_record public.ticket_types%rowtype;
  new_ticket_id uuid;
  new_ticket_code text;
  ticket_index integer;
  total_issued integer := 0;
  committed bigint;
  has_capacity boolean := true;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  select * into payment_record
  from public.payment_transactions payment
  where payment.order_id = p_order_id
    and payment.provider_reference = p_provider_reference
    and (payment.provider_transaction_id = p_provider_transaction_id
      or payment.provider_transaction_id is null)
  for update;
  if not found then
    raise exception 'payment_transaction_not_found';
  end if;

  select * into order_record
  from public.orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  if payment_record.status = 'succeeded' then
    select count(*)::integer into total_issued
    from public.tickets ticket
    where ticket.order_id = p_order_id;
    return query select true, total_issued, order_record.order_reference;
    return;
  end if;

  if order_record.status not in ('pending', 'expired') then
    raise exception 'invalid_order_state';
  end if;

  perform ticket_type.id
  from public.ticket_types ticket_type
  join public.order_items order_item on order_item.ticket_type_id = ticket_type.id
  where order_item.order_id = p_order_id
  order by ticket_type.id
  for update of ticket_type;

  if order_record.status = 'expired' then
    for item_record in
      select order_item.ticket_type_id, sum(order_item.quantity)::integer as quantity
      from public.order_items order_item
      where order_item.order_id = p_order_id
      group by order_item.ticket_type_id
      order by order_item.ticket_type_id
    loop
      select * into ticket_type_record
      from public.ticket_types
      where id = item_record.ticket_type_id;

      select count(*) into committed
      from public.tickets ticket
      where ticket.ticket_type_id = item_record.ticket_type_id
        and ticket.status in ('active', 'used', 'replaced');

      committed := committed + coalesce((
        select sum(other_item.quantity)
        from public.order_items other_item
        join public.orders other_order on other_order.id = other_item.order_id
        where other_item.ticket_type_id = item_record.ticket_type_id
          and other_order.status = 'pending'
          and other_order.expires_at > now()
      ), 0);

      if committed + item_record.quantity > ticket_type_record.capacity then
        has_capacity := false;
        exit;
      end if;
    end loop;
  end if;

  update public.payment_transactions
  set status = 'succeeded',
      settlement_status = case when has_capacity then 'pending_t1' else 'held_dispute' end,
      provider_transaction_id = p_provider_transaction_id,
      confirmed_at = coalesce(confirmed_at, now())
  where id = payment_record.id;

  if not has_capacity then
    update public.orders
    set status = 'disputed',
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = p_order_id;

    insert into public.system_notifications (
      severity, category, event_id, dedupe_key, message
    ) values (
      'critical', 'late_payment_capacity', order_record.event_id,
      'late-payment-capacity:' || p_order_id::text,
      'A verified payment arrived after its reservation expired and ticket capacity is no longer available. Review and refund the order.'
    )
    on conflict (dedupe_key) do update
    set created_at = now(),
        status = 'open',
        resolved_at = null
    where public.system_notifications.created_at <= now() - interval '15 minutes'
       or public.system_notifications.status = 'resolved';

    return query select false, 0, order_record.order_reference;
    return;
  end if;

  update public.orders
  set status = 'paid',
      paid_at = coalesce(paid_at, now()),
      updated_at = now()
  where id = p_order_id;

  for item_record in
    select order_item.*, ticket_type.event_id
    from public.order_items order_item
    join public.ticket_types ticket_type on ticket_type.id = order_item.ticket_type_id
    where order_item.order_id = p_order_id
  loop
    for ticket_index in 1..item_record.quantity
    loop
      loop
        new_ticket_code := 'PP-' || upper(encode(gen_random_bytes(16), 'hex'));
        exit when not exists (
          select 1 from public.tickets ticket where ticket.ticket_code = new_ticket_code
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

      insert into public.sms_messages (
        direction, phone_e164, message_type, related_order_id,
        related_ticket_id, status, attempt_count, idempotency_key
      ) values (
        'outbound', order_record.buyer_phone_e164, 'ticket_confirmation',
        p_order_id, new_ticket_id, 'queued', 0,
        'ticket-confirmation:' || new_ticket_id::text
      )
      on conflict (idempotency_key) where idempotency_key is not null do nothing;
    end loop;
  end loop;

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  )
  select order_record.event_id, p_order_id, 'organizer',
         event.organizer_id, 'sale_split_credit', order_record.organizer_share_ugx,
         'payment_transaction', payment_record.id
  from public.events event
  where event.id = order_record.event_id
    and order_record.organizer_share_ugx <> 0;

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

  return query select false, total_issued, order_record.order_reference;
end;
$$;

revoke all on function public.fulfill_paid_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fulfill_paid_order(uuid, text, text) to service_role;
