-- Run once in the trusted Supabase SQL Editor after creating the account through Auth.
-- Replace the placeholder email before running. Never run this as an application query.
begin;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);

do $$
declare
  target_email text := 'replace-with-chief-admin-email@example.invalid';
  target_user_id uuid;
begin
  if lower(trim(target_email)) = 'replace-with-chief-admin-email@example.invalid' then
    raise exception 'Replace target_email with the intended Auth email before running';
  end if;

  if exists (select 1 from public.profiles where role = 'chief_admin') then
    raise exception 'A Chief Admin already exists; bootstrap is one-time only';
  end if;

  select id into target_user_id
  from auth.users
  where lower(email) = lower(target_email);

  if target_user_id is null then
    raise exception 'No Auth user exists for target_email';
  end if;

  update public.profiles
  set role = 'chief_admin', status = 'active'
  where id = target_user_id;

  if not found then
    raise exception 'The Auth user profile has not been created';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    null,
    'bootstrap_chief_admin',
    'profile',
    target_user_id,
    '{"method":"controlled_one_time_sql_editor_bootstrap"}'::jsonb
  );
end;
$$;

commit;
