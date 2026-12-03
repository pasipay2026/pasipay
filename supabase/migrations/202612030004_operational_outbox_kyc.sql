alter table public.organizer_payout_accounts
  add column if not exists payout_destination_ciphertext text,
  add column if not exists payout_destination_iv text,
  add column if not exists payout_destination_auth_tag text,
  add column if not exists subaccount_provisioning_status text not null default 'not_started'
    check (subaccount_provisioning_status in ('not_started', 'in_progress', 'completed', 'failed'));

alter table public.sms_messages
  add column if not exists idempotency_key text;

create unique index if not exists sms_messages_idempotency_key_unique
  on public.sms_messages(idempotency_key)
  where idempotency_key is not null;

create unique index if not exists ledger_entries_reference_unique
  on public.ledger_entries(owner_type, entry_type, reference_type, reference_id);

alter table public.kyc_documents
  drop constraint if exists kyc_documents_status_check;

alter table public.kyc_documents
  add constraint kyc_documents_status_check
  check (status in ('submitted', 'rejected', 'verified', 'purged'));

create or replace function public.record_security_code_failure(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  current_attempt_count integer;
begin
  delete from public.security_code_attempts
  where updated_at < clock_timestamp() - interval '15 minutes';

  insert into public.security_code_attempts (order_id, window_started_at, attempt_count, updated_at)
  values (p_order_id, clock_timestamp(), 1, clock_timestamp())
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
  returning attempt_count into current_attempt_count;

  return current_attempt_count;
end;
$$;

revoke all on function public.record_security_code_failure(uuid) from public, anon, authenticated;

create or replace function public.check_ticket_with_code(
  p_ticket_code text,
  p_event_id uuid,
  p_security_code text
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

revoke all on function public.check_ticket_with_code(text, uuid, text) from public, anon;
grant execute on function public.check_ticket_with_code(text, uuid, text) to authenticated;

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
  failed_attempts integer;
  check_request_id text;
begin
  if p_security_code !~ '^[0-9]{6}$' then
    raise exception 'security code must contain six digits';
  end if;

  check_request_id := coalesce(nullif(trim(p_request_id), ''), gen_random_uuid()::text);
  select ticket.*, ticket_type.name as type_name
  into ticket_record
  from public.tickets ticket
  join public.ticket_types ticket_type on ticket_type.id = ticket.ticket_type_id
  where ticket.ticket_code = upper(trim(p_ticket_code))
  for update of ticket;
  if not found then
    return query
    select checked.ticket_id, checked.event_id, checked.ticket_type_name,
           checked.result, false
    from public.check_ticket(p_ticket_code, null::uuid, 'sms', check_request_id, null) checked;
    return;
  end if;

  select profile.* into usher_record
  from public.profiles profile
  where profile.phone_e164 = p_phone_e164
    and profile.role = 'usher'
    and profile.status = 'active';
  if not found or not exists (
    select 1
    from public.usher_assignments assignment
    where assignment.usher_id = usher_record.id
      and assignment.event_id = ticket_record.event_id
      and assignment.status = 'active'
  ) then
    return query
    select checked.ticket_id, checked.event_id, checked.ticket_type_name,
           checked.result, false
    from public.check_ticket(
      ticket_record.ticket_code, ticket_record.event_id, 'sms',
      check_request_id, usher_record.id
    ) checked;
    return;
  end if;

  select * into order_record
  from public.orders
  where id = ticket_record.order_id
  for update;

  if order_record.security_code_hash is null
     or order_record.security_code_hash !~ '^\$2[aby]\$'
     or crypt(p_security_code, order_record.security_code_hash) <> order_record.security_code_hash then
    failed_attempts := public.record_security_code_failure(ticket_record.order_id);
    if failed_attempts > 5 then
      return query
      select null::uuid, ticket_record.event_id, ticket_record.type_name,
             'security_code_locked'::text, false;
      return;
    end if;
    return query
    select null::uuid, ticket_record.event_id, ticket_record.type_name,
           'security_code_mismatch'::text, false;
    return;
  end if;

  return query
  select checked.ticket_id, checked.event_id, checked.ticket_type_name,
         checked.result, true
  from public.check_ticket(
    ticket_record.ticket_code, ticket_record.event_id, 'sms',
    check_request_id, usher_record.id
  ) checked;
end;
$$;

revoke all on function public.check_ticket_sms(text, text, text, text) from public, anon, authenticated;
grant execute on function public.check_ticket_sms(text, text, text, text) to service_role;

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
  replacement_record public.ticket_replacements%rowtype;
  old_ticket public.tickets%rowtype;
  payment_record public.payment_transactions%rowtype;
  created_ticket_id uuid;
  created_ticket_code text;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;

  select * into replacement_record
  from public.ticket_replacements replacement
  where replacement.payment_transaction_id = p_payment_transaction_id
     or (
       replacement.old_ticket_id = p_old_ticket_id
       and replacement.status in ('requested', 'fee_pending', 'completed')
     )
  order by case when replacement.payment_transaction_id = p_payment_transaction_id then 0 else 1 end,
           replacement.created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'replacement_request_not_found';
  end if;

  if replacement_record.status = 'completed' and replacement_record.new_ticket_id is not null then
    return query
    select new_ticket.id, new_ticket.ticket_code, replacement_record.fee_ugx
    from public.tickets new_ticket
    where new_ticket.id = replacement_record.new_ticket_id;
    return;
  end if;

  select * into payment_record
  from public.payment_transactions payment
  where payment.id = p_payment_transaction_id
    and payment.kind = 'ticket_replacement'
    and payment.status = 'succeeded'
  for update;
  if not found or payment_record.amount_ugx <> replacement_record.fee_ugx then
    raise exception 'replacement_payment_not_succeeded';
  end if;
  if replacement_record.expires_at is not null and replacement_record.expires_at <= now() then
    update public.ticket_replacements
    set status = 'failed'
    where id = replacement_record.id;
    raise exception 'replacement_expired';
  end if;

  select * into old_ticket
  from public.tickets ticket
  where ticket.id = p_old_ticket_id
  for update;
  if not found or old_ticket.status <> 'active' then
    raise exception 'ticket_not_replaceable';
  end if;

  loop
    created_ticket_code := 'PP-' || upper(encode(gen_random_bytes(16), 'hex'));
    exit when not exists (
      select 1 from public.tickets ticket where ticket.ticket_code = created_ticket_code
    );
  end loop;

  insert into public.tickets (
    ticket_code, order_id, order_item_id, event_id, ticket_type_id,
    holder_phone_e164, status
  ) values (
    created_ticket_code, old_ticket.order_id, old_ticket.order_item_id,
    old_ticket.event_id, old_ticket.ticket_type_id, old_ticket.holder_phone_e164, 'active'
  )
  returning id into created_ticket_id;

  update public.tickets
  set status = 'replaced',
      replaced_by_ticket_id = created_ticket_id,
      updated_at = now()
  where id = p_old_ticket_id;

  update public.ticket_replacements
  set status = 'completed',
      new_ticket_id = created_ticket_id,
      payment_transaction_id = p_payment_transaction_id,
      completed_at = now()
  where id = replacement_record.id;

  insert into public.ledger_entries (
    event_id, order_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  ) values (
    old_ticket.event_id, old_ticket.order_id, 'platform', null,
    'replacement_fee_credit', replacement_record.fee_ugx,
    'ticket_replacement', replacement_record.id
  );

  insert into public.sms_messages (
    direction, phone_e164, message_type, related_order_id, related_ticket_id,
    status, attempt_count, idempotency_key
  ) values (
    'outbound', replacement_record.requested_phone_e164, 'ticket_replacement',
    old_ticket.order_id, created_ticket_id, 'queued', 0,
    'ticket-replacement:' || replacement_record.id::text
  )
  on conflict (idempotency_key) where idempotency_key is not null do nothing;

  return query select created_ticket_id, created_ticket_code, replacement_record.fee_ugx;
end;
$$;

revoke all on function public.complete_ticket_replacement(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_ticket_replacement(uuid, uuid, text) to service_role;
