-- Fresh-project PasiPay schema snapshot, validated against the local Supabase stack.
-- This is the single baseline migration for a new, empty Supabase project.
create extension if not exists pgcrypto with schema extensions;
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE TYPE "public"."profile_status" AS ENUM (
    'active',
    'suspended',
    'locked'
);


ALTER TYPE "public"."profile_status" OWNER TO "postgres";


CREATE TYPE "public"."user_role" AS ENUM (
    'attendee',
    'organizer',
    'usher',
    'admin',
    'chief_admin'
);


ALTER TYPE "public"."user_role" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apply_full_payment_refund"("p_payment_transaction_id" "uuid", "p_provider_reference" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."apply_full_payment_refund"("p_payment_transaction_id" "uuid", "p_provider_reference" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apply_kyc_document_retention"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."apply_kyc_document_retention"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apply_payment_dispute"("p_payment_transaction_id" "uuid", "p_provider_reference" "text", "p_dispute_lost" boolean DEFAULT false) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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
    'A payment dispute requires review before settlement or refund.'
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


ALTER FUNCTION "public"."apply_payment_dispute"("p_payment_transaction_id" "uuid", "p_provider_reference" "text", "p_dispute_lost" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_invited_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1 from public.profiles
       where id = p_actor_id and role = 'chief_admin' and status = 'active'
     ) then
    raise exception 'service role and active Chief Admin required';
  end if;

  update public.profiles set role = 'admin'
  where id = p_admin_id and role = 'attendee' and status = 'active';
  if not found then
    raise exception 'invited account profile is unavailable';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    p_actor_id,
    'admin_account_updated',
    'profile',
    p_admin_id,
    jsonb_build_object('role', 'admin', 'action', 'invited'),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."assign_invited_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_invited_chief_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1 from public.profiles
       where id = p_actor_id and role = 'chief_admin' and status = 'active'
     ) then
    raise exception 'service role and active Chief Admin required';
  end if;

  update public.profiles set role = 'chief_admin'
  where id = p_admin_id and role = 'attendee' and status = 'active';
  if not found then
    raise exception 'invited account profile is unavailable';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    p_actor_id,
    'admin_account_updated',
    'profile',
    p_admin_id,
    jsonb_build_object('role', 'chief_admin', 'action', 'invited'),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."assign_invited_chief_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_invited_usher"("p_actor_id" "uuid", "p_event_id" "uuid", "p_usher_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1 from public.profiles
       where id = p_actor_id and role = 'organizer' and status = 'active'
     )
     or not exists (
       select 1 from public.events
       where id = p_event_id and organizer_id = p_actor_id
     ) then
    raise exception 'service role, active Organizer, and owned event required';
  end if;

  update public.profiles set role = 'usher'
  where id = p_usher_id and role = 'attendee' and status = 'active';
  if not found then
    raise exception 'invited account profile is unavailable';
  end if;

  insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
  values (p_actor_id, p_usher_id, null, 'active');

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    p_actor_id,
    'usher_invited',
    'event',
    p_event_id,
    jsonb_build_object('usher_id', p_usher_id),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."assign_invited_usher"("p_actor_id" "uuid", "p_event_id" "uuid", "p_usher_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assigned_to_event"("event_uuid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.usher_assignments ua
    join public.profiles p on p.id = auth.uid()
    where ua.usher_id = auth.uid()
      and ua.event_id = event_uuid
      and ua.status = 'active'
      and p.role = 'usher'
      and p.status = 'active'
  );
$$;


ALTER FUNCTION "public"."assigned_to_event"("event_uuid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."attach_order_to_attendee"("p_order_id" "uuid", "p_attendee_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1
       from public.profiles
       where id = p_attendee_id
         and role = 'attendee'
         and status = 'active'
     ) then
    raise exception 'service role and active Attendee required';
  end if;

  update public.orders
  set attendee_id = p_attendee_id
  where id = p_order_id
    and (attendee_id is null or attendee_id = p_attendee_id);

  if not found then
    raise exception 'order could not be linked to this Attendee';
  end if;
end;
$$;


ALTER FUNCTION "public"."attach_order_to_attendee"("p_order_id" "uuid", "p_attendee_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_ticket"("p_ticket_code" "text", "p_event_id" "uuid", "p_channel" "text", "p_request_id" "text" DEFAULT NULL::"text", "p_usher_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("ticket_id" "uuid", "event_id" "uuid", "ticket_type_name" "text", "result" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  t record;
  resolved_usher uuid;
  existing_check record;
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
    select ci.* into existing_check
    from public.check_ins ci
    where ci.request_id = p_request_id;
    if found then
      select tt.name into ticket_type_name
      from public.tickets tk
      left join public.ticket_types tt on tt.id = tk.ticket_type_id
      where tk.id = existing_check.ticket_id;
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
       from public.profiles p
       where p.id = resolved_usher
         and p.role = 'usher'
         and p.status = 'active'
     )
     or not exists (
       select 1
       from public.usher_assignments ua
       where ua.usher_id = resolved_usher
         and ua.event_id = p_event_id
         and ua.status = 'active'
     ) then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'unauthorized', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'unauthorized'::text;
    return;
  end if;

  select tk.*, tt.name as ticket_type_name
  into t
  from public.tickets tk
  join public.ticket_types tt on tt.id = tk.ticket_type_id
  where tk.ticket_code = p_ticket_code
    and tk.event_id = p_event_id
  for update of tk;

  if not found then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'not_found'::text;
    return;
  end if;

  if t.status = 'used' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (t.id, t.event_id, resolved_usher, p_channel, 'already_used', p_request_id);
    return query select t.id, t.event_id, t.ticket_type_name, 'already_used'::text;
    return;
  end if;

  if t.status <> 'active' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (t.id, t.event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select t.id, t.event_id, t.ticket_type_name, 'not_found'::text;
    return;
  end if;

  update public.tickets
  set status = 'used', used_at = now(), updated_at = now()
  where id = t.id;

  insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
  values (t.id, t.event_id, resolved_usher, p_channel, 'valid', p_request_id);

  return query select t.id, t.event_id, t.ticket_type_name, 'valid'::text;
end;
$$;


ALTER FUNCTION "public"."check_ticket"("p_ticket_code" "text", "p_event_id" "uuid", "p_channel" "text", "p_request_id" "text", "p_usher_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_ticket_qr"("p_ticket_code" "text", "p_event_id" "uuid", "p_request_id" "text") RETURNS TABLE("ticket_id" "uuid", "event_id" "uuid", "ticket_type_name" "text", "result" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."check_ticket_qr"("p_ticket_code" "text", "p_event_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_ticket_with_code"("p_ticket_code" "text", "p_event_id" "uuid", "p_security_code" "text") RETURNS TABLE("ticket_id" "uuid", "event_id" "uuid", "ticket_type_name" "text", "result" "text", "security_code_matches" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."check_ticket_with_code"("p_ticket_code" "text", "p_event_id" "uuid", "p_security_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."complete_event_payout"("p_payout_id" "uuid", "p_organizer_transfer_reference" "text", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  payout_record public.event_payouts%rowtype;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'chief_admin' and status = 'active'
  ) then
    raise exception 'active Chief Admin required';
  end if;
  if p_payout_id is null
     or p_organizer_transfer_reference is null
     or length(trim(p_organizer_transfer_reference)) < 4
     or length(trim(p_organizer_transfer_reference)) > 120
     or p_request_id is null or length(p_request_id) < 8 then
    raise exception 'invalid payout completion input';
  end if;

  select * into payout_record
  from public.event_payouts
  where id = p_payout_id
  for update;
  if not found or payout_record.status <> 'approved' then
    raise exception 'payout_not_approved';
  end if;

  if payout_record.pesapal_fee_ugx > 0 then
    insert into public.ledger_entries (
      event_id, owner_type, owner_id, entry_type, amount_ugx,
      reference_type, reference_id
    ) values (
      payout_record.event_id, 'organizer', payout_record.organizer_id,
      'provider_fee', -payout_record.pesapal_fee_ugx,
      'event_payout', payout_record.id
    );
  end if;
  insert into public.ledger_entries (
    event_id, owner_type, owner_id, entry_type, amount_ugx,
    reference_type, reference_id
  ) values (
    payout_record.event_id, 'organizer', payout_record.organizer_id,
    'organizer_payout', -payout_record.payout_amount_ugx,
    'event_payout', payout_record.id
  );

  update public.payment_transactions payment
  set settlement_status = 'organizer_paid',
      settlement_reference = payout_record.pesapal_settlement_reference,
      settled_at = now()
  from public.orders order_record
  where order_record.id = payment.order_id
    and order_record.event_id = payout_record.event_id
    and payment.status = 'succeeded';

  update public.event_payouts
  set status = 'paid',
      organizer_transfer_reference = trim(p_organizer_transfer_reference)
  where id = payout_record.id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata, request_id
  ) values (
    auth.uid(), 'organizer_payout_completed', 'event_payout', payout_record.id,
    jsonb_build_object(
      'event_id', payout_record.event_id,
      'organizer_id', payout_record.organizer_id,
      'payout_amount_ugx', payout_record.payout_amount_ugx,
      'pesapal_settlement_reference', payout_record.pesapal_settlement_reference,
      'organizer_transfer_reference', trim(p_organizer_transfer_reference),
      'requested_by', payout_record.requested_by,
      'approved_by', payout_record.confirmed_by
    ),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."complete_event_payout"("p_payout_id" "uuid", "p_organizer_transfer_reference" "text", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."complete_password_change"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;


ALTER FUNCTION "public"."complete_password_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."complete_ticket_replacement"("p_old_ticket_id" "uuid", "p_payment_transaction_id" "uuid", "p_request_id" "text" DEFAULT NULL::"text") RETURNS TABLE("new_ticket_id" "uuid", "new_ticket_code" "text", "fee_ugx" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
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

  return query select created_ticket_id, created_ticket_code, replacement_record.fee_ugx;
end;
$$;


ALTER FUNCTION "public"."complete_ticket_replacement"("p_old_ticket_id" "uuid", "p_payment_transaction_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."confirm_event_payout"("p_payout_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  payout_record public.event_payouts%rowtype;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'chief_admin' and status = 'active'
  ) then
    raise exception 'active Chief Admin required';
  end if;
  if p_payout_id is null or p_request_id is null or length(p_request_id) < 8 then
    raise exception 'invalid payout confirmation input';
  end if;

  select * into payout_record
  from public.event_payouts
  where id = p_payout_id
  for update;
  if not found or payout_record.status <> 'awaiting_second_confirmation' then
    raise exception 'payout_not_awaiting_confirmation';
  end if;
  if payout_record.requested_by = auth.uid() then
    raise exception 'payout_requester_cannot_confirm';
  end if;

  update public.event_payouts
  set status = 'approved', confirmed_by = auth.uid(), confirmed_at = now()
  where id = payout_record.id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata, request_id
  ) values (
    auth.uid(), 'organizer_payout_approved', 'event_payout', payout_record.id,
    jsonb_build_object(
      'event_id', payout_record.event_id,
      'organizer_id', payout_record.organizer_id,
      'payout_amount_ugx', payout_record.payout_amount_ugx,
      'pesapal_settlement_reference', payout_record.pesapal_settlement_reference,
      'requested_by', payout_record.requested_by
    ),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."confirm_event_payout"("p_payout_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."consume_api_rate_limit"("p_key_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  now_at timestamptz := clock_timestamp();
  current_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service role required';
  end if;
  if p_key_hash !~ '^[a-f0-9]{64}$'
     or p_max_requests < 1
     or p_window_seconds < 1 then
    raise exception 'invalid rate limit parameters';
  end if;

  delete from public.api_rate_limit_windows
  where updated_at < now_at - interval '1 day';

  insert into public.api_rate_limit_windows (key_hash, window_started_at, request_count, updated_at)
  values (p_key_hash, now_at, 1, now_at)
  on conflict (key_hash) do update
  set window_started_at = case
        when api_rate_limit_windows.window_started_at
          <= now_at - make_interval(secs => p_window_seconds)
        then now_at
        else api_rate_limit_windows.window_started_at
      end,
      request_count = case
        when api_rate_limit_windows.window_started_at
          <= now_at - make_interval(secs => p_window_seconds)
        then 1
        else api_rate_limit_windows.request_count + 1
      end,
      updated_at = now_at
  returning request_count into current_count;

  return current_count <= p_max_requests;
end;
$_$;


ALTER FUNCTION "public"."consume_api_rate_limit"("p_key_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  created_event_id uuid;
begin
  if p_gateway_fee_bearer not in ('organizer', 'buyer') then
    raise exception 'gateway fee bearer must be organizer or buyer';
  end if;

  created_event_id := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types
  );

  update public.events
  set gateway_fee_bearer = p_gateway_fee_bearer
  where id = created_event_id
    and organizer_id = auth.uid();

  if not found then
    raise exception 'created event draft could not be updated';
  end if;

  return created_event_id;
end;
$$;


ALTER FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  created_event_id uuid;
begin
  if coalesce(p_keyword, '') !~ '^[A-Z0-9_-]{1,32}$' then
    raise exception 'event keyword must contain 1Ã¢â‚¬â€œ32 letters, numbers, hyphens, or underscores';
  end if;

  created_event_id := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types,
    p_gateway_fee_bearer
  );

  update public.events
  set keyword = upper(trim(p_keyword))
  where id = created_event_id
    and organizer_id = auth.uid();

  if not found then
    raise exception 'created event draft keyword could not be saved';
  end if;

  return created_event_id;
end;
$_$;


ALTER FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_idempotency_key" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare
  request_hash text;
  existing_hash text;
  existing_resource uuid;
  created_resource uuid;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;
  if p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$' then
    raise exception 'valid idempotency key required';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'name', p_name,
    'description', p_description,
    'venue', p_venue,
    'starts_at', p_starts_at,
    'ticket_types', p_ticket_types,
    'gateway_fee_bearer', p_gateway_fee_bearer
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':create-event:' || p_idempotency_key,
    0
  ));

  select idempotency_record.request_hash, idempotency_record.resource_id
  into existing_hash, existing_resource
  from public.api_idempotency_records as idempotency_record
  where idempotency_record.owner_id = auth.uid()
    and idempotency_record.route = 'organizer.events.create'
    and idempotency_record.idempotency_key = p_idempotency_key;

  if found then
    if existing_hash <> request_hash then
      raise exception 'idempotency key was already used with a different request';
    end if;
    return existing_resource;
  end if;

  created_resource := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types,
    p_gateway_fee_bearer
  );

  insert into public.api_idempotency_records (
    owner_id, route, idempotency_key, request_hash, resource_id
  ) values (
    auth.uid(), 'organizer.events.create', p_idempotency_key, request_hash, created_resource
  );

  return created_resource;
end;
$_$;


ALTER FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_idempotency_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare
  request_hash text;
  existing_hash text;
  existing_resource uuid;
  created_resource uuid;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;
  if p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$' then
    raise exception 'valid idempotency key required';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'name', p_name,
    'description', p_description,
    'venue', p_venue,
    'starts_at', p_starts_at,
    'ticket_types', p_ticket_types,
    'gateway_fee_bearer', p_gateway_fee_bearer,
    'keyword', p_keyword,
    'banner_image_url', p_banner_image_url,
    'additional_image_urls', p_additional_image_urls,
    'location_map_url', p_location_map_url
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':create-event:' || p_idempotency_key,
    0
  ));

  select idempotency_record.request_hash, idempotency_record.resource_id
  into existing_hash, existing_resource
  from public.api_idempotency_records as idempotency_record
  where idempotency_record.owner_id = auth.uid()
    and idempotency_record.route = 'organizer.events.create'
    and idempotency_record.idempotency_key = p_idempotency_key;

  if found then
    if existing_hash <> request_hash then
      raise exception 'idempotency key was already used with a different request';
    end if;
    return existing_resource;
  end if;

  created_resource := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types,
    p_gateway_fee_bearer,
    p_keyword
  );

  update public.events
  set banner_image_url = p_banner_image_url,
      additional_image_urls = coalesce(p_additional_image_urls, '{}'::text[]),
      location_map_url = p_location_map_url
  where id = created_resource
    and organizer_id = auth.uid();

  if not found then
    raise exception 'event media and location could not be saved';
  end if;

  insert into public.api_idempotency_records (
    owner_id, route, idempotency_key, request_hash, resource_id
  ) values (
    auth.uid(), 'organizer.events.create', p_idempotency_key, request_hash, created_resource
  );

  return created_resource;
end;
$_$;


ALTER FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_category" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare
  request_hash text;
  existing_hash text;
  existing_resource uuid;
  created_resource uuid;
begin
  if auth.uid() is null or not public.is_active_account('organizer') then
    raise exception 'active Organizer account required';
  end if;
  if p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$' then
    raise exception 'valid idempotency key required';
  end if;
  if p_category is null
     or p_category not in ('concert', 'festival', 'match', 'travels') then
    raise exception 'valid event category required';
  end if;

  request_hash := encode(digest(jsonb_build_object(
    'name', p_name,
    'description', p_description,
    'venue', p_venue,
    'starts_at', p_starts_at,
    'ticket_types', p_ticket_types,
    'gateway_fee_bearer', p_gateway_fee_bearer,
    'keyword', p_keyword,
    'category', p_category,
    'banner_image_url', p_banner_image_url,
    'additional_image_urls', p_additional_image_urls,
    'location_map_url', p_location_map_url
  )::text, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':create-event:' || p_idempotency_key,
    0
  ));

  select idempotency_record.request_hash, idempotency_record.resource_id
  into existing_hash, existing_resource
  from public.api_idempotency_records as idempotency_record
  where idempotency_record.owner_id = auth.uid()
    and idempotency_record.route = 'organizer.events.create'
    and idempotency_record.idempotency_key = p_idempotency_key;

  if found then
    if existing_hash <> request_hash then
      raise exception 'idempotency key was already used with a different request';
    end if;
    return existing_resource;
  end if;

  created_resource := public.create_event_draft(
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types,
    p_gateway_fee_bearer,
    p_keyword
  );

  update public.events
  set category = p_category,
      banner_image_url = p_banner_image_url,
      additional_image_urls = coalesce(p_additional_image_urls, '{}'::text[]),
      location_map_url = p_location_map_url
  where id = created_resource
    and organizer_id = auth.uid();

  if not found then
    raise exception 'event category, media, and location could not be saved';
  end if;

  insert into public.api_idempotency_records (
    owner_id, route, idempotency_key, request_hash, resource_id
  ) values (
    auth.uid(), 'organizer.events.create', p_idempotency_key, request_hash, created_resource
  );

  return created_resource;
end;
$_$;


ALTER FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_category" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_reserved_order"("p_event_id" "uuid", "p_buyer_phone_e164" "text", "p_buyer_name" "text", "p_security_code" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_channel" "text" DEFAULT 'web'::"text") RETURNS TABLE("order_id" "uuid", "order_reference" "text", "expires_at" timestamp with time zone, "subtotal_ugx" bigint, "platform_fee_ugx" bigint, "provider_fee_ugx" bigint, "organizer_share_ugx" bigint, "total_paid_ugx" bigint, "disclosed_seller_name" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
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
  if event_record.gateway_fee_bearer = 'buyer' then
    raise exception 'pesapal_buyer_processing_fee_unconfigured';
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
  organizer_share := subtotal - platform_fee;
  total_paid := subtotal;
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
$_$;


ALTER FUNCTION "public"."create_reserved_order"("p_event_id" "uuid", "p_buyer_phone_e164" "text", "p_buyer_name" "text", "p_security_code" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_channel" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_user_role"() RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select role::text
  from public.profiles
  where id = auth.uid();
$$;


ALTER FUNCTION "public"."current_user_role"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."enqueue_efris_commission_invoice"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."enqueue_efris_commission_invoice"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."expand_organizer_usher_scope"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if new.event_id is null and new.status = 'active' then
    insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
    select new.organizer_id, new.usher_id, e.id, 'active'
    from public.events e
    where e.organizer_id = new.organizer_id
    on conflict (usher_id, event_id) do update
      set status = 'active', revoked_at = null;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."expand_organizer_usher_scope"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."expand_usher_scope_for_new_event"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
  select ua.organizer_id, ua.usher_id, new.id, 'active'
  from public.usher_assignments ua
  where ua.organizer_id = new.organizer_id
    and ua.event_id is null
    and ua.status = 'active'
  on conflict (usher_id, event_id) do update
    set status = 'active', revoked_at = null;
  return new;
end;
$$;


ALTER FUNCTION "public"."expand_usher_scope_for_new_event"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."expire_pending_orders"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."expire_pending_orders"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."expire_ticket_reservations"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."expire_ticket_reservations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fulfill_paid_order"("p_order_id" "uuid", "p_provider_transaction_id" "text", "p_provider_reference" "text") RETURNS TABLE("already_fulfilled" boolean, "ticket_count" integer, "order_reference" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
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

  select count(*)::integer into total_issued
  from public.tickets ticket
  where ticket.order_id = p_order_id;

  if payment_record.status = 'succeeded' and total_issued > 0 then
    if order_record.status = 'pending' or order_record.status = 'expired' then
      update public.orders
      set status = 'paid',
          paid_at = coalesce(paid_at, now()),
          updated_at = now()
      where id = p_order_id;
    end if;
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


ALTER FUNCTION "public"."fulfill_paid_order"("p_order_id" "uuid", "p_provider_transaction_id" "text", "p_provider_reference" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_event_payout_candidates"() RETURNS TABLE("event_id" "uuid", "event_name" "text", "organizer_id" "uuid", "organizer_legal_name" "text", "event_ended_at" timestamp with time zone, "fee_bearer" "text", "gross_amount_ugx" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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
      select 1 from public.payment_transactions payment
      join public.orders order_record on order_record.id = payment.order_id
      where order_record.event_id = event.id
        and payment.status in ('initiated', 'pending', 'disputed', 'reversed')
    )
  group by event.id, payout.legal_name
  having coalesce(sum(entry.amount_ugx), 0) > 0
  order by coalesce(event.ends_at, event.starts_at + interval '12 hours');
end;
$$;


ALTER FUNCTION "public"."get_event_payout_candidates"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_event_revenue"("p_event_id" "uuid") RETURNS TABLE("gross_face_value_ugx" "text", "platform_commission_ugx" "text", "provider_fee_ugx" "text", "organizer_net_allocated_ugx" "text", "organizer_net_settled_ugx" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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
    coalesce((
      select sum(payout.pesapal_fee_ugx)
      from public.event_payouts payout
      where payout.event_id = p_event_id
    ), 0)::text,
    coalesce(sum(entry.amount_ugx) filter (
      where entry.owner_type = 'organizer'
        and entry.entry_type in ('sale_split_credit', 'refund_debit', 'dispute_debit')
    ), 0)::text,
    coalesce(sum(-entry.amount_ugx) filter (
      where entry.owner_type = 'organizer'
        and entry.entry_type = 'organizer_payout'
    ), 0)::text
  from public.ledger_entries entry
  where entry.event_id = p_event_id;
end;
$$;


ALTER FUNCTION "public"."get_event_revenue"("p_event_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_ledger_totals"("p_event_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("entry_type" "text", "total_ugx" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  actor_role text;
begin
  select role::text into actor_role
  from public.profiles
  where id = auth.uid() and status = 'active';

  if actor_role is null then
    raise exception 'active account required';
  end if;
  if actor_role = 'organizer' then
    if p_event_id is null then
      return query
      select le.entry_type, sum(le.amount_ugx)::text
      from public.ledger_entries le
      where le.owner_type = 'organizer'
        and le.owner_id = auth.uid()
      group by le.entry_type;
      return;
    end if;
    if not public.owns_event(p_event_id) then
      raise exception 'event not found';
    end if;
  elsif actor_role not in ('admin', 'chief_admin') then
    raise exception 'platform staff or Organizer required';
  end if;

  return query
  select le.entry_type, sum(le.amount_ugx)::text
  from public.ledger_entries le
  where p_event_id is null or le.event_id = p_event_id
  group by le.entry_type;
end;
$$;


ALTER FUNCTION "public"."get_ledger_totals"("p_event_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_ticket_orders"() RETURNS TABLE("order_id" "uuid", "order_reference" "text", "status" "text", "created_at" timestamp with time zone, "paid_at" timestamp with time zone, "event_name" "text", "event_id" "uuid", "event_starts_at" timestamp with time zone, "venue" "text", "ticket_count" integer, "event_status" "text", "event_ends_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select
    order_record.id,
    order_record.order_reference,
    order_record.status,
    order_record.created_at,
    order_record.paid_at,
    event_record.name,
    event_record.id,
    event_record.starts_at,
    event_record.venue,
    count(ticket.id) filter (where ticket.status in ('active', 'used'))::integer,
    event_record.status,
    event_record.ends_at
  from public.orders order_record
  join public.events event_record on event_record.id = order_record.event_id
  join public.profiles attendee on attendee.id = auth.uid()
  left join public.tickets ticket on ticket.order_id = order_record.id
  where order_record.attendee_id = auth.uid()
    and attendee.status = 'active'
  group by order_record.id, event_record.id
  order by order_record.created_at desc;
$$;


ALTER FUNCTION "public"."get_my_ticket_orders"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_organizer_dashboard"() RETURNS TABLE("event_count" bigint, "active_event_count" bigint, "issued_ticket_count" bigint, "used_ticket_count" bigint, "recent_events" "jsonb")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  with organizer_events as (
    select event.id, event.name, event.starts_at, event.ends_at, event.venue, event.status
    from public.events event
    where event.organizer_id = auth.uid()
  ),
  ticket_counts as (
    select
      ticket.event_id,
      count(*) filter (
        where ticket.status not in ('cancelled', 'refunded', 'replaced')
      ) as issued_count,
      count(*) filter (where ticket.status = 'used') as used_count
    from public.tickets ticket
    inner join organizer_events event on event.id = ticket.event_id
    group by ticket.event_id
  ),
  event_summaries as (
    select
      event.id,
      event.name,
      event.starts_at,
      event.ends_at,
      event.venue,
      event.status,
      coalesce(ticket_counts.issued_count, 0) as issued_count,
      coalesce(ticket_counts.used_count, 0) as used_count
    from organizer_events event
    left join ticket_counts on ticket_counts.event_id = event.id
  )
  select
    count(*)::bigint,
    count(*) filter (where status = 'active')::bigint,
    coalesce(sum(issued_count), 0)::bigint,
    coalesce(sum(used_count), 0)::bigint,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', recent.id,
            'name', recent.name,
            'starts_at', recent.starts_at,
            'ends_at', recent.ends_at,
            'venue', recent.venue,
            'status', recent.status,
            'issued_count', recent.issued_count,
            'used_count', recent.used_count
          )
          order by recent.starts_at
        )
        from (
          select *
          from event_summaries
          order by starts_at
          limit 5
        ) recent
      ),
      '[]'::jsonb
    )
  from event_summaries;
$$;


ALTER FUNCTION "public"."get_organizer_dashboard"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_organizer_ticket_type_counts"() RETURNS TABLE("event_id" "uuid", "event_name" "text", "ticket_type_id" "uuid", "ticket_type_name" "text", "capacity" integer, "issued_count" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select
    organizer_event.id,
    organizer_event.name,
    ticket_type.id,
    ticket_type.name,
    ticket_type.capacity,
    count(ticket.id) filter (
      where ticket.status not in ('cancelled', 'refunded', 'replaced')
    )
  from public.events organizer_event
  inner join public.ticket_types ticket_type
    on ticket_type.event_id = organizer_event.id
  left join public.tickets ticket
    on ticket.ticket_type_id = ticket_type.id
    and ticket.event_id = organizer_event.id
  where organizer_event.organizer_id = auth.uid()
  group by
    organizer_event.id,
    organizer_event.name,
    ticket_type.id,
    ticket_type.name,
    ticket_type.capacity
  order by organizer_event.name, ticket_type.name, ticket_type.id;
$$;


ALTER FUNCTION "public"."get_organizer_ticket_type_counts"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_payment_records"("p_event_id" "uuid" DEFAULT NULL::"uuid", "p_limit" integer DEFAULT 25, "p_offset" integer DEFAULT 0) RETURNS TABLE("transaction_id" "uuid", "order_reference" "text", "event_id" "uuid", "event_name" "text", "amount_ugx" bigint, "status" "text", "settlement_status" "text", "created_at" timestamp with time zone, "confirmed_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  actor_role text;
begin
  select role::text into actor_role
  from public.profiles
  where id = auth.uid() and status = 'active';

  if actor_role is null or p_limit < 1 or p_limit > 100 or p_offset < 0 then
    raise exception 'valid active account and pagination required';
  end if;
  if p_event_id is null and actor_role not in ('admin', 'chief_admin') then
    raise exception 'platform staff required';
  end if;
  if p_event_id is not null
     and actor_role not in ('admin', 'chief_admin')
     and not public.owns_event(p_event_id) then
    raise exception 'event not found';
  end if;

  return query
  select pt.id, o.order_reference, e.id, e.name, pt.amount_ugx,
         pt.status, pt.settlement_status, pt.created_at, pt.confirmed_at
  from public.payment_transactions pt
  join public.orders o on o.id = pt.order_id
  join public.events e on e.id = o.event_id
  where p_event_id is null or e.id = p_event_id
  order by pt.created_at desc
  limit p_limit offset p_offset;
end;
$$;


ALTER FUNCTION "public"."get_payment_records"("p_event_id" "uuid", "p_limit" integer, "p_offset" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_public_order_status"("p_reference" "text") RETURNS TABLE("order_reference" "text", "status" "text", "total_paid_ugx" bigint, "created_at" timestamp with time zone, "paid_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
  select o.order_reference, o.status, o.total_paid_ugx, o.created_at, o.paid_at
  from public.orders o
  where p_reference ~ '^[A-Za-z0-9_-]{32,128}$'
    and o.order_reference = p_reference
  limit 1;
$_$;


ALTER FUNCTION "public"."get_public_order_status"("p_reference" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_auth_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare
  requested_role text;
  assigned_role public.user_role;
  generated_organizer_code text;
  linked_organizer_id uuid;
  requested_organizer_code text;
begin
  requested_role := nullif(trim(new.raw_user_meta_data->>'role'), '');
  if requested_role is null then
    assigned_role := 'attendee';
  elsif requested_role in ('attendee', 'organizer', 'usher') then
    assigned_role := requested_role::public.user_role;
  else
    raise exception 'unsupported account role';
  end if;

  if assigned_role = 'usher' then
    requested_organizer_code := upper(trim(coalesce(new.raw_user_meta_data->>'organizer_code', '')));
    select id into linked_organizer_id
    from public.profiles
    where organizer_code = requested_organizer_code
      and role = 'organizer'
      and status = 'active';

    if linked_organizer_id is null then
      raise exception 'valid active Organizer ID required';
    end if;
  elsif nullif(trim(new.raw_user_meta_data->>'organizer_code'), '') is not null then
    raise exception 'Organizer ID is only valid for Usher accounts';
  end if;

  if assigned_role = 'organizer' then
    generated_organizer_code := 'ORG-' || upper(encode(gen_random_bytes(8), 'hex'));
  end if;

  insert into public.profiles (id, full_name, phone_e164, role, organizer_code)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'PasiPay User'),
    nullif(trim(new.raw_user_meta_data->>'phone_e164'), ''),
    assigned_role,
    generated_organizer_code
  )
  on conflict (id) do nothing;

  if assigned_role = 'usher' then
    insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
    values (linked_organizer_id, new.id, null, 'pending')
    on conflict (organizer_id, usher_id)
      where event_id is null and status in ('pending', 'active')
    do update set status = 'pending', revoked_at = null, created_at = now();
  end if;

  return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_auth_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_active_account"("required_role" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role::text = required_role
      and status = 'active'
  );
$$;


ALTER FUNCTION "public"."is_active_account"("required_role" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_platform_staff"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('admin', 'chief_admin')
      and status = 'active'
  );
$$;


ALTER FUNCTION "public"."is_platform_staff"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."owns_event"("event_uuid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.events e
    join public.profiles p on p.id = auth.uid()
    where e.id = event_uuid
      and e.organizer_id = auth.uid()
      and p.role = 'organizer'
      and p.status = 'active'
  );
$$;


ALTER FUNCTION "public"."owns_event"("event_uuid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."prevent_append_only_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'append-only records cannot be changed by public clients';
  end if;
  return coalesce(new, old);
end;
$$;


ALTER FUNCTION "public"."prevent_append_only_mutation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."prevent_sold_ticket_type_delete"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.ticket_type_id = old.id
      and o.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
  ) then
    raise exception 'sold ticket type history cannot be deleted';
  end if;
  return old;
end;
$$;


ALTER FUNCTION "public"."prevent_sold_ticket_type_delete"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."enforce_event_start_date_future"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if tg_op = 'UPDATE' and new.starts_at is not distinct from old.starts_at then
    return new;
  end if;
  if (new.starts_at at time zone 'Africa/Kampala')::date
     <= (now() at time zone 'Africa/Kampala')::date then
    raise exception 'event start date must be tomorrow or later';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."enforce_event_start_date_future"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_event_activation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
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
       or payout.payout_destination_ciphertext is null
       or payout.payout_destination_iv is null
       or payout.payout_destination_auth_tag is null then
      raise exception 'live event activation requires verified KYC and an encrypted payout destination';
    end if;
    new.activated_at = coalesce(new.activated_at, now());
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."protect_event_activation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_payout_account_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     )
     and (
       old.kyc_status is distinct from new.kyc_status
       or old.verified_at is distinct from new.verified_at
     ) then
    raise exception 'payout verification fields require Chief Admin or service-role access';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."protect_payout_account_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_payout_account_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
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
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."protect_payout_account_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_profile_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     )
     and (
       old.role is distinct from new.role
       or old.status is distinct from new.status
       or old.must_change_password is distinct from new.must_change_password
       or old.organizer_code is distinct from new.organizer_code
     ) then
    raise exception 'privileged profile fields require Chief Admin or service-role access';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."protect_profile_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_sold_ticket_type_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.ticket_type_id = old.id
      and o.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
  ) and (
    old.name is distinct from new.name
    or old.description is distinct from new.description
    or old.price_ugx is distinct from new.price_ugx
    or old.capacity is distinct from new.capacity
    or old.event_id is distinct from new.event_id
  ) then
    raise exception 'sold ticket type history cannot be changed';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."protect_sold_ticket_type_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_security_code_failure"("p_order_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."record_security_code_failure"("p_order_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_event_payout"("p_event_id" "uuid", "p_pesapal_fee_ugx" bigint, "p_pesapal_settlement_reference" "text", "p_request_id" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."request_event_payout"("p_event_id" "uuid", "p_pesapal_fee_ugx" bigint, "p_pesapal_settlement_reference" "text", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_ticket_replacement"("p_ticket_code" "text", "p_phone_e164" "text", "p_security_code" "text") RETURNS TABLE("replacement_id" "uuid", "old_ticket_id" "uuid", "fee_ugx" bigint, "expires_at" timestamp with time zone, "result" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."request_ticket_replacement"("p_ticket_code" "text", "p_phone_e164" "text", "p_security_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."resolve_system_notification"("p_notification_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  resolved_event_id uuid;
begin
  if not public.is_platform_staff() then
    raise exception 'active platform staff required';
  end if;

  update public.system_notifications
  set status = 'resolved', resolved_at = coalesce(resolved_at, now())
  where id = p_notification_id
  returning event_id into resolved_event_id;
  if not found then
    raise exception 'notification not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'notification_resolved',
    'system_notification',
    p_notification_id,
    jsonb_build_object('event_id', resolved_event_id),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."resolve_system_notification"("p_notification_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_organizer_usher"("p_assignment_id" "uuid", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  organizer_uuid uuid;
  usher_uuid uuid;
  event_uuid uuid;
begin
  select organizer_id, usher_id, event_id
  into organizer_uuid, usher_uuid, event_uuid
  from public.usher_assignments
  where id = p_assignment_id and organizer_id = auth.uid() and status = 'active';
  if not found or not public.is_active_account('organizer') then
    raise exception 'active usher assignment not found';
  end if;

  if event_uuid is null then
    select id into event_uuid
    from public.events
    where organizer_id = organizer_uuid
    order by created_at
    limit 1;
  end if;

  update public.usher_assignments
  set status = 'revoked', revoked_at = now()
  where organizer_id = organizer_uuid and usher_id = usher_uuid and status = 'active';

  if event_uuid is not null then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
    values (
      auth.uid(),
      'usher_revoked',
      'event',
      event_uuid,
      jsonb_build_object('usher_id', usher_uuid),
      p_request_id
    );
  end if;
end;
$$;


ALTER FUNCTION "public"."revoke_organizer_usher"("p_assignment_id" "uuid", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."schedule_kyc_document_retention"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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


ALTER FUNCTION "public"."schedule_kyc_document_retention"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_organizer_usher_access"("p_assignment_id" "uuid", "p_status" "text", "p_event_ids" "uuid"[], "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  assignment_record public.usher_assignments%rowtype;
  selected_event_id uuid;
begin
  if p_status not in ('active', 'revoked')
     or not public.is_active_account('organizer')
     or p_request_id is null
     or length(p_request_id) < 8 then
    raise exception 'active Organizer and valid access status required';
  end if;

  select * into assignment_record
  from public.usher_assignments
  where id = p_assignment_id
    and organizer_id = auth.uid()
    and event_id is null
  for update;

  if not found then
    raise exception 'Organizer Usher request not found';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = assignment_record.usher_id
      and role = 'usher'
      and status = 'active'
  ) then
    raise exception 'Usher account is not active';
  end if;

  if p_status = 'active' then
    if coalesce(cardinality(p_event_ids), 0) = 0 then
      raise exception 'select at least one active event';
    end if;

    foreach selected_event_id in array p_event_ids loop
      if not exists (
        select 1
        from public.events event
        where event.id = selected_event_id
          and event.organizer_id = auth.uid()
          and event.status = 'active'
          and coalesce(event.ends_at, event.starts_at + interval '12 hours') > now()
      ) then
        raise exception 'Ushers can only be assigned to active events';
      end if;
    end loop;

    update public.usher_assignments
    set status = 'revoked', revoked_at = now()
    where organizer_id = assignment_record.organizer_id
      and usher_id = assignment_record.usher_id
      and event_id is not null
      and status = 'active'
      and not (event_id = any(p_event_ids));

    update public.usher_assignments
    set status = 'active', revoked_at = null
    where id = p_assignment_id;

    foreach selected_event_id in array p_event_ids loop
      insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
      values (auth.uid(), assignment_record.usher_id, selected_event_id, 'active')
      on conflict (usher_id, event_id) do update
        set organizer_id = excluded.organizer_id,
            status = 'active',
            revoked_at = null;
    end loop;
  else
    update public.usher_assignments
    set status = 'revoked', revoked_at = now()
    where id = p_assignment_id;

    update public.usher_assignments
    set status = 'revoked', revoked_at = now()
    where organizer_id = assignment_record.organizer_id
      and usher_id = assignment_record.usher_id
      and event_id is not null
      and status = 'active';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    case when p_status = 'active' then 'usher_access_activated' else 'usher_access_deactivated' end,
    'usher_assignment',
    p_assignment_id,
    jsonb_build_object(
      'usher_id', assignment_record.usher_id,
      'status', p_status,
      'event_ids', case when p_status = 'active' then to_jsonb(p_event_ids) else '[]'::jsonb end
    ),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."set_organizer_usher_access"("p_assignment_id" "uuid", "p_status" "text", "p_event_ids" "uuid"[], "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_admin_account"("p_admin_id" "uuid", "p_role" "text", "p_status" "text", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not public.is_active_account('chief_admin')
     or p_role not in ('admin', 'organizer')
     or p_status not in ('active', 'suspended', 'locked')
     or p_admin_id = auth.uid() then
    raise exception 'valid Chief Admin action required';
  end if;

  update public.profiles
  set role = p_role::public.user_role,
      status = p_status::public.profile_status
  where id = p_admin_id
    and role = 'admin';
  if not found then
    raise exception 'Admin account not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'admin_account_updated',
    'profile',
    p_admin_id,
    jsonb_build_object('role', p_role, 'status', p_status),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."update_admin_account"("p_admin_id" "uuid", "p_role" "text", "p_status" "text", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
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
$_$;


ALTER FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if p_gateway_fee_bearer not in ('organizer', 'buyer') then
    raise exception 'gateway fee bearer must be organizer or buyer';
  end if;

  perform public.update_event_draft(
    p_event_id,
    p_name,
    p_description,
    p_venue,
    p_starts_at,
    p_ticket_types
  );

  update public.events
  set gateway_fee_bearer = p_gateway_fee_bearer
  where id = p_event_id
    and organizer_id = auth.uid()
    and status = 'draft';

  if not found then
    raise exception 'owned draft event was not found';
  end if;
end;
$$;


ALTER FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_organizer_kyc_status"("p_organizer_id" "uuid", "p_status" "text", "p_request_id" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not public.is_active_account('chief_admin')
     or p_status not in ('rejected', 'suspended') then
    raise exception 'KYC review unavailable for this action';
  end if;

  update public.organizer_payout_accounts
  set kyc_status = p_status
  where organizer_id = p_organizer_id;
  if not found then
    raise exception 'Organizer payout account not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'organizer_kyc_updated',
    'profile',
    p_organizer_id,
    jsonb_build_object('kyc_status', p_status),
    p_request_id
  );
end;
$$;


ALTER FUNCTION "public"."update_organizer_kyc_status"("p_organizer_id" "uuid", "p_status" "text", "p_request_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."validate_usher_assignment"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare
  usher_role public.user_role;
  event_organizer uuid;
  event_status text;
  event_starts_at timestamptz;
  event_ends_at timestamptz;
begin
  select role into usher_role from public.profiles where id = new.usher_id;
  if new.event_id is not null then
    select organizer_id, status, starts_at, ends_at
    into event_organizer, event_status, event_starts_at, event_ends_at
    from public.events where id = new.event_id;
    if event_organizer is distinct from new.organizer_id then
      raise exception 'usher assignment organizer must own the event';
    end if;
    if new.status = 'active'
       and (
         event_status <> 'active'
         or coalesce(event_ends_at, event_starts_at + interval '12 hours') <= now()
       ) then
      raise exception 'ushers can only be assigned to active events';
    end if;
  end if;
  if usher_role <> 'usher' then
    raise exception 'assigned user must have the usher role';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."validate_usher_assignment"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."api_idempotency_records" (
    "owner_id" "uuid" NOT NULL,
    "route" "text" NOT NULL,
    "idempotency_key" "text" NOT NULL,
    "request_hash" "text" NOT NULL,
    "resource_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."api_idempotency_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."api_rate_limit_windows" (
    "key_hash" "text" NOT NULL,
    "window_started_at" timestamp with time zone NOT NULL,
    "request_count" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "api_rate_limit_windows_request_count_check" CHECK (("request_count" > 0))
);


ALTER TABLE "public"."api_rate_limit_windows" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "actor_id" "uuid",
    "action" "text" NOT NULL,
    "entity_type" "text" NOT NULL,
    "entity_id" "uuid" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "request_id" "text"
);


ALTER TABLE "public"."audit_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."check_ins" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_id" "uuid",
    "event_id" "uuid" NOT NULL,
    "usher_id" "uuid",
    "channel" "text" NOT NULL,
    "result" "text" NOT NULL,
    "request_id" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "check_ins_channel_check" CHECK (("channel" = ANY (ARRAY['web'::"text", 'qr'::"text"]))),
    CONSTRAINT "check_ins_result_check" CHECK (("result" = ANY (ARRAY['valid'::"text", 'already_used'::"text", 'not_found'::"text", 'unauthorized'::"text", 'system_error'::"text"])))
);


ALTER TABLE "public"."check_ins" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."efris_commission_invoices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "event_id" "uuid" NOT NULL,
    "order_reference" "text" NOT NULL,
    "seller_legal_name" "text" NOT NULL,
    "commission_amount_ugx" bigint NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "efris_reference" "text",
    "failure_code" "text",
    "attempt_count" integer DEFAULT 0 NOT NULL,
    "next_attempt_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "efris_commission_invoices_attempt_count_check" CHECK (("attempt_count" >= 0)),
    CONSTRAINT "efris_commission_invoices_commission_amount_ugx_check" CHECK (("commission_amount_ugx" >= 0)),
    CONSTRAINT "efris_commission_invoices_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'submitted'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."efris_commission_invoices" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_payouts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "organizer_id" "uuid" NOT NULL,
    "gross_amount_ugx" bigint NOT NULL,
    "pesapal_fee_ugx" bigint DEFAULT 0 NOT NULL,
    "payout_amount_ugx" bigint NOT NULL,
    "pesapal_settlement_reference" "text" NOT NULL,
    "organizer_transfer_reference" "text",
    "status" "text" DEFAULT 'awaiting_second_confirmation'::"text" NOT NULL,
    "requested_by" "uuid" NOT NULL,
    "requested_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "confirmed_by" "uuid",
    "confirmed_at" timestamp with time zone,
    CONSTRAINT "event_payouts_check" CHECK (("gross_amount_ugx" = ("pesapal_fee_ugx" + "payout_amount_ugx"))),
    CONSTRAINT "event_payouts_check1" CHECK ((((("status" = 'awaiting_second_confirmation'::"text") AND ("confirmed_by" IS NULL) AND ("confirmed_at" IS NULL)) OR (("status" = ANY (ARRAY['approved'::"text", 'paid'::"text"])) AND ("confirmed_by" IS NOT NULL) AND ("confirmed_at" IS NOT NULL))) AND ((("status" = ANY (ARRAY['awaiting_second_confirmation'::"text", 'approved'::"text"])) AND ("organizer_transfer_reference" IS NULL)) OR (("status" = 'paid'::"text") AND ("organizer_transfer_reference" IS NOT NULL))))),
    CONSTRAINT "event_payouts_gross_amount_ugx_check" CHECK (("gross_amount_ugx" > 0)),
    CONSTRAINT "event_payouts_payout_amount_ugx_check" CHECK (("payout_amount_ugx" > 0)),
    CONSTRAINT "event_payouts_pesapal_fee_ugx_check" CHECK (("pesapal_fee_ugx" >= 0)),
    CONSTRAINT "event_payouts_status_check" CHECK (("status" = ANY (ARRAY['awaiting_second_confirmation'::"text", 'approved'::"text", 'paid'::"text"])))
);


ALTER TABLE "public"."event_payouts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizer_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "venue" "text" NOT NULL,
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone,
    "keyword" "text",
    "category" "text",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "currency" character(3) DEFAULT 'UGX'::"bpchar" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "activated_at" timestamp with time zone,
    "gateway_fee_bearer" "text" DEFAULT 'organizer'::"text" NOT NULL,
    "banner_image_url" "text",
    "additional_image_urls" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "location_map_url" "text",
    CONSTRAINT "events_check" CHECK ((("ends_at" IS NULL) OR ("ends_at" >= "starts_at"))),
    CONSTRAINT "events_category_check" CHECK ((("category" IS NULL) OR ("category" = ANY (ARRAY['concert'::"text", 'festival'::"text", 'match'::"text", 'travels'::"text"])))),
    CONSTRAINT "events_gateway_fee_bearer_check" CHECK (("gateway_fee_bearer" = ANY (ARRAY['organizer'::"text", 'buyer'::"text"]))),
    CONSTRAINT "events_media_url_count_check" CHECK (("cardinality"("additional_image_urls") <= 3)),
    CONSTRAINT "events_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'active'::"text", 'suspended'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."kyc_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizer_id" "uuid" NOT NULL,
    "submission_id" "uuid" NOT NULL,
    "doc_type" "text" NOT NULL,
    "object_path" "text" NOT NULL,
    "mime_type" "text" NOT NULL,
    "byte_size" bigint NOT NULL,
    "status" "text" DEFAULT 'submitted'::"text" NOT NULL,
    "submitted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "purge_at" timestamp with time zone,
    "purged_at" timestamp with time zone,
    "reviewed_at" timestamp with time zone,
    "reviewed_by" "uuid",
    "review_note" "text",
    CONSTRAINT "kyc_documents_byte_size_check" CHECK ((("byte_size" > 0) AND ("byte_size" <= 5242880))),
    CONSTRAINT "kyc_documents_status_check" CHECK (("status" = ANY (ARRAY['submitted'::"text", 'rejected'::"text", 'verified'::"text", 'purged'::"text"])))
);


ALTER TABLE "public"."kyc_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ledger_entries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid",
    "order_id" "uuid",
    "owner_type" "text" NOT NULL,
    "owner_id" "uuid",
    "entry_type" "text" NOT NULL,
    "amount_ugx" bigint NOT NULL,
    "reference_type" "text" NOT NULL,
    "reference_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ledger_entries_entry_type_check" CHECK (("entry_type" = ANY (ARRAY['sale_split_credit'::"text", 'agency_commission'::"text", 'provider_fee'::"text", 'agency_commission_refund'::"text", 'provider_fee_recovery'::"text", 'provider_fee_refund'::"text", 'dispute_debit'::"text", 'refund_debit'::"text", 'offset_adjustment'::"text", 'replacement_fee_credit'::"text", 'organizer_payout'::"text"]))),
    CONSTRAINT "ledger_entries_owner_type_check" CHECK (("owner_type" = ANY (ARRAY['organizer'::"text", 'platform'::"text"])))
);


ALTER TABLE "public"."ledger_entries" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."order_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "ticket_type_id" "uuid" NOT NULL,
    "quantity" integer NOT NULL,
    "unit_price_ugx" bigint NOT NULL,
    "line_total_ugx" bigint NOT NULL,
    CONSTRAINT "order_items_check" CHECK (("line_total_ugx" = ("unit_price_ugx" * "quantity"))),
    CONSTRAINT "order_items_line_total_ugx_check" CHECK (("line_total_ugx" >= 0)),
    CONSTRAINT "order_items_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "order_items_unit_price_ugx_check" CHECK (("unit_price_ugx" >= 0))
);


ALTER TABLE "public"."order_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."orders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_reference" "text" NOT NULL,
    "event_id" "uuid" NOT NULL,
    "buyer_phone_e164" "text" NOT NULL,
    "buyer_name" "text",
    "security_code_hash" "text" NOT NULL,
    "status" "text" NOT NULL,
    "subtotal_ugx" bigint NOT NULL,
    "platform_fee_ugx" bigint NOT NULL,
    "organizer_share_ugx" bigint NOT NULL,
    "provider_fee_ugx" bigint DEFAULT 0 NOT NULL,
    "total_paid_ugx" bigint NOT NULL,
    "idempotency_key" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "paid_at" timestamp with time zone,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "expires_at" timestamp with time zone DEFAULT ("now"() + '00:15:00'::interval) NOT NULL,
    "fee_bearer" "text" DEFAULT 'buyer'::"text" NOT NULL,
    "disclosed_seller_name" "text" DEFAULT 'PasiPay Seller'::"text" NOT NULL,
    "idempotency_request_hash" "text",
    "attendee_id" "uuid",
    CONSTRAINT "orders_fee_bearer_check" CHECK (("fee_bearer" = ANY (ARRAY['buyer'::"text", 'organizer'::"text"]))),
    CONSTRAINT "orders_organizer_share_ugx_check" CHECK (("organizer_share_ugx" >= 0)),
    CONSTRAINT "orders_platform_fee_ugx_check" CHECK (("platform_fee_ugx" >= 0)),
    CONSTRAINT "orders_provider_fee_ugx_check" CHECK (("provider_fee_ugx" >= 0)),
    CONSTRAINT "orders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'failed'::"text", 'expired'::"text", 'disputed'::"text", 'partially_refunded'::"text", 'refunded'::"text"]))),
    CONSTRAINT "orders_subtotal_ugx_check" CHECK (("subtotal_ugx" >= 0)),
    CONSTRAINT "orders_total_paid_ugx_check" CHECK (("total_paid_ugx" >= 0))
);


ALTER TABLE "public"."orders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."organizer_payout_accounts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizer_id" "uuid" NOT NULL,
    "legal_entity_type" "text" NOT NULL,
    "legal_name" "text" NOT NULL,
    "nin_or_reg_number" "text" NOT NULL,
    "ura_tin" "text",
    "kyc_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "payout_bank_code" "text",
    "payout_account_masked" "text",
    "verified_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "payout_destination_type" "text",
    "payout_account_name" "text",
    "payout_name_match_score" integer,
    "beneficial_ownership_uri" "text",
    "kyc_submitted_at" timestamp with time zone,
    "kyc_closed_at" timestamp with time zone,
    "kyc_retention_until" timestamp with time zone,
    "payout_destination_ciphertext" "text",
    "payout_destination_iv" "text",
    "payout_destination_auth_tag" "text",
    "subaccount_provisioning_status" "text" DEFAULT 'not_started'::"text" NOT NULL,
    "payout_branch_code" "text",
    "identity_number_ciphertext" "text",
    "identity_number_iv" "text",
    "identity_number_auth_tag" "text",
    "ura_tin_ciphertext" "text",
    "ura_tin_iv" "text",
    "ura_tin_auth_tag" "text",
    "payout_country" "text" DEFAULT 'UG'::"text" NOT NULL,
    "payout_business_email" "text",
    "payout_business_mobile" "text",
    CONSTRAINT "organizer_payout_accounts_kyc_status_check" CHECK (("kyc_status" = ANY (ARRAY['pending'::"text", 'verified'::"text", 'rejected'::"text", 'suspended'::"text"]))),
    CONSTRAINT "organizer_payout_accounts_legal_entity_type_check" CHECK (("legal_entity_type" = ANY (ARRAY['individual'::"text", 'registered_business'::"text"]))),
    CONSTRAINT "organizer_payout_accounts_subaccount_provisioning_status_check" CHECK (("subaccount_provisioning_status" = ANY (ARRAY['not_started'::"text", 'in_progress'::"text", 'completed'::"text", 'failed'::"text"]))),
    CONSTRAINT "organizer_payout_accounts_verified_destination_check" CHECK ((("kyc_status" <> 'verified'::"text") OR ("verified_at" IS NOT NULL))),
    CONSTRAINT "organizer_payout_country_check" CHECK (("payout_country" = ANY (ARRAY['UG'::"text", 'NG'::"text"]))),
    CONSTRAINT "organizer_payout_destination_type_check" CHECK ((("payout_destination_type" IS NULL) OR ("payout_destination_type" = ANY (ARRAY['bank'::"text", 'mtn_momo'::"text", 'airtel_momo'::"text"])))),
    CONSTRAINT "organizer_payout_name_match_score_check" CHECK ((("payout_name_match_score" IS NULL) OR (("payout_name_match_score" >= 0) AND ("payout_name_match_score" <= 100)))),
    CONSTRAINT "organizer_payout_nigeria_branch_code_check" CHECK ((("payout_country" <> 'NG'::"text") OR ("payout_branch_code" IS NULL)))
);


ALTER TABLE "public"."organizer_payout_accounts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payment_refund_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "payment_transaction_id" "uuid" NOT NULL,
    "order_id" "uuid" NOT NULL,
    "requester_id" "uuid" NOT NULL,
    "amount_ugx" bigint NOT NULL,
    "reason" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "provider_reference" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "completed_at" timestamp with time zone,
    CONSTRAINT "payment_refund_requests_amount_ugx_check" CHECK (("amount_ugx" > 0)),
    CONSTRAINT "payment_refund_requests_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'submitted'::"text", 'completed'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."payment_refund_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payment_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid",
    "provider" "text" DEFAULT 'pesapal'::"text" NOT NULL,
    "provider_transaction_id" "text",
    "provider_reference" "text",
    "amount_ugx" bigint NOT NULL,
    "status" "text" NOT NULL,
    "settlement_status" "text" DEFAULT 'pending_t1'::"text" NOT NULL,
    "callback_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "confirmed_at" timestamp with time zone,
    "kind" "text" DEFAULT 'ticket_sale'::"text" NOT NULL,
    "replacement_id" "uuid",
    "settled_at" timestamp with time zone,
    "settlement_reference" "text",
    "provider_confirmation_code" "text",
    "provider_checkout_url" "text",
    CONSTRAINT "payment_transactions_amount_ugx_check" CHECK (("amount_ugx" >= 0)),
    CONSTRAINT "payment_transactions_kind_check" CHECK (("kind" = ANY (ARRAY['ticket_sale'::"text", 'ticket_replacement'::"text"]))),
    CONSTRAINT "payment_transactions_pesapal_provider_check" CHECK (("provider" = 'pesapal'::"text")),
    CONSTRAINT "payment_transactions_settlement_status_check" CHECK (("settlement_status" = ANY (ARRAY['pending_t1'::"text", 'settled_split'::"text", 'failed_transfer'::"text", 'held_dispute'::"text", 'pesapal_pending_settlement'::"text", 'merchant_settled'::"text", 'organizer_payout_pending'::"text", 'organizer_paid'::"text"]))),
    CONSTRAINT "payment_transactions_status_check" CHECK (("status" = ANY (ARRAY['initiated'::"text", 'pending'::"text", 'succeeded'::"text", 'failed'::"text", 'disputed'::"text", 'reversed'::"text", 'refunded'::"text"])))
);


ALTER TABLE "public"."payment_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "full_name" "text" NOT NULL,
    "phone_e164" "text",
    "role" "public"."user_role" DEFAULT 'attendee'::"public"."user_role" NOT NULL,
    "status" "public"."profile_status" DEFAULT 'active'::"public"."profile_status" NOT NULL,
    "must_change_password" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "organizer_code" "text"
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."public_events" AS
SELECT
    NULL::"uuid" AS "id",
    NULL::"text" AS "name",
    NULL::"text" AS "description",
    NULL::"text" AS "venue",
    NULL::timestamp with time zone AS "starts_at",
    NULL::"text" AS "seller_legal_name",
    NULL::"jsonb" AS "ticket_types",
    NULL::"text" AS "gateway_fee_bearer",
    NULL::"text" AS "keyword",
    NULL::"text" AS "banner_image_url",
    NULL::"text"[] AS "additional_image_urls",
    NULL::"text" AS "category";


ALTER VIEW "public"."public_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."security_code_attempts" (
    "order_id" "uuid" NOT NULL,
    "window_started_at" timestamp with time zone NOT NULL,
    "attempt_count" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "security_code_attempts_attempt_count_check" CHECK (("attempt_count" > 0))
);


ALTER TABLE "public"."security_code_attempts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."system_notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "severity" "text" NOT NULL,
    "category" "text" NOT NULL,
    "event_id" "uuid",
    "dedupe_key" "text",
    "message" "text" NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "resolved_at" timestamp with time zone
);


