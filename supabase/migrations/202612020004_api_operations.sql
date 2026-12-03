create or replace function public.record_api_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_request_id text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_role text;
  actor_status text;
begin
  select role::text, status::text
  into actor_role, actor_status
  from public.profiles
  where id = auth.uid();

  if actor_status <> 'active' or actor_role not in ('organizer', 'admin', 'chief_admin') then
    raise exception 'active authorized account required';
  end if;

  if p_action in ('admin_account_updated', 'organizer_kyc_updated')
     and actor_role <> 'chief_admin' then
    raise exception 'only the Chief Admin may perform this action';
  end if;
  if p_action in ('usher_invited', 'usher_revoked') then
    if actor_role <> 'organizer'
       or not exists (
         select 1 from public.events
         where id = p_entity_id and organizer_id = auth.uid()
       ) then
      raise exception 'Organizer may audit only usher actions for an owned event';
    end if;
  elsif p_action = 'notification_resolved' then
    if actor_role not in ('admin', 'chief_admin') then
      raise exception 'platform staff required';
    end if;
  elsif p_action not in ('admin_account_updated', 'organizer_kyc_updated') then
    raise exception 'unsupported API audit action';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb),
    p_request_id
  );
end;
$$;

create or replace function public.assign_invited_usher(
  p_actor_id uuid,
  p_event_id uuid,
  p_usher_id uuid,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1 from public.profiles
       where id = p_actor_id and role = 'organizer' and status = 'active'
     )
     or not exists (
       select 1 from public.events
       where id = p_event_id and organizer_id = p_actor_id
     ) then
    raise exception 'service role, active Organizer, and owned event required';
  end if;

  update public.profiles set role = 'usher'
  where id = p_usher_id and role = 'organizer' and status = 'active';
  if not found then
    raise exception 'invited account profile is unavailable';
  end if;

  insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
  values (p_actor_id, p_usher_id, null, 'active');

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    p_actor_id,
    'usher_invited',
    'event',
    p_event_id,
    jsonb_build_object('usher_id', p_usher_id),
    p_request_id
  );
end;
$$;

create or replace function public.assign_invited_admin(
  p_actor_id uuid,
  p_admin_id uuid,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1 from public.profiles
       where id = p_actor_id and role = 'chief_admin' and status = 'active'
     ) then
    raise exception 'service role and active Chief Admin required';
  end if;

  update public.profiles set role = 'admin'
  where id = p_admin_id and role = 'organizer' and status = 'active';
  if not found then
    raise exception 'invited account profile is unavailable';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    p_actor_id,
    'admin_account_updated',
    'profile',
    p_admin_id,
    jsonb_build_object('role', 'admin', 'action', 'invited'),
    p_request_id
  );
end;
$$;

create or replace function public.update_admin_account(
  p_admin_id uuid,
  p_role text,
  p_status text,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_active_account('chief_admin')
     or p_role not in ('admin', 'organizer')
     or p_status not in ('active', 'suspended', 'locked')
     or p_admin_id = auth.uid() then
    raise exception 'valid Chief Admin action required';
  end if;

  update public.profiles
  set role = p_role::public.user_role,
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
    jsonb_build_object('role', p_role, 'status', p_status),
    p_request_id
  );
end;
$$;

create or replace function public.resolve_system_notification(
  p_notification_id uuid,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_event_id uuid;
begin
  if not public.is_platform_staff() then
    raise exception 'active platform staff required';
  end if;

  update public.system_notifications
  set status = 'resolved', resolved_at = coalesce(resolved_at, now())
  where id = p_notification_id
  returning event_id into resolved_event_id;
  if not found then
    raise exception 'notification not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'notification_resolved',
    'system_notification',
    p_notification_id,
    jsonb_build_object('event_id', resolved_event_id),
    p_request_id
  );
end;
$$;

create or replace function public.revoke_organizer_usher(
  p_assignment_id uuid,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  organizer_uuid uuid;
  usher_uuid uuid;
  event_uuid uuid;
begin
  select organizer_id, usher_id, event_id
  into organizer_uuid, usher_uuid, event_uuid
  from public.usher_assignments
  where id = p_assignment_id and organizer_id = auth.uid() and status = 'active';
  if not found or not public.is_active_account('organizer') then
    raise exception 'active usher assignment not found';
  end if;

  if event_uuid is null then
    select id into event_uuid
    from public.events
    where organizer_id = organizer_uuid
    order by created_at
    limit 1;
  end if;

  update public.usher_assignments
  set status = 'revoked', revoked_at = now()
  where organizer_id = organizer_uuid and usher_id = usher_uuid and status = 'active';

  if event_uuid is not null then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
    values (
      auth.uid(),
      'usher_revoked',
      'event',
      event_uuid,
      jsonb_build_object('usher_id', usher_uuid),
      p_request_id
    );
  end if;
end;
$$;

create or replace function public.update_organizer_kyc_status(
  p_organizer_id uuid,
  p_status text,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_active_account('chief_admin')
     or p_status not in ('rejected', 'suspended') then
    raise exception 'KYC review unavailable for this action';
  end if;

  update public.organizer_payout_accounts
  set kyc_status = p_status
  where organizer_id = p_organizer_id;
  if not found then
    raise exception 'Organizer payout account not found';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    'organizer_kyc_updated',
    'profile',
    p_organizer_id,
    jsonb_build_object('kyc_status', p_status),
    p_request_id
  );
end;
$$;

revoke all on function public.assign_invited_usher(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.assign_invited_usher(uuid, uuid, uuid, text) to service_role;
revoke all on function public.assign_invited_admin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.assign_invited_admin(uuid, uuid, text) to service_role;
revoke all on function public.update_admin_account(uuid, text, text, text) from public, anon;
grant execute on function public.update_admin_account(uuid, text, text, text) to authenticated;
revoke all on function public.resolve_system_notification(uuid, text) from public, anon;
grant execute on function public.resolve_system_notification(uuid, text) to authenticated;
revoke all on function public.revoke_organizer_usher(uuid, text) from public, anon;
grant execute on function public.revoke_organizer_usher(uuid, text) to authenticated;
revoke all on function public.update_organizer_kyc_status(uuid, text, text) from public, anon;
grant execute on function public.update_organizer_kyc_status(uuid, text, text) to authenticated;

drop function public.record_api_audit(text, text, uuid, jsonb, text);
