alter table public.organizer_payout_accounts
  add column if not exists payout_branch_code text,
  add column if not exists identity_number_ciphertext text,
  add column if not exists identity_number_iv text,
  add column if not exists identity_number_auth_tag text,
  add column if not exists ura_tin_ciphertext text,
  add column if not exists ura_tin_iv text,
  add column if not exists ura_tin_auth_tag text;

alter table public.kyc_documents
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete restrict,
  add column if not exists review_note text;

grant execute on function public.apply_kyc_document_retention() to service_role;

create or replace function public.apply_kyc_document_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  purged_count integer;
begin
  update public.kyc_documents
  set status = 'purged',
      purged_at = now()
  where status in ('submitted', 'rejected', 'verified')
    and purge_at is not null
    and purge_at <= now();

  get diagnostics purged_count = row_count;
  return purged_count;
end;
$$;

revoke all on function public.apply_kyc_document_retention() from public, anon, authenticated;
grant execute on function public.apply_kyc_document_retention() to service_role;

create or replace function public.expire_ticket_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  update public.orders
  set status = 'expired',
      updated_at = now()
  where status = 'pending'
    and expires_at <= now();
  get diagnostics expired_count = row_count;

  update public.payment_transactions
  set status = 'failed',
      updated_at = now()
  where order_id in (
    select id from public.orders where status = 'expired'
  )
    and status in ('initiated', 'pending');

  return expired_count;
end;
$$;

revoke all on function public.expire_ticket_reservations() from public, anon, authenticated;
grant execute on function public.expire_ticket_reservations() to service_role;

create or replace function public.schedule_kyc_document_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  scheduled_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  with eligible_accounts as (
    select payout.organizer_id,
           greatest(
             coalesce(max(payment.settled_at), max(event.updated_at)),
             max(event.updated_at)
           ) + interval '7 years' as retention_until
    from public.organizer_payout_accounts payout
    join public.events event on event.organizer_id = payout.organizer_id
    left join public.orders order_record on order_record.event_id = event.id
    left join public.payment_transactions payment on payment.order_id = order_record.id
    where payout.kyc_status = 'verified'
      and payout.kyc_retention_until is null
      and not exists (
        select 1
        from public.events pending_event
        where pending_event.organizer_id = payout.organizer_id
          and pending_event.status in ('draft', 'active', 'suspended')
      )
      and not exists (
        select 1
        from public.events final_event
        join public.orders final_order on final_order.event_id = final_event.id
        join public.payment_transactions unsettled_payment on unsettled_payment.order_id = final_order.id
        where final_event.organizer_id = payout.organizer_id
          and (
            unsettled_payment.status = 'disputed'
            or (
              unsettled_payment.status = 'succeeded'
              and unsettled_payment.settlement_status <> 'settled_split'
            )
          )
      )
    group by payout.organizer_id
    having bool_or(event.status in ('completed', 'cancelled'))
  ),
  updated_accounts as (
    update public.organizer_payout_accounts payout
    set kyc_retention_until = eligible.retention_until
    from eligible_accounts eligible
    where payout.organizer_id = eligible.organizer_id
    returning payout.organizer_id, payout.kyc_retention_until
  )
  update public.kyc_documents document
  set purge_at = updated.kyc_retention_until
  from updated_accounts updated
  where document.organizer_id = updated.organizer_id
    and document.status = 'verified';

  get diagnostics scheduled_count = row_count;
  return scheduled_count;
end;
$$;

revoke all on function public.schedule_kyc_document_retention() from public, anon, authenticated;
grant execute on function public.schedule_kyc_document_retention() to service_role;

create table if not exists public.efris_commission_invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  event_id uuid not null references public.events(id) on delete restrict,
  order_reference text not null,
  seller_legal_name text not null,
  commission_amount_ugx bigint not null check (commission_amount_ugx >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'submitted', 'failed')),
  efris_reference text,
  failure_code text,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger efris_commission_invoices_updated_at
before update on public.efris_commission_invoices
for each row execute function public.set_updated_at();

alter table public.efris_commission_invoices enable row level security;
revoke all on public.efris_commission_invoices from public, anon, authenticated;
grant all on public.efris_commission_invoices to service_role;

create index if not exists efris_commission_retry_idx
  on public.efris_commission_invoices(status, next_attempt_at)
  where status in ('pending', 'failed');