ALTER TABLE "public"."system_notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ticket_replacements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "old_ticket_id" "uuid" NOT NULL,
    "new_ticket_id" "uuid",
    "requested_phone_e164" "text" NOT NULL,
    "fee_ugx" bigint NOT NULL,
    "payment_transaction_id" "uuid",
    "status" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "completed_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "payer_phone_e164" "text",
    "channel" "text",
    CONSTRAINT "ticket_replacements_fee_ugx_check" CHECK (("fee_ugx" >= 0)),
    CONSTRAINT "ticket_replacements_status_check" CHECK (("status" = ANY (ARRAY['requested'::"text", 'fee_pending'::"text", 'completed'::"text", 'rejected'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."ticket_replacements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ticket_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "price_ugx" bigint NOT NULL,
    "capacity" integer NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticket_types_capacity_check" CHECK (("capacity" >= 0)),
    CONSTRAINT "ticket_types_price_ugx_check" CHECK (("price_ugx" >= 0)),
    CONSTRAINT "ticket_types_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'paused'::"text"])))
);


ALTER TABLE "public"."ticket_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tickets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_code" "text" NOT NULL,
    "order_id" "uuid" NOT NULL,
    "order_item_id" "uuid" NOT NULL,
    "event_id" "uuid" NOT NULL,
    "ticket_type_id" "uuid" NOT NULL,
    "holder_phone_e164" "text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "replaced_by_ticket_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "used_at" timestamp with time zone,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "tickets_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'used'::"text", 'replaced'::"text", 'refunded'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."tickets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."usher_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizer_id" "uuid" NOT NULL,
    "usher_id" "uuid" NOT NULL,
    "event_id" "uuid",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    CONSTRAINT "usher_assignments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'active'::"text", 'revoked'::"text"])))
);


ALTER TABLE "public"."usher_assignments" OWNER TO "postgres";


ALTER TABLE ONLY "public"."api_idempotency_records"
    ADD CONSTRAINT "api_idempotency_records_pkey" PRIMARY KEY ("owner_id", "route", "idempotency_key");



ALTER TABLE ONLY "public"."api_rate_limit_windows"
    ADD CONSTRAINT "api_rate_limit_windows_pkey" PRIMARY KEY ("key_hash");



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."check_ins"
    ADD CONSTRAINT "check_ins_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."check_ins"
    ADD CONSTRAINT "check_ins_request_id_key" UNIQUE ("request_id");



ALTER TABLE ONLY "public"."efris_commission_invoices"
    ADD CONSTRAINT "efris_commission_invoices_order_id_key" UNIQUE ("order_id");



ALTER TABLE ONLY "public"."efris_commission_invoices"
    ADD CONSTRAINT "efris_commission_invoices_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_event_id_key" UNIQUE ("event_id");



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_organizer_transfer_reference_key" UNIQUE ("organizer_transfer_reference");



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_keyword_key" UNIQUE ("keyword");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."kyc_documents"
    ADD CONSTRAINT "kyc_documents_object_path_key" UNIQUE ("object_path");



ALTER TABLE ONLY "public"."kyc_documents"
    ADD CONSTRAINT "kyc_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ledger_entries"
    ADD CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_idempotency_key_key" UNIQUE ("idempotency_key");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_order_reference_key" UNIQUE ("order_reference");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."organizer_payout_accounts"
    ADD CONSTRAINT "organizer_payout_accounts_organizer_id_key" UNIQUE ("organizer_id");



ALTER TABLE ONLY "public"."organizer_payout_accounts"
    ADD CONSTRAINT "organizer_payout_accounts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_refund_requests"
    ADD CONSTRAINT "payment_refund_requests_payment_transaction_id_key" UNIQUE ("payment_transaction_id");



ALTER TABLE ONLY "public"."payment_refund_requests"
    ADD CONSTRAINT "payment_refund_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_transactions"
    ADD CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_transactions"
    ADD CONSTRAINT "payment_transactions_provider_reference_key" UNIQUE ("provider_reference");



ALTER TABLE ONLY "public"."payment_transactions"
    ADD CONSTRAINT "payment_transactions_provider_transaction_id_key" UNIQUE ("provider_transaction_id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_phone_e164_key" UNIQUE ("phone_e164");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."security_code_attempts"
    ADD CONSTRAINT "security_code_attempts_pkey" PRIMARY KEY ("order_id");



ALTER TABLE ONLY "public"."system_notifications"
    ADD CONSTRAINT "system_notifications_dedupe_key_key" UNIQUE ("dedupe_key");



ALTER TABLE ONLY "public"."system_notifications"
    ADD CONSTRAINT "system_notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ticket_replacements"
    ADD CONSTRAINT "ticket_replacements_new_ticket_id_key" UNIQUE ("new_ticket_id");



ALTER TABLE ONLY "public"."ticket_replacements"
    ADD CONSTRAINT "ticket_replacements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ticket_types"
    ADD CONSTRAINT "ticket_types_event_id_name_key" UNIQUE ("event_id", "name");



ALTER TABLE ONLY "public"."ticket_types"
    ADD CONSTRAINT "ticket_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_ticket_code_key" UNIQUE ("ticket_code");



ALTER TABLE ONLY "public"."usher_assignments"
    ADD CONSTRAINT "usher_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."usher_assignments"
    ADD CONSTRAINT "usher_assignments_usher_id_event_id_key" UNIQUE ("usher_id", "event_id");



CREATE INDEX "api_rate_limit_windows_updated_idx" ON "public"."api_rate_limit_windows" USING "btree" ("updated_at");



CREATE INDEX "audit_actor_created_idx" ON "public"."audit_logs" USING "btree" ("actor_id", "created_at" DESC);



CREATE INDEX "check_ins_event_created_idx" ON "public"."check_ins" USING "btree" ("event_id", "created_at" DESC);



CREATE INDEX "check_ins_ticket_idx" ON "public"."check_ins" USING "btree" ("ticket_id");



CREATE INDEX "efris_commission_retry_idx" ON "public"."efris_commission_invoices" USING "btree" ("status", "next_attempt_at") WHERE ("status" = ANY (ARRAY['pending'::"text", 'failed'::"text"]));



CREATE INDEX "events_active_starts_idx" ON "public"."events" USING "btree" ("status", "starts_at");



CREATE INDEX "events_organizer_starts_at_idx" ON "public"."events" USING "btree" ("organizer_id", "starts_at");



CREATE INDEX "events_organizer_status_idx" ON "public"."events" USING "btree" ("organizer_id", "status");



CREATE INDEX "events_starts_at_idx" ON "public"."events" USING "btree" ("starts_at" DESC);



CREATE INDEX "kyc_documents_organizer_idx" ON "public"."kyc_documents" USING "btree" ("organizer_id", "submitted_at" DESC);



CREATE UNIQUE INDEX "ledger_entries_reference_unique" ON "public"."ledger_entries" USING "btree" ("owner_type", "entry_type", "reference_type", "reference_id");



CREATE INDEX "ledger_event_created_idx" ON "public"."ledger_entries" USING "btree" ("event_id", "created_at" DESC);



CREATE INDEX "ledger_owner_created_idx" ON "public"."ledger_entries" USING "btree" ("owner_type", "owner_id", "created_at" DESC);



CREATE INDEX "order_items_order_idx" ON "public"."order_items" USING "btree" ("order_id");



CREATE INDEX "order_items_ticket_type_idx" ON "public"."order_items" USING "btree" ("ticket_type_id");



CREATE INDEX "orders_attendee_created_idx" ON "public"."orders" USING "btree" ("attendee_id", "created_at" DESC) WHERE ("attendee_id" IS NOT NULL);



CREATE INDEX "orders_event_status_idx" ON "public"."orders" USING "btree" ("event_id", "status");



CREATE INDEX "orders_pending_expiry_idx" ON "public"."orders" USING "btree" ("expires_at") WHERE ("status" = 'pending'::"text");



CREATE INDEX "orders_reference_idx" ON "public"."orders" USING "btree" ("order_reference");



CREATE INDEX "payment_transactions_order_status_idx" ON "public"."payment_transactions" USING "btree" ("order_id", "status");



CREATE INDEX "payment_transactions_provider_status_idx" ON "public"."payment_transactions" USING "btree" ("provider_transaction_id", "status");



CREATE INDEX "payout_organizer_status_idx" ON "public"."organizer_payout_accounts" USING "btree" ("organizer_id", "kyc_status");



CREATE UNIQUE INDEX "profiles_organizer_code_unique" ON "public"."profiles" USING "btree" ("organizer_code") WHERE ("organizer_code" IS NOT NULL);



CREATE INDEX "profiles_role_status_idx" ON "public"."profiles" USING "btree" ("role", "status");



CREATE INDEX "security_code_attempts_updated_idx" ON "public"."security_code_attempts" USING "btree" ("updated_at");



CREATE UNIQUE INDEX "ticket_replacements_one_completed_per_old" ON "public"."ticket_replacements" USING "btree" ("old_ticket_id") WHERE ("status" = 'completed'::"text");



CREATE INDEX "ticket_types_event_status_idx" ON "public"."ticket_types" USING "btree" ("event_id", "status");



CREATE INDEX "tickets_event_status_idx" ON "public"."tickets" USING "btree" ("event_id", "status");



CREATE INDEX "tickets_order_idx" ON "public"."tickets" USING "btree" ("order_id");



CREATE INDEX "usher_assignment_scope_idx" ON "public"."usher_assignments" USING "btree" ("usher_id", "event_id", "status");



CREATE UNIQUE INDEX "usher_assignments_one_organizer_scope" ON "public"."usher_assignments" USING "btree" ("organizer_id", "usher_id") WHERE (("event_id" IS NULL) AND ("status" = 'active'::"text"));



CREATE UNIQUE INDEX "usher_assignments_open_organizer_scope" ON "public"."usher_assignments" USING "btree" ("organizer_id", "usher_id") WHERE (("event_id" IS NULL) AND ("status" = ANY (ARRAY['pending'::"text", 'active'::"text"])));



CREATE OR REPLACE VIEW "public"."public_events" WITH ("security_barrier"='true') AS
 SELECT "e"."id",
    "e"."name",
    "e"."description",
    "e"."venue",
    "e"."starts_at",
    "payout"."legal_name" AS "seller_legal_name",
    COALESCE("jsonb_agg"("jsonb_build_object"('id', "tt"."id", 'name', "tt"."name", 'description', "tt"."description", 'price_ugx', "tt"."price_ugx", 'capacity', "tt"."capacity", 'available_capacity', GREATEST((("tt"."capacity" - ( SELECT ("count"(*))::integer AS "count"
           FROM "public"."tickets" "ticket"
          WHERE (("ticket"."ticket_type_id" = "tt"."id") AND ("ticket"."status" = ANY (ARRAY['active'::"text", 'used'::"text", 'replaced'::"text"]))))) - ( SELECT (COALESCE("sum"("order_item"."quantity"), (0)::bigint))::integer AS "coalesce"
           FROM ("public"."order_items" "order_item"
             JOIN "public"."orders" "order_record" ON (("order_record"."id" = "order_item"."order_id")))
          WHERE (("order_item"."ticket_type_id" = "tt"."id") AND ("order_record"."status" = 'pending'::"text") AND ("order_record"."expires_at" > "now"())))), 0)) ORDER BY "tt"."created_at") FILTER (WHERE ("tt"."id" IS NOT NULL)), '[]'::"jsonb") AS "ticket_types",
    "e"."gateway_fee_bearer",
    "e"."keyword",
    "e"."banner_image_url",
    "e"."additional_image_urls",
    "e"."category"
   FROM ((("public"."events" "e"
     JOIN "public"."organizer_payout_accounts" "payout" ON ((("payout"."organizer_id" = "e"."organizer_id") AND ("payout"."kyc_status" = 'verified'::"text") AND ("payout"."payout_destination_ciphertext" IS NOT NULL) AND ("payout"."payout_destination_iv" IS NOT NULL) AND ("payout"."payout_destination_auth_tag" IS NOT NULL))))
     JOIN "public"."profiles" "organizer" ON ((("organizer"."id" = "e"."organizer_id") AND ("organizer"."role" = 'organizer'::"public"."user_role") AND ("organizer"."status" = 'active'::"public"."profile_status"))))
     LEFT JOIN "public"."ticket_types" "tt" ON ((("tt"."event_id" = "e"."id") AND ("tt"."status" = 'active'::"text"))))
  WHERE ("e"."status" = 'active'::"text")
    AND (COALESCE("e"."ends_at", ("e"."starts_at" + '12 hours'::interval)) > "now"())
  GROUP BY "e"."id", "payout"."legal_name";



CREATE OR REPLACE TRIGGER "audit_logs_append_only" BEFORE DELETE OR UPDATE ON "public"."audit_logs" FOR EACH ROW EXECUTE FUNCTION "public"."prevent_append_only_mutation"();



CREATE OR REPLACE TRIGGER "check_ins_append_only" BEFORE DELETE OR UPDATE ON "public"."check_ins" FOR EACH ROW EXECUTE FUNCTION "public"."prevent_append_only_mutation"();



CREATE OR REPLACE TRIGGER "efris_commission_invoices_updated_at" BEFORE UPDATE ON "public"."efris_commission_invoices" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "events_protect_activation" BEFORE INSERT OR UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."protect_event_activation"();


CREATE OR REPLACE TRIGGER "events_require_future_start_date" BEFORE INSERT OR UPDATE OF "starts_at" ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."enforce_event_start_date_future"();


CREATE OR REPLACE TRIGGER "events_updated_at" BEFORE UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "ledger_enqueue_efris_commission" AFTER INSERT ON "public"."ledger_entries" FOR EACH ROW EXECUTE FUNCTION "public"."enqueue_efris_commission_invoice"();



CREATE OR REPLACE TRIGGER "ledger_entries_append_only" BEFORE DELETE OR UPDATE ON "public"."ledger_entries" FOR EACH ROW EXECUTE FUNCTION "public"."prevent_append_only_mutation"();



CREATE OR REPLACE TRIGGER "orders_updated_at" BEFORE UPDATE ON "public"."orders" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "payment_refund_requests_updated_at" BEFORE UPDATE ON "public"."payment_refund_requests" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "payment_transactions_updated_at" BEFORE UPDATE ON "public"."payment_transactions" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "payout_accounts_protect_changes" BEFORE UPDATE ON "public"."organizer_payout_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."protect_payout_account_changes"();



CREATE OR REPLACE TRIGGER "payout_accounts_protect_insert" BEFORE INSERT ON "public"."organizer_payout_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."protect_payout_account_insert"();



CREATE OR REPLACE TRIGGER "payout_accounts_updated_at" BEFORE UPDATE ON "public"."organizer_payout_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "profiles_protect_changes" BEFORE UPDATE ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "public"."protect_profile_changes"();



CREATE OR REPLACE TRIGGER "profiles_updated_at" BEFORE UPDATE ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "ticket_types_prevent_sold_delete" BEFORE DELETE ON "public"."ticket_types" FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sold_ticket_type_delete"();



CREATE OR REPLACE TRIGGER "ticket_types_protect_sold" BEFORE UPDATE ON "public"."ticket_types" FOR EACH ROW EXECUTE FUNCTION "public"."protect_sold_ticket_type_changes"();



CREATE OR REPLACE TRIGGER "ticket_types_updated_at" BEFORE UPDATE ON "public"."ticket_types" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "tickets_updated_at" BEFORE UPDATE ON "public"."tickets" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "usher_assignments_validate" BEFORE INSERT OR UPDATE ON "public"."usher_assignments" FOR EACH ROW EXECUTE FUNCTION "public"."validate_usher_assignment"();



ALTER TABLE ONLY "public"."api_idempotency_records"
    ADD CONSTRAINT "api_idempotency_records_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."check_ins"
    ADD CONSTRAINT "check_ins_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."check_ins"
    ADD CONSTRAINT "check_ins_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."check_ins"
    ADD CONSTRAINT "check_ins_usher_id_fkey" FOREIGN KEY ("usher_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."efris_commission_invoices"
    ADD CONSTRAINT "efris_commission_invoices_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."efris_commission_invoices"
    ADD CONSTRAINT "efris_commission_invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."event_payouts"
    ADD CONSTRAINT "event_payouts_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."kyc_documents"
    ADD CONSTRAINT "kyc_documents_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."kyc_documents"
    ADD CONSTRAINT "kyc_documents_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ledger_entries"
    ADD CONSTRAINT "ledger_entries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ledger_entries"
    ADD CONSTRAINT "ledger_entries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ledger_entries"
    ADD CONSTRAINT "ledger_entries_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "public"."ticket_types"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_attendee_id_fkey" FOREIGN KEY ("attendee_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."organizer_payout_accounts"
    ADD CONSTRAINT "organizer_payout_accounts_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payment_refund_requests"
    ADD CONSTRAINT "payment_refund_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payment_refund_requests"
    ADD CONSTRAINT "payment_refund_requests_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payment_refund_requests"
    ADD CONSTRAINT "payment_refund_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payment_transactions"
    ADD CONSTRAINT "payment_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payment_transactions"
    ADD CONSTRAINT "payment_transactions_replacement_id_fkey" FOREIGN KEY ("replacement_id") REFERENCES "public"."ticket_replacements"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."security_code_attempts"
    ADD CONSTRAINT "security_code_attempts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."system_notifications"
    ADD CONSTRAINT "system_notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ticket_replacements"
    ADD CONSTRAINT "ticket_replacements_new_ticket_id_fkey" FOREIGN KEY ("new_ticket_id") REFERENCES "public"."tickets"("id");



ALTER TABLE ONLY "public"."ticket_replacements"
    ADD CONSTRAINT "ticket_replacements_old_ticket_id_fkey" FOREIGN KEY ("old_ticket_id") REFERENCES "public"."tickets"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ticket_replacements"
    ADD CONSTRAINT "ticket_replacements_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id");



ALTER TABLE ONLY "public"."ticket_types"
    ADD CONSTRAINT "ticket_types_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_replaced_by_ticket_id_fkey" FOREIGN KEY ("replaced_by_ticket_id") REFERENCES "public"."tickets"("id");



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "public"."ticket_types"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."usher_assignments"
    ADD CONSTRAINT "usher_assignments_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."usher_assignments"
    ADD CONSTRAINT "usher_assignments_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."usher_assignments"
    ADD CONSTRAINT "usher_assignments_usher_id_fkey" FOREIGN KEY ("usher_id") REFERENCES "public"."profiles"("id") ON DELETE RESTRICT;



ALTER TABLE "public"."api_idempotency_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."api_rate_limit_windows" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_select_staff" ON "public"."audit_logs" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



ALTER TABLE "public"."check_ins" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "check_ins_select_owner" ON "public"."check_ins" FOR SELECT TO "authenticated" USING ("public"."owns_event"("event_id"));



CREATE POLICY "check_ins_select_staff" ON "public"."check_ins" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "check_ins_select_usher" ON "public"."check_ins" FOR SELECT TO "authenticated" USING ((("usher_id" = "auth"."uid"()) AND "public"."assigned_to_event"("event_id")));



ALTER TABLE "public"."efris_commission_invoices" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."event_payouts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "event_payouts_chief_select" ON "public"."event_payouts" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "profile"
  WHERE (("profile"."id" = "auth"."uid"()) AND ("profile"."role" = 'chief_admin'::"public"."user_role") AND ("profile"."status" = 'active'::"public"."profile_status")))));



CREATE POLICY "event_payouts_organizer_select" ON "public"."event_payouts" FOR SELECT TO "authenticated" USING (("organizer_id" = "auth"."uid"()));



ALTER TABLE "public"."events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "events_insert_owner" ON "public"."events" FOR INSERT TO "authenticated" WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "events_select_assigned_usher" ON "public"."events" FOR SELECT TO "authenticated" USING ("public"."assigned_to_event"("id"));



CREATE POLICY "events_select_owner" ON "public"."events" FOR SELECT TO "authenticated" USING (("organizer_id" = "auth"."uid"()));



CREATE POLICY "events_select_public" ON "public"."events" FOR SELECT TO "authenticated", "anon" USING (("status" = 'active'::"text"));



CREATE POLICY "events_select_staff" ON "public"."events" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "events_update_owner" ON "public"."events" FOR UPDATE TO "authenticated" USING ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text"))) WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



ALTER TABLE "public"."kyc_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "kyc_documents_metadata_chief_select" ON "public"."kyc_documents" FOR SELECT TO "authenticated" USING ("public"."is_active_account"('chief_admin'::"text"));



CREATE POLICY "kyc_documents_metadata_owner_select" ON "public"."kyc_documents" FOR SELECT TO "authenticated" USING ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



ALTER TABLE "public"."ledger_entries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ledger_select_owner" ON "public"."ledger_entries" FOR SELECT TO "authenticated" USING (((("owner_type" = 'organizer'::"text") AND ("owner_id" = "auth"."uid"())) OR (("event_id" IS NOT NULL) AND "public"."owns_event"("event_id"))));



CREATE POLICY "ledger_select_staff" ON "public"."ledger_entries" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "notifications_select_staff" ON "public"."system_notifications" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "notifications_update_staff" ON "public"."system_notifications" FOR UPDATE TO "authenticated" USING ("public"."is_platform_staff"()) WITH CHECK ("public"."is_platform_staff"());



ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "order_items_select_owner" ON "public"."order_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."orders" "o"
  WHERE (("o"."id" = "order_items"."order_id") AND "public"."owns_event"("o"."event_id")))));



