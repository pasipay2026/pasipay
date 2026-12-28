ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_previous_role public.user_role;

UPDATE public.profiles AS profile
SET admin_previous_role = COALESCE(
  (
    SELECT (log.metadata ->> 'from_role')::public.user_role
    FROM public.audit_logs AS log
    WHERE log.entity_type = 'profile'
      AND log.entity_id = profile.id
      AND log.action = 'admin_account_promoted'
      AND log.metadata ->> 'from_role' IN ('attendee', 'organizer', 'usher')
    ORDER BY log.created_at DESC
    LIMIT 1
  ),
  CASE WHEN EXISTS (
    SELECT 1
    FROM public.audit_logs AS log
    WHERE log.entity_type = 'profile'
      AND log.entity_id = profile.id
      AND log.action = 'admin_account_updated'
      AND log.metadata ->> 'action' = 'invited'
  ) THEN 'attendee'::public.user_role END,
  'attendee'::public.user_role
)
WHERE profile.role = 'admin'
  AND profile.admin_previous_role IS NULL;

CREATE OR REPLACE FUNCTION public.protect_profile_changes()
RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     )
     and (
       old.role is distinct from new.role
       or old.status is distinct from new.status
       or old.must_change_password is distinct from new.must_change_password
       or old.organizer_code is distinct from new.organizer_code
       or old.admin_previous_role is distinct from new.admin_previous_role
     ) then
    raise exception 'privileged profile fields require Chief Admin or service-role access';
  end if;
  return new;
end;
$$;

ALTER FUNCTION public.protect_profile_changes() OWNER TO postgres;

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
      admin_previous_role = previous_role::public.user_role,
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

CREATE OR REPLACE FUNCTION public.remove_admin_role(
  p_admin_id uuid,
  p_request_id text
) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  previous_role text;
  restored_role text;
begin
  if not public.is_active_account('chief_admin') then
    raise exception 'valid Chief Admin action required';
  end if;

  if p_admin_id is null then
    raise exception 'Admin ID required';
  end if;

  if p_admin_id = auth.uid() then
    raise exception 'cannot remove own account';
  end if;

  select profile.admin_previous_role::text
  into previous_role
  from public.profiles as profile
  where profile.id = p_admin_id
    and profile.role = 'admin'
  for update;

  if not found then
    raise exception 'Admin account not found';
  end if;

  restored_role = case
    when previous_role in ('attendee', 'organizer', 'usher') then previous_role
    else 'attendee'
  end;

  update public.profiles
  set role = restored_role::public.user_role,
      admin_previous_role = null,
      updated_at = now()
  where id = p_admin_id
    and role = 'admin';

  if not found then
    raise exception 'Admin account could not be restored';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'admin_role_removed',
    'profile',
    p_admin_id,
    jsonb_build_object(
      'from_role', 'admin',
      'to_role', restored_role,
      'original_role_known', previous_role in ('attendee', 'organizer', 'usher')
    ),
    p_request_id
  );

  return restored_role;
end;
$$;

ALTER FUNCTION public.remove_admin_role(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.remove_admin_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_admin_role(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_admin_role(uuid, text) TO service_role;

DROP FUNCTION IF EXISTS public.update_admin_account(uuid, text, text, text);