create table if not exists public.payment_refund_requests (
  id uuid primary key default gen_random_uuid(),
  payment_transaction_id uuid not null unique references public.payment_transactions(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  requester_id uuid not null references public.profiles(id) on delete restrict,
  amount_ugx bigint not null check (amount_ugx > 0),
  reason text not null,
  status text not null default 'pending'
    check (status in ('pending', 'submitted', 'completed', 'failed')),
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create trigger payment_refund_requests_updated_at
before update on public.payment_refund_requests
for each row execute function public.set_updated_at();

alter table public.payment_refund_requests enable row level security;
revoke all on public.payment_refund_requests from public, anon, authenticated;
grant all on public.payment_refund_requests to service_role;

create or replace function public.enqueue_efris_commission_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.entry_type = 'agency_commission'
     and new.order_id is not null
     and new.owner_type = 'platform'
     and new.amount_ugx > 0 then
    insert into public.efris_commission_invoices (
      order_id, event_id, order_reference, seller_legal_name, commission_amount_ugx
    )
    select order_record.id, order_record.event_id, order_record.order_reference,
           event_payout.legal_name, new.amount_ugx
    from public.orders order_record
    join public.events event on event.id = order_record.event_id
    join public.organizer_payout_accounts event_payout on event_payout.organizer_id = event.organizer_id
    where order_record.id = new.order_id
    on conflict (order_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger ledger_enqueue_efris_commission
after insert on public.ledger_entries
for each row execute function public.enqueue_efris_commission_invoice();

create or replace function public.apply_payment_dispute(
  p_payment_transaction_id uuid,
  p_provider_reference text,
  p_dispute_lost boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_record public.payment_transactions%rowtype;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  select * into payment_record
  from public.payment_transactions
  where id = p_payment_transaction_id
    and provider_reference = p_provider_reference
  for update;
  if not found then
    raise exception 'payment_transaction_not_found';
  end if;

  update public.payment_transactions
  set status = 'disputed',
      settlement_status = 'held_dispute',
      updated_at = now()
  where id = payment_record.id
    and status <> 'refunded';

  if payment_record.order_id is not null then
    update public.orders
    set status = 'disputed',
        updated_at = now()
    where id = payment_record.order_id
      and status not in ('refunded', 'partially_refunded');

    if p_dispute_lost then
      insert into public.ledger_entries (
        event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
        reference_type, reference_id
      )
      select order_record.event_id, order_record.id, 'organizer',
             event.organizer_id, 'dispute_debit', -order_record.organizer_share_ugx,
             'payment_transaction', payment_record.id
      from public.orders order_record
      join public.events event on event.id = order_record.event_id
      where order_record.id = payment_record.order_id
        and order_record.organizer_share_ugx <> 0
      on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;

      insert into public.ledger_entries (
        event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
        reference_type, reference_id
      )
      select order_record.event_id, order_record.id, 'platform', null,
             'agency_commission_refund', -order_record.platform_fee_ugx,
             'payment_transaction', payment_record.id
      from public.orders order_record
      where order_record.id = payment_record.order_id
        and order_record.platform_fee_ugx <> 0
      on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;

      insert into public.ledger_entries (
        event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
        reference_type, reference_id
      )
      select order_record.event_id, order_record.id, 'platform', null,
             'provider_fee_refund', -order_record.provider_fee_ugx,
             'payment_transaction', payment_record.id
      from public.orders order_record
      where order_record.id = payment_record.order_id
        and order_record.provider_fee_ugx <> 0
      on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;

      update public.tickets
      set status = 'cancelled',
          updated_at = now()
      where order_id = payment_record.order_id
        and status = 'active';
    end if;
  end if;

  insert into public.system_notifications (
    severity, category, event_id, dedupe_key, message
  )
  select
    'critical', 'payment_dispute', event.id,
    'payment-dispute:' || payment_record.id::text,
    'A Flutterwave dispute requires review before settlement or refund.'
  from public.orders order_record
  join public.events event on event.id = order_record.event_id
  where order_record.id = payment_record.order_id
  on conflict (dedupe_key) do update
  set status = 'open',
      resolved_at = null,
      created_at = now();

  return true;
end;
$$;

revoke all on function public.apply_payment_dispute(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_payment_dispute(uuid, text, boolean) to service_role;

create or replace function public.apply_full_payment_refund(
  p_payment_transaction_id uuid,
  p_provider_reference text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_record public.payment_transactions%rowtype;
  order_record public.orders%rowtype;
  organizer_id uuid;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  select * into payment_record
  from public.payment_transactions
  where id = p_payment_transaction_id
    and provider_reference = p_provider_reference
  for update;
  if not found then
    raise exception 'payment_transaction_not_found';
  end if;

  if payment_record.status = 'refunded' then
    return true;
  end if;
  if payment_record.status not in ('succeeded', 'disputed') or payment_record.kind <> 'ticket_sale' then
    raise exception 'payment_not_refundable';
  end if;

  select * into order_record
  from public.orders
  where id = payment_record.order_id
  for update;
  if not found or order_record.status not in ('paid', 'disputed') then
    raise exception 'order_not_refundable';
  end if;

  select event.organizer_id into organizer_id
  from public.events event
  where event.id = order_record.event_id;

  update public.payment_transactions
  set status = 'refunded',
      settlement_status = 'held_dispute',
      updated_at = now()
  where id = payment_record.id;

  update public.orders
  set status = 'refunded',
      updated_at = now()
  where id = order_record.id;

  update public.tickets
  set status = 'refunded',
      updated_at = now()
  where order_id = order_record.id
    and status in ('active', 'used');

  update public.payment_refund_requests
  set status = 'completed',
      completed_at = now()
  where payment_transaction_id = payment_record.id
    and status in ('pending', 'submitted');

  if order_record.organizer_share_ugx <> 0 then
    insert into public.ledger_entries (
      event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
      reference_type, reference_id
    ) values (
      order_record.event_id, order_record.id, 'organizer', organizer_id,
      'refund_debit', -order_record.organizer_share_ugx,
      'payment_transaction', payment_record.id
    )
    on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;
  end if;

  if order_record.platform_fee_ugx <> 0 then
    insert into public.ledger_entries (
      event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
      reference_type, reference_id
    ) values (
      order_record.event_id, order_record.id, 'platform', null,
      'agency_commission_refund', -order_record.platform_fee_ugx,
      'payment_transaction', payment_record.id
    )
    on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;
  end if;

  if order_record.provider_fee_ugx <> 0 then
    insert into public.ledger_entries (
      event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
      reference_type, reference_id
    ) values (
      order_record.event_id, order_record.id, 'platform', null,
      'provider_fee_refund', -order_record.provider_fee_ugx,
      'payment_transaction', payment_record.id
    )
    on conflict (owner_type, entry_type, reference_type, reference_id) do nothing;
  end if;

  return true;
end;
$$;

revoke all on function public.apply_full_payment_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_full_payment_refund(uuid, text) to service_role;