CREATE POLICY "order_items_select_staff" ON "public"."order_items" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."organizer_payout_accounts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payment_refund_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payment_select_owner" ON "public"."payment_transactions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."orders" "o"
  WHERE (("o"."id" = "payment_transactions"."order_id") AND "public"."owns_event"("o"."event_id")))));



CREATE POLICY "payment_select_staff" ON "public"."payment_transactions" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



ALTER TABLE "public"."payment_transactions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payout_insert_owner" ON "public"."organizer_payout_accounts" FOR INSERT TO "authenticated" WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "payout_select_owner" ON "public"."organizer_payout_accounts" FOR SELECT TO "authenticated" USING (("organizer_id" = "auth"."uid"()));



CREATE POLICY "payout_select_staff" ON "public"."organizer_payout_accounts" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "payout_update_chief_admin" ON "public"."organizer_payout_accounts" FOR UPDATE TO "authenticated" USING ("public"."is_active_account"('chief_admin'::"text")) WITH CHECK ("public"."is_active_account"('chief_admin'::"text"));



CREATE POLICY "payout_update_owner" ON "public"."organizer_payout_accounts" FOR UPDATE TO "authenticated" USING ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text"))) WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_select_own" ON "public"."profiles" FOR SELECT TO "authenticated" USING (("id" = "auth"."uid"()));



