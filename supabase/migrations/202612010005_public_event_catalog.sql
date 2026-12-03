create or replace view public.public_events
with (security_barrier = true)
as
select
  e.id,
  e.name,
  e.description,
  e.venue,
  e.starts_at,
  p.legal_name as seller_legal_name,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tt.id,
        'name', tt.name,
        'description', tt.description,
        'price_ugx', tt.price_ugx,
        'capacity', tt.capacity
      )
      order by tt.created_at
    ) filter (where tt.id is not null),
    '[]'::jsonb
  ) as ticket_types
from public.events e
join public.organizer_payout_accounts p
  on p.organizer_id = e.organizer_id
 and p.kyc_status = 'verified'
 and p.flutterwave_subaccount_id is not null
join public.profiles organizer
  on organizer.id = e.organizer_id
 and organizer.role = 'organizer'
 and organizer.status = 'active'
left join public.ticket_types tt
  on tt.event_id = e.id
 and tt.status = 'active'
where e.status = 'active'
group by e.id, p.legal_name;

revoke all on public.public_events from public;
grant select on public.public_events to anon, authenticated;
