alter table public.organizer_payout_accounts
  alter column payout_bank_code drop not null,
  alter column payout_account_masked drop not null;

alter table public.organizer_payout_accounts
  drop constraint organizer_payout_accounts_verified_destination_check;

alter table public.organizer_payout_accounts
  add constraint organizer_payout_accounts_verified_destination_check
  check (kyc_status <> 'verified' or verified_at is not null);