CREATE POLICY "profiles_select_staff" ON "public"."profiles" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "profiles_update_chief_admin" ON "public"."profiles" FOR UPDATE TO "authenticated" USING ("public"."is_active_account"('chief_admin'::"text")) WITH CHECK ("public"."is_active_account"('chief_admin'::"text"));



CREATE POLICY "profiles_update_own" ON "public"."profiles" FOR UPDATE TO "authenticated" USING (("id" = "auth"."uid"())) WITH CHECK (("id" = "auth"."uid"()));



CREATE POLICY "replacements_select_owner" ON "public"."ticket_replacements" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."tickets" "t"
  WHERE (("t"."id" = "ticket_replacements"."old_ticket_id") AND "public"."owns_event"("t"."event_id")))));



CREATE POLICY "replacements_select_staff" ON "public"."ticket_replacements" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



ALTER TABLE "public"."security_code_attempts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."system_notifications" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ticket_replacements" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ticket_types" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ticket_types_delete_owner" ON "public"."ticket_types" FOR DELETE TO "authenticated" USING (("public"."owns_event"("event_id") AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "ticket_types_insert_owner" ON "public"."ticket_types" FOR INSERT TO "authenticated" WITH CHECK (("public"."owns_event"("event_id") AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "ticket_types_select_owner" ON "public"."ticket_types" FOR SELECT TO "authenticated" USING ("public"."owns_event"("event_id"));



CREATE POLICY "ticket_types_select_public" ON "public"."ticket_types" FOR SELECT TO "authenticated", "anon" USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "ticket_types"."event_id") AND ("e"."status" = 'active'::"text")))));



