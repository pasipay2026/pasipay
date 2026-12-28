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

drop policy if exists event_postponement_requests_select_owner on public.event_postponement_requests;
create policy event_postponement_requests_select_owner
  on public.event_postponement_requests for select to authenticated
  using (organizer_id = auth.uid() and public.is_active_account('organizer'));

drop policy if exists event_postponement_requests_select_staff on public.event_postponement_requests;
create policy event_postponement_requests_select_staff
  on public.event_postponement_requests for select to authenticated
  using (public.is_platform_staff());

drop policy if exists event_postponement_notifications_select_owner on public.event_postponement_notifications;
create policy event_postponement_notifications_select_owner
  on public.event_postponement_notifications for select to authenticated
  using (attendee_id = auth.uid() and public.is_active_account('attendee'));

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

  select *
  into event_record
  from public.events
  where id = p_event_id
    and organizer_id = auth.uid()
  for update;

  if not found then
    raise exception 'event not found';
  end if;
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
  values (
    event_record.id, auth.uid(), event_record.starts_at, p_requested_starts_at, trim(p_reason)
  )
  returning id into created_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'event_postponement_requested',
    'event',
    event_record.id,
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

  select *
  into request_record
  from public.event_postponement_requests
  where id = p_postponement_id
  for update;

  if not found or request_record.status <> 'pending' then
    raise exception 'pending postponement request not found';
  end if;

  select *
  into event_record
  from public.events
  where id = request_record.event_id
  for update;

  if not found then
    raise exception 'event not found';
  end if;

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
        ends_at = case
          when ends_at is null then null
          else ends_at + (request_record.requested_starts_at - starts_at)
        end,
        updated_at = now()
    where id = event_record.id;

    insert into public.event_postponement_notifications (
      request_id, event_id, attendee_id, previous_starts_at, new_starts_at
    )
    select
      request_record.id,
      event_record.id,
      order_record.attendee_id,
      request_record.previous_starts_at,
      request_record.requested_starts_at
    from (
      select distinct attendee_id
      from public.orders
      where event_id = event_record.id
        and attendee_id is not null
        and status = 'paid'
    ) order_record
    on conflict (request_id, attendee_id) do nothing;
  end if;

  update public.event_postponement_requests
  set status = p_decision,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      review_note = nullif(trim(coalesce(p_review_note, '')), '')
  where id = request_record.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'event_postponement_' || p_decision,
    'event',
    event_record.id,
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
     or exists (select 1 from public.efris_commission_invoices where event_id = event_record.id)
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

alter function public.request_event_postponement(uuid, timestamptz, text, text) owner to postgres;
alter function public.review_event_postponement(uuid, text, text, text) owner to postgres;
alter function public.delete_organizer_event(uuid, text) owner to postgres;

revoke all on function public.request_event_postponement(uuid, timestamptz, text, text) from public;
revoke all on function public.review_event_postponement(uuid, text, text, text) from public;
revoke all on function public.delete_organizer_event(uuid, text) from public;

grant execute on function public.request_event_postponement(uuid, timestamptz, text, text) to authenticated, service_role;
grant execute on function public.review_event_postponement(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.delete_organizer_event(uuid, text) to authenticated, service_role;

drop function public.get_my_ticket_orders();

create function public.get_my_ticket_orders()
returns table (
  order_id uuid,
  order_reference text,
  status text,
  created_at timestamptz,
  paid_at timestamptz,
  event_name text,
  event_id uuid,
  event_starts_at timestamptz,
  venue text,
  ticket_count integer,
  event_status text,
  event_ends_at timestamptz
)
language sql
stable
security definer
set search_path to public
as $$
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
  join public.profiles account on account.id = auth.uid()
  left join public.tickets ticket on ticket.order_id = order_record.id
  where order_record.attendee_id = auth.uid()
    and account.status = 'active'
  group by order_record.id, event_record.id
  order by order_record.created_at desc;
$$;

alter function public.get_my_ticket_orders() owner to postgres;
revoke all on function public.get_my_ticket_orders() from public;
grant execute on function public.get_my_ticket_orders() to authenticated, service_role;
