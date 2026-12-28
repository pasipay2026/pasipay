create or replace function public.enforce_event_start_date_future()
returns trigger
language plpgsql
set search_path to 'public'
as $$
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

create trigger events_require_future_start_date
before insert or update of starts_at on public.events
for each row execute function public.enforce_event_start_date_future();

create or replace view public.public_events
with (security_barrier = 'true')
as
select
  e.id,
  e.name,
  e.description,
  e.venue,
  e.starts_at,
  payout.legal_name as seller_legal_name,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tt.id,
        'name', tt.name,
        'description', tt.description,
        'price_ugx', tt.price_ugx,
        'capacity', tt.capacity,
        'available_capacity',
        greatest(
          tt.capacity - (
            select count(*)::integer
            from public.tickets ticket
            where ticket.ticket_type_id = tt.id
              and ticket.status = any (array['active', 'used', 'replaced']::text[])
          ) - (
            select coalesce(sum(order_item.quantity), 0)::integer
            from public.order_items order_item
            join public.orders order_record
              on order_record.id = order_item.order_id
            where order_item.ticket_type_id = tt.id
              and order_record.status = 'pending'
              and order_record.expires_at > now()
          ),
          0
        )
      )
      order by tt.created_at
    ) filter (where tt.id is not null),
    '[]'::jsonb
  ) as ticket_types,
  e.gateway_fee_bearer,
  e.keyword,
  e.banner_image_url,
  e.additional_image_urls,
  e.category
from public.events e
join public.organizer_payout_accounts payout
  on payout.organizer_id = e.organizer_id
  and payout.kyc_status = 'verified'
  and payout.payout_destination_ciphertext is not null
  and payout.payout_destination_iv is not null
  and payout.payout_destination_auth_tag is not null
join public.profiles organizer
  on organizer.id = e.organizer_id
  and organizer.role = 'organizer'
  and organizer.status = 'active'
left join public.ticket_types tt
  on tt.event_id = e.id
  and tt.status = 'active'
where e.status = 'active'
  and coalesce(e.ends_at, e.starts_at + interval '12 hours') > now()
group by e.id, payout.legal_name;

create or replace function public.get_organizer_dashboard()
returns table (
  event_count bigint,
  active_event_count bigint,
  issued_ticket_count bigint,
  used_ticket_count bigint,
  recent_events jsonb
)
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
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

drop function public.get_my_ticket_orders();

create function public.get_my_ticket_orders()
returns table (
  order_id uuid,
  order_reference text,
  status text,
  created_at timestamptz,
  paid_at timestamptz,
  event_name text,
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
