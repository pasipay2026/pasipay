create or replace function public.delete_organizer_event(
  p_event_id uuid,
  p_request_id text
)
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

  select *
  into event_record
  from public.events
  where id = p_event_id
    and organizer_id = auth.uid()
  for update;

  if not found then
    raise exception 'event not found';
  end if;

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
       select 1
       from public.payment_transactions payment
       join public.orders order_record on order_record.id = payment.order_id
       where order_record.event_id = event_record.id
     )
     or exists (select 1 from public.check_ins where event_id = event_record.id)
     or exists (select 1 from public.system_notifications where event_id = event_record.id) then
    raise exception 'event has ticket or financial records';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'event_deleted',
    'event',
    event_record.id,
    jsonb_build_object('name', event_record.name, 'status', event_record.status),
    p_request_id
  );

  delete from public.events where id = event_record.id;
end;
$$;

alter function public.delete_organizer_event(uuid, text) owner to postgres;
revoke all on function public.delete_organizer_event(uuid, text) from public;
grant execute on function public.delete_organizer_event(uuid, text) to authenticated, service_role;

delete from public.system_notifications
where category = 'efris_invoice_failure';

drop trigger if exists ledger_enqueue_efris_commission on public.ledger_entries;
drop function if exists public.enqueue_efris_commission_invoice();
drop table if exists public.efris_commission_invoices;
