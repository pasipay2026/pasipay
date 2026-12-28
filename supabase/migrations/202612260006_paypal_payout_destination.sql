alter table public.organizer_payout_accounts
  drop constraint organizer_payout_destination_type_check;

alter table public.organizer_payout_accounts
  add constraint organizer_payout_destination_type_check
  check (
    payout_destination_type is null
    or payout_destination_type in ('bank', 'mtn_momo', 'airtel_momo', 'paypal')
  );
