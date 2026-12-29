create or replace function public.get_admin_revenue_totals()
returns table (
  organizer_ledger_total_ugx text,
  organizer_pesapal_fees_ugx text,
  pasipay_net_revenue_ugx text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('admin', 'chief_admin')
      and status = 'active'
  ) then
    raise exception 'active platform staff required';
  end if;

  return query
  select
    coalesce((
      select sum(entry.amount_ugx)
      from public.ledger_entries entry
      where entry.owner_type = 'organizer'
        and entry.entry_type in ('sale_split_credit', 'refund_debit', 'dispute_debit')
    ), 0)::text,
    coalesce((
      select sum(payout.pesapal_fee_ugx)
      from public.event_payouts payout
      join public.events event on event.id = payout.event_id
      where event.gateway_fee_bearer = 'organizer'
    ), 0)::text,
    coalesce((
      select sum(entry.amount_ugx)
      from public.ledger_entries entry
      where entry.owner_type = 'platform'
        and entry.entry_type in ('agency_commission', 'agency_commission_refund', 'replacement_fee_credit')
    ), 0)::text;
end;
$$;

revoke all on function public.get_admin_revenue_totals() from public;
grant execute on function public.get_admin_revenue_totals() to authenticated;
grant execute on function public.get_admin_revenue_totals() to service_role;
