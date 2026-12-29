create or replace function public.assign_registered_admin_role(
  p_email text,
  p_role text,
  p_request_id text
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  target_id uuid;
  previous_role text;
  target_status text;
  previous_admin_role public.user_role;
  active_chief_count integer;
begin
  if not public.is_active_account('chief_admin') then
    raise exception 'active Chief Admin required';
  end if;

  if p_email is null
     or length(trim(p_email)) = 0
     or p_role is null
     or p_role not in ('admin', 'chief_admin')
     or p_request_id is null
     or length(p_request_id) < 8
     or length(p_request_id) > 128 then
    raise exception 'invalid administrative role assignment';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pasipay_chief_admin_role_assignment', 0));

  select profile.id, profile.role::text, profile.status::text, profile.admin_previous_role
  into target_id, previous_role, target_status, previous_admin_role
  from auth.users as auth_user
  join public.profiles as profile on profile.id = auth_user.id
  where lower(auth_user.email) = lower(trim(p_email))
  for update of profile;

  if target_id is null then
    raise exception 'registered account not found';
  end if;

  if target_id = auth.uid() then
    raise exception 'cannot change own account';
  end if;

  if previous_role = p_role then
    raise exception 'account already has requested role';
  end if;

  if p_role = 'chief_admin' and target_status <> 'active' then
    raise exception 'active account required for Chief Admin';
  end if;

  if previous_role = 'chief_admin'
     and p_role = 'admin'
     and target_status = 'active' then
    select count(*) into active_chief_count
    from public.profiles
    where role = 'chief_admin'
      and status = 'active';

    if active_chief_count <= 2 then
      raise exception 'at least two active Chief Admin accounts must remain';
    end if;
  end if;

  update public.profiles
  set role = p_role::public.user_role,
      admin_previous_role = case
        when previous_role in ('admin', 'chief_admin') then previous_admin_role
        else previous_role::public.user_role
      end,
      updated_at = now()
  where id = target_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata, request_id
  ) values (
    auth.uid(),
    'admin_account_role_changed',
    'profile',
    target_id,
    jsonb_build_object(
      'from_role', previous_role,
      'to_role', p_role,
      'account_status', target_status
    ),
    p_request_id
  );

  return target_id;
end;
$$;

revoke all on function public.assign_registered_admin_role(text, text, text) from public;
grant execute on function public.assign_registered_admin_role(text, text, text) to authenticated;
grant execute on function public.assign_registered_admin_role(text, text, text) to service_role;