CREATE POLICY "ticket_types_select_staff" ON "public"."ticket_types" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "ticket_types_update_owner" ON "public"."ticket_types" FOR UPDATE TO "authenticated" USING (("public"."owns_event"("event_id") AND "public"."is_active_account"('organizer'::"text"))) WITH CHECK (("public"."owns_event"("event_id") AND "public"."is_active_account"('organizer'::"text")));



ALTER TABLE "public"."tickets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tickets_select_owner" ON "public"."tickets" FOR SELECT TO "authenticated" USING ("public"."owns_event"("event_id"));



CREATE POLICY "tickets_select_staff" ON "public"."tickets" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "tickets_select_usher" ON "public"."tickets" FOR SELECT TO "authenticated" USING ("public"."assigned_to_event"("event_id"));



ALTER TABLE "public"."usher_assignments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "usher_assignments_delete_owner" ON "public"."usher_assignments" FOR DELETE TO "authenticated" USING ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "usher_assignments_insert_owner" ON "public"."usher_assignments" FOR INSERT TO "authenticated" WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



CREATE POLICY "usher_assignments_select_owner" ON "public"."usher_assignments" FOR SELECT TO "authenticated" USING (("organizer_id" = "auth"."uid"()));



CREATE POLICY "usher_assignments_select_staff" ON "public"."usher_assignments" FOR SELECT TO "authenticated" USING ("public"."is_platform_staff"());



