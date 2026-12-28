create table public.organizer_payout_requests (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete restrict,
  event_id uuid not null unique references public.events(id) on delete restrict,
  request_id text not null unique,
  requested_at timestamptz not null default now()
);

alter table public.organizer_payout_requests enable row level security;

create policy organizer_payout_requests_select_owner
  on public.organizer_payout_requests
  for select to authenticated
  using (organizer_id = auth.uid());

create policy organizer_payout_requests_select_chief
  on public.organizer_payout_requests
  for select to authenticated
  using (public.is_active_account('chief_admin'));

grant select on public.organizer_payout_requests to authenticated;
grant all on public.organizer_payout_requests to service_role;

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

revoke all on function public.request_organizer_event_payout(uuid, text) from public;
grant execute on function public.request_organizer_event_payout(uuid, text) to authenticated;
grant execute on function public.request_organizer_event_payout(uuid, text) to service_role;
