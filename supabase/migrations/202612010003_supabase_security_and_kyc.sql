create or replace function public.protect_profile_changes()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor_role text;
  actor_status text;
begin
  if coalesce(auth.jwt()->>'role', '') = 'service_role' then
    return new;
  end if;

  select p.role::text, p.status::text
  into actor_role, actor_status
  from public.profiles p
  where p.id = auth.uid();

  if old.role is distinct from new.role
     or old.status is distinct from new.status then
    if actor_role <> 'chief_admin'
       or actor_status <> 'active'
       or old.role <> 'admin'
       or new.role not in ('admin', 'organizer')
       or old.id = auth.uid() then
      raise exception 'only an active Chief Admin may manage another Admin account';
    end if;
  elsif old.must_change_password is distinct from new.must_change_password
        and (old.id <> auth.uid() or new.must_change_password) then
    raise exception 'only the account owner may clear the password-change requirement';
  end if;
  return new;
end;
$$;

create or replace function public.complete_password_change()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;

revoke all on function public.complete_password_change() from public, anon;
grant execute on function public.complete_password_change() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-documents',
  'kyc-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy kyc_documents_insert_owner on storage.objects
for insert to authenticated
with check (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_active_account('organizer')
);

create policy kyc_documents_select_owner on storage.objects
for select to authenticated
using (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy kyc_documents_select_chief_admin on storage.objects
for select to authenticated
using (
  bucket_id = 'kyc-documents'
  and public.is_active_account('chief_admin')
);

create policy kyc_documents_delete_owner on storage.objects
for delete to authenticated
using (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_active_account('organizer')
);
