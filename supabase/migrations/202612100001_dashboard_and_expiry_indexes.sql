create index if not exists orders_pending_expiry_idx
  on public.orders (expires_at)
  where status = 'pending';

create index if not exists events_starts_at_idx
  on public.events (starts_at desc);

create index if not exists events_organizer_starts_at_idx
  on public.events (organizer_id, starts_at);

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
security invoker
set search_path = public, pg_temp
as $$
  with organizer_events as (
    select event.id, event.name, event.starts_at, event.venue, event.status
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

revoke all on function public.get_organizer_dashboard() from public, anon;
grant execute on function public.get_organizer_dashboard() to authenticated;
