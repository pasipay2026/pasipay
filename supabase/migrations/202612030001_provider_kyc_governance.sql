alter table public.organizer_payout_accounts
  add column if not exists payout_destination_type text,
  add column if not exists payout_account_name text,
  add column if not exists payout_name_match_score integer,
  add column if not exists beneficial_ownership_uri text,
  add column if not exists kyc_submitted_at timestamptz,
  add column if not exists kyc_closed_at timestamptz,
  add column if not exists kyc_retention_until timestamptz;

alter table public.organizer_payout_accounts
  drop constraint if exists organizer_payout_destination_type_check;

alter table public.organizer_payout_accounts
  add constraint organizer_payout_destination_type_check
  check (payout_destination_type is null or payout_destination_type in ('bank', 'mtn_momo', 'airtel_momo'));

alter table public.organizer_payout_accounts
  drop constraint if exists organizer_payout_name_match_score_check;

alter table public.organizer_payout_accounts
  add constraint organizer_payout_name_match_score_check
  check (payout_name_match_score is null or payout_name_match_score between 0 and 100);

create table if not exists public.kyc_documents (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete restrict,
  submission_id uuid not null,
  doc_type text not null,
  object_path text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 5242880),
  status text not null default 'submitted'
    check (status in ('submitted', 'rejected', 'purged')),
  submitted_at timestamptz not null default now(),
  purge_at timestamptz,
  purged_at timestamptz,
  unique (object_path)
);

create index if not exists kyc_documents_organizer_idx
  on public.kyc_documents(organizer_id, submitted_at desc);

alter table public.kyc_documents enable row level security;

create policy kyc_documents_metadata_owner_select on public.kyc_documents
for select to authenticated
using (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy kyc_documents_metadata_chief_select on public.kyc_documents
for select to authenticated
using (public.is_active_account('chief_admin'));

revoke all on table public.kyc_documents from anon, authenticated;
grant select on table public.kyc_documents to authenticated;

update storage.buckets
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
where id = 'kyc-documents';

drop policy if exists kyc_documents_insert_owner on storage.objects;
drop policy if exists kyc_documents_delete_owner on storage.objects;

create policy kyc_documents_insert_owner on storage.objects
for insert to authenticated
with check (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_active_account('organizer')
  and not exists (
    select 1
    from public.organizer_payout_accounts payout
    where payout.organizer_id = auth.uid()
      and payout.kyc_status in ('verified', 'suspended')
  )
);

create or replace function public.apply_kyc_document_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  purged_count integer;
begin
  update public.kyc_documents
  set status = 'purged',
      purged_at = now()
  where status = 'submitted'
    and purge_at is not null
    and purge_at <= now();

  get diagnostics purged_count = row_count;
  return purged_count;
end;
$$;

revoke all on function public.apply_kyc_document_retention() from public, anon, authenticated;