CREATE POLICY "usher_assignments_select_usher" ON "public"."usher_assignments" FOR SELECT TO "authenticated" USING (("usher_id" = "auth"."uid"()));



CREATE POLICY "usher_assignments_update_owner" ON "public"."usher_assignments" FOR UPDATE TO "authenticated" USING ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text"))) WITH CHECK ((("organizer_id" = "auth"."uid"()) AND "public"."is_active_account"('organizer'::"text")));



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."apply_full_payment_refund"("p_payment_transaction_id" "uuid", "p_provider_reference" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."apply_full_payment_refund"("p_payment_transaction_id" "uuid", "p_provider_reference" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."apply_kyc_document_retention"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."apply_kyc_document_retention"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."apply_payment_dispute"("p_payment_transaction_id" "uuid", "p_provider_reference" "text", "p_dispute_lost" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."apply_payment_dispute"("p_payment_transaction_id" "uuid", "p_provider_reference" "text", "p_dispute_lost" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."assign_invited_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assign_invited_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."assign_invited_chief_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assign_invited_chief_admin"("p_actor_id" "uuid", "p_admin_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."assign_invited_usher"("p_actor_id" "uuid", "p_event_id" "uuid", "p_usher_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assign_invited_usher"("p_actor_id" "uuid", "p_event_id" "uuid", "p_usher_id" "uuid", "p_request_id" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."assigned_to_event"("event_uuid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."assigned_to_event"("event_uuid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."assigned_to_event"("event_uuid" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."attach_order_to_attendee"("p_order_id" "uuid", "p_attendee_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."attach_order_to_attendee"("p_order_id" "uuid", "p_attendee_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_ticket"("p_ticket_code" "text", "p_event_id" "uuid", "p_channel" "text", "p_request_id" "text", "p_usher_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_ticket"("p_ticket_code" "text", "p_event_id" "uuid", "p_channel" "text", "p_request_id" "text", "p_usher_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_ticket_qr"("p_ticket_code" "text", "p_event_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_ticket_qr"("p_ticket_code" "text", "p_event_id" "uuid", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_ticket_qr"("p_ticket_code" "text", "p_event_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_ticket_with_code"("p_ticket_code" "text", "p_event_id" "uuid", "p_security_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_ticket_with_code"("p_ticket_code" "text", "p_event_id" "uuid", "p_security_code" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_ticket_with_code"("p_ticket_code" "text", "p_event_id" "uuid", "p_security_code" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_event_payout"("p_payout_id" "uuid", "p_organizer_transfer_reference" "text", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_event_payout"("p_payout_id" "uuid", "p_organizer_transfer_reference" "text", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."complete_event_payout"("p_payout_id" "uuid", "p_organizer_transfer_reference" "text", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_password_change"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_password_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."complete_password_change"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_ticket_replacement"("p_old_ticket_id" "uuid", "p_payment_transaction_id" "uuid", "p_request_id" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."confirm_event_payout"("p_payout_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."confirm_event_payout"("p_payout_id" "uuid", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."confirm_event_payout"("p_payout_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."consume_api_rate_limit"("p_key_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."consume_api_rate_limit"("p_key_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_event_draft"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_idempotency_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_idempotency_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_idempotency_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") TO "service_role";


REVOKE ALL ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_category" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_category" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."create_event_draft_idempotent"("p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text", "p_keyword" "text", "p_category" "text", "p_banner_image_url" "text", "p_additional_image_urls" "text"[], "p_location_map_url" "text", "p_idempotency_key" "text") TO "service_role";


REVOKE ALL ON FUNCTION "public"."create_reserved_order"("p_event_id" "uuid", "p_buyer_phone_e164" "text", "p_buyer_name" "text", "p_security_code" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_channel" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_reserved_order"("p_event_id" "uuid", "p_buyer_phone_e164" "text", "p_buyer_name" "text", "p_security_code" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_channel" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."current_user_role"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_user_role"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_user_role"() TO "service_role";



GRANT ALL ON FUNCTION "public"."enqueue_efris_commission_invoice"() TO "anon";
GRANT ALL ON FUNCTION "public"."enqueue_efris_commission_invoice"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."enqueue_efris_commission_invoice"() TO "service_role";



GRANT ALL ON FUNCTION "public"."expand_organizer_usher_scope"() TO "anon";
GRANT ALL ON FUNCTION "public"."expand_organizer_usher_scope"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."expand_organizer_usher_scope"() TO "service_role";



GRANT ALL ON FUNCTION "public"."expand_usher_scope_for_new_event"() TO "anon";
GRANT ALL ON FUNCTION "public"."expand_usher_scope_for_new_event"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."expand_usher_scope_for_new_event"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."expire_pending_orders"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."expire_pending_orders"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."expire_ticket_reservations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."expire_ticket_reservations"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."fulfill_paid_order"("p_order_id" "uuid", "p_provider_transaction_id" "text", "p_provider_reference" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fulfill_paid_order"("p_order_id" "uuid", "p_provider_transaction_id" "text", "p_provider_reference" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_event_payout_candidates"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_event_payout_candidates"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_event_payout_candidates"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_event_revenue"("p_event_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_event_revenue"("p_event_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_event_revenue"("p_event_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_ledger_totals"("p_event_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_ledger_totals"("p_event_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_ledger_totals"("p_event_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_my_ticket_orders"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_ticket_orders"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_ticket_orders"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_organizer_dashboard"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_organizer_dashboard"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_organizer_dashboard"() TO "service_role";


REVOKE ALL ON FUNCTION "public"."get_organizer_ticket_type_counts"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."get_organizer_ticket_type_counts"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."get_organizer_ticket_type_counts"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_payment_records"("p_event_id" "uuid", "p_limit" integer, "p_offset" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_payment_records"("p_event_id" "uuid", "p_limit" integer, "p_offset" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_payment_records"("p_event_id" "uuid", "p_limit" integer, "p_offset" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_public_order_status"("p_reference" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_public_order_status"("p_reference" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."get_public_order_status"("p_reference" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_public_order_status"("p_reference" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_active_account"("required_role" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."is_active_account"("required_role" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_active_account"("required_role" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_platform_staff"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_platform_staff"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_platform_staff"() TO "service_role";



GRANT ALL ON FUNCTION "public"."owns_event"("event_uuid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."owns_event"("event_uuid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."owns_event"("event_uuid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."prevent_append_only_mutation"() TO "anon";
GRANT ALL ON FUNCTION "public"."prevent_append_only_mutation"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."prevent_append_only_mutation"() TO "service_role";



GRANT ALL ON FUNCTION "public"."prevent_sold_ticket_type_delete"() TO "anon";
GRANT ALL ON FUNCTION "public"."prevent_sold_ticket_type_delete"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."prevent_sold_ticket_type_delete"() TO "service_role";



GRANT ALL ON FUNCTION "public"."protect_event_activation"() TO "anon";
GRANT ALL ON FUNCTION "public"."protect_event_activation"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_event_activation"() TO "service_role";



GRANT ALL ON FUNCTION "public"."protect_payout_account_changes"() TO "anon";
GRANT ALL ON FUNCTION "public"."protect_payout_account_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_payout_account_changes"() TO "service_role";



GRANT ALL ON FUNCTION "public"."protect_payout_account_insert"() TO "anon";
GRANT ALL ON FUNCTION "public"."protect_payout_account_insert"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_payout_account_insert"() TO "service_role";



GRANT ALL ON FUNCTION "public"."protect_profile_changes"() TO "anon";
GRANT ALL ON FUNCTION "public"."protect_profile_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_profile_changes"() TO "service_role";



GRANT ALL ON FUNCTION "public"."protect_sold_ticket_type_changes"() TO "anon";
GRANT ALL ON FUNCTION "public"."protect_sold_ticket_type_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_sold_ticket_type_changes"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_security_code_failure"("p_order_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_security_code_failure"("p_order_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."request_event_payout"("p_event_id" "uuid", "p_pesapal_fee_ugx" bigint, "p_pesapal_settlement_reference" "text", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_event_payout"("p_event_id" "uuid", "p_pesapal_fee_ugx" bigint, "p_pesapal_settlement_reference" "text", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."request_event_payout"("p_event_id" "uuid", "p_pesapal_fee_ugx" bigint, "p_pesapal_settlement_reference" "text", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."request_ticket_replacement"("p_ticket_code" "text", "p_phone_e164" "text", "p_security_code" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."resolve_system_notification"("p_notification_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."resolve_system_notification"("p_notification_id" "uuid", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."resolve_system_notification"("p_notification_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."revoke_organizer_usher"("p_assignment_id" "uuid", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."revoke_organizer_usher"("p_assignment_id" "uuid", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_organizer_usher"("p_assignment_id" "uuid", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."schedule_kyc_document_retention"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."schedule_kyc_document_retention"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_organizer_usher_access"("p_assignment_id" "uuid", "p_status" "text", "p_event_ids" "uuid"[], "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_organizer_usher_access"("p_assignment_id" "uuid", "p_status" "text", "p_event_ids" "uuid"[], "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_organizer_usher_access"("p_assignment_id" "uuid", "p_status" "text", "p_event_ids" "uuid"[], "p_request_id" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_admin_account"("p_admin_id" "uuid", "p_role" "text", "p_status" "text", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_admin_account"("p_admin_id" "uuid", "p_role" "text", "p_status" "text", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_admin_account"("p_admin_id" "uuid", "p_role" "text", "p_status" "text", "p_request_id" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_event_draft"("p_event_id" "uuid", "p_name" "text", "p_description" "text", "p_venue" "text", "p_starts_at" timestamp with time zone, "p_ticket_types" "jsonb", "p_gateway_fee_bearer" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_organizer_kyc_status"("p_organizer_id" "uuid", "p_status" "text", "p_request_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_organizer_kyc_status"("p_organizer_id" "uuid", "p_status" "text", "p_request_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_organizer_kyc_status"("p_organizer_id" "uuid", "p_status" "text", "p_request_id" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."validate_usher_assignment"() TO "anon";
GRANT ALL ON FUNCTION "public"."validate_usher_assignment"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_usher_assignment"() TO "service_role";



GRANT ALL ON TABLE "public"."api_idempotency_records" TO "service_role";



GRANT ALL ON TABLE "public"."api_rate_limit_windows" TO "service_role";



GRANT ALL ON TABLE "public"."audit_logs" TO "service_role";
GRANT SELECT ON TABLE "public"."audit_logs" TO "authenticated";



GRANT ALL ON TABLE "public"."check_ins" TO "anon";
GRANT ALL ON TABLE "public"."check_ins" TO "authenticated";
GRANT ALL ON TABLE "public"."check_ins" TO "service_role";



GRANT ALL ON TABLE "public"."efris_commission_invoices" TO "service_role";



GRANT ALL ON TABLE "public"."event_payouts" TO "authenticated";
GRANT ALL ON TABLE "public"."event_payouts" TO "service_role";



GRANT ALL ON TABLE "public"."events" TO "anon";
GRANT ALL ON TABLE "public"."events" TO "authenticated";
GRANT ALL ON TABLE "public"."events" TO "service_role";



GRANT ALL ON TABLE "public"."kyc_documents" TO "service_role";
GRANT SELECT ON TABLE "public"."kyc_documents" TO "authenticated";



GRANT ALL ON TABLE "public"."ledger_entries" TO "service_role";
GRANT SELECT ON TABLE "public"."ledger_entries" TO "authenticated";



GRANT ALL ON TABLE "public"."order_items" TO "anon";
GRANT ALL ON TABLE "public"."order_items" TO "authenticated";
GRANT ALL ON TABLE "public"."order_items" TO "service_role";



GRANT ALL ON TABLE "public"."orders" TO "service_role";



GRANT ALL ON TABLE "public"."organizer_payout_accounts" TO "anon";
GRANT ALL ON TABLE "public"."organizer_payout_accounts" TO "authenticated";
GRANT ALL ON TABLE "public"."organizer_payout_accounts" TO "service_role";



GRANT ALL ON TABLE "public"."payment_refund_requests" TO "service_role";



GRANT ALL ON TABLE "public"."payment_transactions" TO "service_role";
GRANT SELECT ON TABLE "public"."payment_transactions" TO "authenticated";



GRANT ALL ON TABLE "public"."profiles" TO "anon";
GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT UPDATE("full_name") ON TABLE "public"."profiles" TO "authenticated";



GRANT UPDATE("phone_e164") ON TABLE "public"."profiles" TO "authenticated";



GRANT UPDATE("role") ON TABLE "public"."profiles" TO "authenticated";



GRANT UPDATE("status") ON TABLE "public"."profiles" TO "authenticated";



GRANT ALL ON TABLE "public"."public_events" TO "anon";
GRANT ALL ON TABLE "public"."public_events" TO "authenticated";
GRANT ALL ON TABLE "public"."public_events" TO "service_role";



GRANT ALL ON TABLE "public"."security_code_attempts" TO "service_role";



GRANT ALL ON TABLE "public"."system_notifications" TO "anon";
GRANT ALL ON TABLE "public"."system_notifications" TO "authenticated";
GRANT ALL ON TABLE "public"."system_notifications" TO "service_role";



GRANT ALL ON TABLE "public"."ticket_replacements" TO "anon";
GRANT ALL ON TABLE "public"."ticket_replacements" TO "authenticated";
GRANT ALL ON TABLE "public"."ticket_replacements" TO "service_role";



GRANT ALL ON TABLE "public"."ticket_types" TO "anon";
GRANT ALL ON TABLE "public"."ticket_types" TO "authenticated";
GRANT ALL ON TABLE "public"."ticket_types" TO "service_role";



GRANT ALL ON TABLE "public"."tickets" TO "anon";
GRANT ALL ON TABLE "public"."tickets" TO "authenticated";
GRANT ALL ON TABLE "public"."tickets" TO "service_role";



GRANT ALL ON TABLE "public"."usher_assignments" TO "anon";
GRANT ALL ON TABLE "public"."usher_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."usher_assignments" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";








-- Supabase Storage buckets and scoped KYC document access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('kyc-documents', 'kyc-documents', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png']),
  ('event-media', 'event-media', true, 5242880, array['image/jpeg', 'image/png']);

create policy kyc_documents_insert_owner on storage.objects
for insert to authenticated
with check (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_active_account('organizer')
  and not exists (
    select 1
    from public.organizer_payout_accounts payout
    where payout.organizer_id = auth.uid()
      and payout.kyc_status in ('verified', 'suspended')
  )
);

create policy kyc_documents_select_owner on storage.objects
for select to authenticated
using (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy kyc_documents_select_chief_admin on storage.objects
for select to authenticated
using (
  bucket_id = 'kyc-documents'
  and public.is_active_account('chief_admin')
);

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create table if not exists public.event_postponement_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  organizer_id uuid not null references public.profiles(id) on delete restrict,
  previous_starts_at timestamptz not null,
  requested_starts_at timestamptz not null,
  reason text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  review_note text,
  constraint event_postponement_requests_status_check
    check (status in ('pending', 'approved', 'rejected')),
  constraint event_postponement_requests_reason_check
    check (length(trim(reason)) between 10 and 1000),
  constraint event_postponement_requests_starts_check
    check (requested_starts_at > previous_starts_at)
);

create unique index if not exists event_postponement_requests_one_pending
  on public.event_postponement_requests(event_id)
  where status = 'pending';
create index if not exists event_postponement_requests_status_created_idx
  on public.event_postponement_requests(status, created_at);

create table if not exists public.event_postponement_notifications (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.event_postponement_requests(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  attendee_id uuid not null references public.profiles(id) on delete cascade,
  previous_starts_at timestamptz not null,
  new_starts_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (request_id, attendee_id)
);
create index if not exists event_postponement_notifications_attendee_idx
  on public.event_postponement_notifications(attendee_id, created_at desc);

alter table public.event_postponement_requests enable row level security;
alter table public.event_postponement_notifications enable row level security;

create policy event_postponement_requests_select_owner
  on public.event_postponement_requests for select to authenticated
  using (organizer_id = auth.uid() and public.is_active_account('organizer'));
create policy event_postponement_requests_select_staff
  on public.event_postponement_requests for select to authenticated
  using (public.is_platform_staff());
create policy event_postponement_notifications_select_owner
  on public.event_postponement_notifications for select to authenticated
  using (attendee_id = auth.uid() and public.is_active_account('attendee'));

grant select on public.event_postponement_requests to authenticated;
grant all on public.event_postponement_requests to service_role;
grant select on public.event_postponement_notifications to authenticated;
grant all on public.event_postponement_notifications to service_role;

create or replace function public.request_event_postponement(
  p_event_id uuid,
  p_requested_starts_at timestamptz,
  p_reason text,
  p_request_id text
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  event_record public.events%rowtype;
  created_request_id uuid;
begin
  if not public.is_active_account('organizer')
     or p_event_id is null
     or p_requested_starts_at is null
     or p_request_id is null
     or length(p_request_id) < 8
     or p_reason is null
     or length(trim(p_reason)) < 10
     or length(trim(p_reason)) > 1000 then
    raise exception 'valid active Organizer and postponement details required';
  end if;

  select * into event_record
  from public.events
  where id = p_event_id and organizer_id = auth.uid()
  for update;
  if not found then raise exception 'event not found'; end if;
  if event_record.status <> 'active'
     or coalesce(event_record.ends_at, event_record.starts_at + interval '12 hours') <= now() then
    raise exception 'only upcoming active events can be postponed';
  end if;
  if p_requested_starts_at <= event_record.starts_at
     or (p_requested_starts_at at time zone 'Africa/Kampala')::date
       <= (now() at time zone 'Africa/Kampala')::date then
    raise exception 'choose a later event date starting tomorrow or later';
  end if;

  insert into public.event_postponement_requests (
    event_id, organizer_id, previous_starts_at, requested_starts_at, reason
  )
  values (event_record.id, auth.uid(), event_record.starts_at, p_requested_starts_at, trim(p_reason))
  returning id into created_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(), 'event_postponement_requested', 'event', event_record.id,
    jsonb_build_object(
      'request_id', created_request_id,
      'previous_starts_at', event_record.starts_at,
      'requested_starts_at', p_requested_starts_at
    ),
    p_request_id
  );
  return created_request_id;
end;
$$;

create or replace function public.review_event_postponement(
  p_postponement_id uuid,
  p_decision text,
  p_review_note text,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  request_record public.event_postponement_requests%rowtype;
  event_record public.events%rowtype;
begin
  if not public.is_platform_staff()
     or p_decision not in ('approved', 'rejected')
     or p_request_id is null
     or length(p_request_id) < 8
     or length(coalesce(p_review_note, '')) > 1000 then
    raise exception 'active platform staff and valid postponement decision required';
  end if;

  select * into request_record
  from public.event_postponement_requests
  where id = p_postponement_id
  for update;
  if not found or request_record.status <> 'pending' then
    raise exception 'pending postponement request not found';
  end if;

  select * into event_record
  from public.events where id = request_record.event_id
  for update;
  if not found then raise exception 'event not found'; end if;

  if p_decision = 'approved' then
    if event_record.status <> 'active'
       or event_record.starts_at is distinct from request_record.previous_starts_at
       or coalesce(event_record.ends_at, event_record.starts_at + interval '12 hours') <= now()
       or (request_record.requested_starts_at at time zone 'Africa/Kampala')::date
         <= (now() at time zone 'Africa/Kampala')::date then
      raise exception 'event or requested date is no longer eligible for postponement';
    end if;

    update public.events
    set starts_at = request_record.requested_starts_at,
        ends_at = case when ends_at is null then null
          else ends_at + (request_record.requested_starts_at - starts_at) end,
        updated_at = now()
    where id = event_record.id;

    insert into public.event_postponement_notifications (
      request_id, event_id, attendee_id, previous_starts_at, new_starts_at
    )
    select request_record.id, event_record.id, paid_orders.attendee_id,
      request_record.previous_starts_at, request_record.requested_starts_at
    from (
      select distinct attendee_id
      from public.orders
      where event_id = event_record.id and attendee_id is not null and status = 'paid'
    ) paid_orders
    on conflict (request_id, attendee_id) do nothing;
  end if;

  update public.event_postponement_requests
  set status = p_decision, reviewed_at = now(), reviewed_by = auth.uid(),
      review_note = nullif(trim(coalesce(p_review_note, '')), '')
  where id = request_record.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(), 'event_postponement_' || p_decision, 'event', event_record.id,
    jsonb_build_object(
      'request_id', request_record.id,
      'previous_starts_at', request_record.previous_starts_at,
      'requested_starts_at', request_record.requested_starts_at,
      'review_note', nullif(trim(coalesce(p_review_note, '')), '')
    ),
    p_request_id
  );
end;
$$;

create or replace function public.delete_organizer_event(p_event_id uuid, p_request_id text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  event_record public.events%rowtype;
begin
  if not public.is_active_account('organizer')
     or p_event_id is null
     or p_request_id is null
     or length(p_request_id) < 8 then
    raise exception 'active Organizer and valid event required';
  end if;

  select * into event_record
  from public.events
  where id = p_event_id and organizer_id = auth.uid()
  for update;
  if not found then raise exception 'event not found'; end if;
  if event_record.status not in ('draft', 'suspended', 'completed')
     and not (
       event_record.status = 'active'
       and coalesce(event_record.ends_at, event_record.starts_at + interval '12 hours') <= now()
     ) then
    raise exception 'active events cannot be deleted';
  end if;

  if exists (select 1 from public.orders where event_id = event_record.id)
     or exists (select 1 from public.event_payouts where event_id = event_record.id)
     or exists (select 1 from public.organizer_payout_requests where event_id = event_record.id)
     or exists (select 1 from public.ledger_entries where event_id = event_record.id)
     or exists (
       select 1 from public.payment_transactions payment
       join public.orders order_record on order_record.id = payment.order_id
       where order_record.event_id = event_record.id
     )
     or exists (select 1 from public.efris_commission_invoices where event_id = event_record.id)
     or exists (select 1 from public.check_ins where event_id = event_record.id)
     or exists (select 1 from public.system_notifications where event_id = event_record.id) then
    raise exception 'event has ticket or financial records';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(), 'event_deleted', 'event', event_record.id,
    jsonb_build_object('name', event_record.name, 'status', event_record.status),
    p_request_id
  );
  delete from public.events where id = event_record.id;
end;
$$;

alter function public.request_event_postponement(uuid, timestamptz, text, text) owner to postgres;
alter function public.review_event_postponement(uuid, text, text, text) owner to postgres;
alter function public.delete_organizer_event(uuid, text) owner to postgres;
revoke all on function public.request_event_postponement(uuid, timestamptz, text, text) from public;
revoke all on function public.review_event_postponement(uuid, text, text, text) from public;
revoke all on function public.delete_organizer_event(uuid, text) from public;
grant execute on function public.request_event_postponement(uuid, timestamptz, text, text) to authenticated, service_role;
grant execute on function public.review_event_postponement(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.delete_organizer_event(uuid, text) to authenticated, service_role;

grant select on public.event_postponement_requests to authenticated;
grant all on public.event_postponement_requests to service_role;
grant select on public.event_postponement_notifications to authenticated;
grant all on public.event_postponement_notifications to service_role;