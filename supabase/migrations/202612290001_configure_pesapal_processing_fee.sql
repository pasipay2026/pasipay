create or replace function public.create_reserved_order(
  p_event_id uuid,
  p_buyer_phone_e164 text,
  p_buyer_name text,
  p_security_code text,
  p_items jsonb,
  p_idempotency_key text,
  p_channel text default 'web'
) returns table(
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
set search_path to 'public', 'extensions'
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
  provider_fee bigint := 0;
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
     or p_channel <> 'web'
     or p_channel is null then
    raise exception 'invalid reservation input';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'ticket_type_id', request_item.ticket_type_id,
      'quantity', request_item.quantity
    )
    order by request_item.ticket_type_id
  )
  into request_items
  from (
    select ticket_type_id, sum(quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as requested(ticket_type_id uuid, quantity integer)
    group by ticket_type_id
  ) request_item;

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
  where id = p_event_id
    and status = 'active'
    and coalesce(ends_at, starts_at + interval '12 hours') > now();
  if not found then
    raise exception 'event_not_active';
  end if;

  select * into payout_record
  from public.organizer_payout_accounts
  where organizer_id = event_record.organizer_id
    and kyc_status = 'verified'
    and payout_destination_ciphertext is not null
    and payout_destination_iv is not null
    and payout_destination_auth_tag is not null;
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
    group by ticket_type_id
    order by ticket_type_id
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
  if event_record.gateway_fee_bearer = 'buyer' then
    -- 3.5% of (subtotal + fee) simplifies to fee = subtotal * 7 / 193.
    provider_fee := round(subtotal::numeric * 7 / 193)::bigint;
  end if;
  organizer_share := subtotal - platform_fee;
  if subtotal::numeric + provider_fee > 9223372036854775807 then
    raise exception 'invalid_fee_breakdown';
  end if;
  total_paid := subtotal + provider_fee;
  if platform_fee < 0 or organizer_share < 0 then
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
    group by ticket_type_id
    order by ticket_type_id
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

alter table public.event_payouts
  drop constraint if exists event_payouts_check;

alter table public.event_payouts
  add constraint event_payouts_check
  check (
    gross_amount_ugx = pesapal_fee_ugx + payout_amount_ugx
    or gross_amount_ugx = payout_amount_ugx
  );

create or replace function public.request_event_payout(
  p_event_id uuid,
  p_pesapal_fee_ugx bigint,
  p_pesapal_settlement_reference text,
  p_request_id text
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  event_record public.events%rowtype;
  gross_amount bigint;
  payout_amount bigint;
  payout_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'chief_admin' and status = 'active'
  ) then
    raise exception 'active Chief Admin required';
  end if;
  if p_event_id is null
     or p_pesapal_fee_ugx is null or p_pesapal_fee_ugx < 0
     or p_pesapal_settlement_reference is null
     or length(trim(p_pesapal_settlement_reference)) < 4
     or length(trim(p_pesapal_settlement_reference)) > 120
     or p_request_id is null
     or length(p_request_id) < 8 then
    raise exception 'invalid payout input';
  end if;

  select * into event_record
  from public.events
  where id = p_event_id
  for update;
  if not found
     or coalesce(event_record.ends_at, event_record.starts_at + interval '12 hours') > now()
     or event_record.status not in ('active', 'completed') then
    raise exception 'event_not_eligible_for_payout';
  end if;

  if exists (
    select 1 from public.orders
    where event_id = p_event_id
      and status not in ('paid', 'failed', 'expired', 'refunded')
  ) or exists (
    select 1
    from public.payment_transactions payment
    join public.orders order_record on order_record.id = payment.order_id
    where order_record.event_id = p_event_id
      and payment.status in ('initiated', 'pending', 'disputed', 'reversed')
  ) then
    raise exception 'event_has_unresolved_payments';
  end if;

  select coalesce(sum(entry.amount_ugx), 0)::bigint into gross_amount
  from public.ledger_entries entry
  where entry.event_id = p_event_id
    and entry.owner_type = 'organizer'
    and entry.owner_id = event_record.organizer_id;
  if gross_amount <= 0
     or (event_record.gateway_fee_bearer = 'organizer' and p_pesapal_fee_ugx >= gross_amount) then
    raise exception 'invalid_payout_amount';
  end if;

  if not exists (
    select 1 from public.organizer_payout_accounts payout
    where payout.organizer_id = event_record.organizer_id
      and payout.kyc_status = 'verified'
      and payout.payout_destination_status = 'verified'
      and payout.payout_destination_ciphertext is not null
      and payout.payout_destination_iv is not null
      and payout.payout_destination_auth_tag is not null
  ) then
    raise exception 'organizer_payout_destination_unverified';
  end if;

  payout_amount := case
    when event_record.gateway_fee_bearer = 'buyer' then gross_amount
    else gross_amount - p_pesapal_fee_ugx
  end;

  insert into public.event_payouts (
    event_id, organizer_id, gross_amount_ugx, pesapal_fee_ugx,
    payout_amount_ugx, pesapal_settlement_reference, requested_by
  ) values (
    p_event_id, event_record.organizer_id, gross_amount, p_pesapal_fee_ugx,
    payout_amount, trim(p_pesapal_settlement_reference), auth.uid()
  )
  returning id into payout_id;

  update public.events set status = 'completed' where id = p_event_id;
  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata, request_id
  ) values (
    auth.uid(), 'organizer_payout_submitted_for_confirmation', 'event_payout', payout_id,
    jsonb_build_object(
      'event_id', p_event_id,
      'gross_amount_ugx', gross_amount,
      'pesapal_fee_ugx', p_pesapal_fee_ugx,
      'payout_amount_ugx', payout_amount,
      'pesapal_settlement_reference', trim(p_pesapal_settlement_reference)
    ),
    p_request_id
  );
  return payout_id;
end;
$$;
