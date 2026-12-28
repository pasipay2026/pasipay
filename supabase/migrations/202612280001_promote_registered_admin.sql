CREATE OR REPLACE FUNCTION public.promote_registered_admin(
  p_email text,
  p_request_id text
) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  target_id uuid;
  previous_role text;
begin
  if not public.is_active_account('chief_admin') then
    raise exception 'active Chief Admin required';
  end if;

  if p_email is null or length(trim(p_email)) = 0 then
    raise exception 'registered account email required';
  end if;

  select profile.id, profile.role::text
  into target_id, previous_role
  from auth.users as auth_user
  join public.profiles as profile on profile.id = auth_user.id
  where lower(auth_user.email) = lower(trim(p_email))
  for update of profile;

  if target_id is null then
    raise exception 'registered account not found';
  end if;

  if target_id = auth.uid() then
    raise exception 'cannot promote own account';
  end if;

  if previous_role = 'admin' then
    raise exception 'account is already an Admin';
  end if;

  if previous_role = 'chief_admin' then
    raise exception 'account is already a Chief Admin';
  end if;

  update public.profiles
  set role = 'admin',
      updated_at = now()
  where id = target_id
    and role::text = previous_role;

  if not found then
    raise exception 'account role changed before promotion';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'admin_account_promoted',
    'profile',
    target_id,
    jsonb_build_object('from_role', previous_role, 'to_role', 'admin'),
    p_request_id
  );

  return target_id;
end;
$$;

ALTER FUNCTION public.promote_registered_admin(text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.promote_registered_admin(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promote_registered_admin(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.promote_registered_admin(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.update_admin_account(
  p_admin_id uuid,
  p_role text,
  p_status text,
  p_request_id text
) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.is_active_account('chief_admin')
     or p_role is distinct from 'admin'
     or p_status is null
     or p_status not in ('active', 'suspended', 'locked')
     or p_admin_id = auth.uid() then
    raise exception 'valid Chief Admin action required';
  end if;

  update public.profiles
  set role = 'admin',
      status = p_status::public.profile_status
  where id = p_admin_id
    and role = 'admin';
  if not found then
    raise exception 'Admin account not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'admin_account_updated',
    'profile',
    p_admin_id,
    jsonb_build_object('role', 'admin', 'status', p_status),
    p_request_id
  );
end;
$$;
