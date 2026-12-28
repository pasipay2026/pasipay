DROP FUNCTION IF EXISTS public.get_my_ticket_orders();

CREATE FUNCTION public.get_my_ticket_orders()
RETURNS TABLE (
  order_id uuid,
  order_reference text,
  status text,
  created_at timestamptz,
  paid_at timestamptz,
  event_name text,
  event_starts_at timestamptz,
  venue text,
  ticket_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  SELECT
    order_record.id,
    order_record.order_reference,
    order_record.status,
    order_record.created_at,
    order_record.paid_at,
    event_record.name,
    event_record.starts_at,
    event_record.venue,
    count(ticket.id) FILTER (WHERE ticket.status IN ('active', 'used'))::integer
  FROM public.orders AS order_record
  JOIN public.events AS event_record ON event_record.id = order_record.event_id
  JOIN public.profiles AS account ON account.id = auth.uid()
  LEFT JOIN public.tickets AS ticket ON ticket.order_id = order_record.id
  WHERE order_record.attendee_id = auth.uid()
    AND account.status = 'active'
  GROUP BY order_record.id, event_record.id
  ORDER BY order_record.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_my_ticket_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_ticket_orders() TO authenticated, service_role;
