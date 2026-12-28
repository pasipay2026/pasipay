alter table public.organizer_payout_accounts
  add column payout_destination_status text not null default 'not_submitted';

update public.organizer_payout_accounts
set payout_destination_status = case
  when payout_destination_ciphertext is null
    or payout_destination_iv is null
    or payout_destination_auth_tag is null then 'not_submitted'
  when kyc_status = 'verified' then 'verified'
  else 'pending'
end;

alter table public.organizer_payout_accounts
  add constraint organizer_payout_destination_status_check
  check (payout_destination_status in ('not_submitted', 'pending', 'verified', 'rejected'));

create or replace function public.protect_event_activation()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  payout public.organizer_payout_accounts%rowtype;
begin
  if new.status = 'active'
     and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    select * into payout
    from public.organizer_payout_accounts
    where organizer_id = new.organizer_id;

    if not found
       or payout.kyc_status <> 'verified'
       or payout.payout_destination_status <> 'verified'
       or payout.payout_destination_ciphertext is null
       or payout.payout_destination_iv is null
       or payout.payout_destination_auth_tag is null then
      raise exception 'live event activation requires approved KYC and payout details';
    end if;
    new.activated_at = coalesce(new.activated_at, now());
  end if;
  return new;
end;
$$;

create or replace function public.protect_payout_account_changes()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     ) then
    if old.kyc_status is distinct from new.kyc_status
       or old.verified_at is distinct from new.verified_at
       or old.payout_destination_status is distinct from new.payout_destination_status then
      raise exception 'KYC and payout verification fields require Chief Admin or service-role access';
    end if;

    if old.payout_destination_status in ('pending', 'verified')
       and (
         old.payout_country is distinct from new.payout_country
         or old.payout_destination_type is distinct from new.payout_destination_type
         or old.payout_bank_code is distinct from new.payout_bank_code
         or old.payout_account_masked is distinct from new.payout_account_masked
         or old.payout_destination_ciphertext is distinct from new.payout_destination_ciphertext
         or old.payout_destination_iv is distinct from new.payout_destination_iv
         or old.payout_destination_auth_tag is distinct from new.payout_destination_auth_tag
       ) then
      raise exception 'submitted payout details cannot be changed while under review or approved';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.protect_payout_account_insert()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     ) then
    new.kyc_status = 'pending';
    new.verified_at = null;
    new.payout_destination_status = 'not_submitted';
  end if;
  return new;
end;
$$;

create or replace function public.get_event_payout_candidates()
returns table (
  event_id uuid,
  event_name text,
  organizer_id uuid,
  organizer_legal_name text,
  event_ended_at timestamptz,
  fee_bearer text,
  gross_amount_ugx bigint
)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'chief_admin' and status = 'active'
  ) then
    raise exception 'active Chief Admin required';
  end if;

  return query
  select event.id, event.name, event.organizer_id, payout.legal_name,
         coalesce(event.ends_at, event.starts_at + interval '12 hours'),
         event.gateway_fee_bearer,
         coalesce(sum(entry.amount_ugx), 0)::bigint
  from public.events event
  join public.organizer_payout_accounts payout
    on payout.organizer_id = event.organizer_id
   and payout.kyc_status = 'verified'
   and payout.payout_destination_status = 'verified'
   and payout.payout_destination_ciphertext is not null
   and payout.payout_destination_iv is not null
   and payout.payout_destination_auth_tag is not null
  join public.ledger_entries entry
    on entry.event_id = event.id
   and entry.owner_type = 'organizer'
   and entry.owner_id = event.organizer_id
  where coalesce(event.ends_at, event.starts_at + interval '12 hours') <= now()
    and event.status in ('active', 'completed')
    and not exists (select 1 from public.event_payouts payout_record where payout_record.event_id = event.id)
    and not exists (
      select 1 from public.orders order_record
      where order_record.event_id = event.id
        and order_record.status not in ('paid', 'failed', 'expired', 'refunded')
    )
    and not exists (
      select 1
      from public.payment_transactions payment
      join public.orders order_record on order_record.id = payment.order_id
      where order_record.event_id = event.id
        and payment.status in ('initiated', 'pending', 'disputed', 'reversed')
    )
  group by event.id, payout.legal_name
  having coalesce(sum(entry.amount_ugx), 0) > 0
  order by coalesce(event.ends_at, event.starts_at + interval '12 hours');
end;
$$;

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

  if event_record.gateway_fee_bearer = 'buyer' and p_pesapal_fee_ugx <> 0 then
    raise exception 'buyer_borne_pesapal_fee_not_configured';
  end if;

  select coalesce(sum(entry.amount_ugx), 0)::bigint into gross_amount
  from public.ledger_entries entry
  where entry.event_id = p_event_id
    and entry.owner_type = 'organizer'
    and entry.owner_id = event_record.organizer_id;
  if gross_amount <= 0 or p_pesapal_fee_ugx >= gross_amount then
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

  insert into public.event_payouts (
    event_id, organizer_id, gross_amount_ugx, pesapal_fee_ugx,
    payout_amount_ugx, pesapal_settlement_reference, requested_by
  ) values (
    p_event_id, event_record.organizer_id, gross_amount, p_pesapal_fee_ugx,
    gross_amount - p_pesapal_fee_ugx, trim(p_pesapal_settlement_reference), auth.uid()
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
      'payout_amount_ugx', gross_amount - p_pesapal_fee_ugx,
      'pesapal_settlement_reference', trim(p_pesapal_settlement_reference)
    ),
    p_request_id
  );
  return payout_id;
end;
$$;

create or replace function public.request_organizer_event_payout(
  p_event_id uuid,
  p_request_id text
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  event_record public.events%rowtype;
  organizer_net bigint;
  payout_request_id uuid;
begin
  if not public.is_active_account('organizer') then
    raise exception 'active Organizer required';
  end if;
  if p_event_id is null
     or p_request_id is null
     or length(p_request_id) < 8
     or length(p_request_id) > 128 then
    raise exception 'invalid payout request input';
  end if;

  select * into event_record
  from public.events
  where id = p_event_id
    and organizer_id = auth.uid()
  for update;
  if not found then
    raise exception 'event not found';
  end if;
  if coalesce(event_record.ends_at, event_record.starts_at + interval '12 hours') > now()
     or event_record.status not in ('active', 'completed') then
    raise exception 'event_not_eligible_for_payout';
  end if;

  if exists (
    select 1 from public.event_payouts
    where event_id = p_event_id
  ) then
    raise exception 'payout_already_in_progress';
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

  if not exists (
    select 1 from public.organizer_payout_accounts payout
    where payout.organizer_id = auth.uid()
      and payout.kyc_status = 'verified'
      and payout.payout_destination_status = 'verified'
      and payout.payout_destination_ciphertext is not null
      and payout.payout_destination_iv is not null
      and payout.payout_destination_auth_tag is not null
  ) then
    raise exception 'organizer_payout_destination_unverified';
  end if;

  select coalesce(sum(entry.amount_ugx), 0)::bigint into organizer_net
  from public.ledger_entries entry
  where entry.event_id = p_event_id
    and entry.owner_type = 'organizer'
    and entry.owner_id = auth.uid();
  if organizer_net <= 0 then
    raise exception 'no_organizer_revenue';
  end if;

  insert into public.organizer_payout_requests (organizer_id, event_id, request_id)
  values (auth.uid(), p_event_id, p_request_id)
  returning id into payout_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'organizer_payout_requested',
    'event',
    p_event_id,
    jsonb_build_object('payout_request_id', payout_request_id),
    p_request_id
  );
  return payout_request_id;
end;
$$;
