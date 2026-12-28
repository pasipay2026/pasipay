create or replace function public.get_organizer_ticket_type_counts()
returns table (
  event_id uuid,
  event_name text,
  ticket_type_id uuid,
  ticket_type_name text,
  capacity integer,
  issued_count bigint
)
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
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

revoke all on function public.get_organizer_ticket_type_counts() from public;
grant execute on function public.get_organizer_ticket_type_counts() to authenticated;
grant execute on function public.get_organizer_ticket_type_counts() to service_role;
