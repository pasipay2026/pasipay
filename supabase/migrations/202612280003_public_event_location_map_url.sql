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
  e.category,
  e.location_map_url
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
