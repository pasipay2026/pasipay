alter table public.usher_assignments
alter column event_id drop not null;

create unique index usher_assignments_one_organizer_scope
on public.usher_assignments (organizer_id, usher_id)
where event_id is null and status = 'active';

create or replace function public.assigned_to_event(event_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.usher_assignments ua
    join public.profiles p on p.id = auth.uid()
    where ua.usher_id = auth.uid()
      and (ua.event_id = event_uuid or ua.event_id is null)
      and ua.status = 'active'
      and p.role = 'usher'
      and p.status = 'active'
  );
$$;

create or replace function public.validate_usher_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  usher_role public.user_role;
  event_organizer uuid;
begin
  select role into usher_role from public.profiles where id = new.usher_id;
  if new.event_id is not null then
    select organizer_id into event_organizer from public.events where id = new.event_id;
    if event_organizer is distinct from new.organizer_id then
      raise exception 'usher assignment organizer must own the event';
    end if;
  end if;
  if usher_role <> 'usher' then
    raise exception 'assigned user must have the usher role';
  end if;
  return new;
end;
$$;

create or replace function public.expand_organizer_usher_scope()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.event_id is null and new.status = 'active' then
    insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
    select new.organizer_id, new.usher_id, e.id, 'active'
    from public.events e
    where e.organizer_id = new.organizer_id
    on conflict (usher_id, event_id) do update
      set status = 'active', revoked_at = null;
  end if;
  return new;
end;
$$;

create trigger usher_assignments_expand_scope
after insert or update of status on public.usher_assignments
for each row execute function public.expand_organizer_usher_scope();

create or replace function public.expand_usher_scope_for_new_event()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
  select ua.organizer_id, ua.usher_id, new.id, 'active'
  from public.usher_assignments ua
  where ua.organizer_id = new.organizer_id
    and ua.event_id is null
    and ua.status = 'active'
  on conflict (usher_id, event_id) do update
    set status = 'active', revoked_at = null;
  return new;
end;
$$;

create trigger events_expand_usher_scope
after insert on public.events
for each row execute function public.expand_usher_scope_for_new_event();

insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
select distinct organizer_id, usher_id, null::uuid, 'active'
from public.usher_assignments
where status = 'active'
on conflict (organizer_id, usher_id)
where event_id is null and status = 'active'
do nothing;

drop policy if exists events_select_assigned_usher on public.events;
create policy events_select_assigned_usher on public.events
for select to authenticated
using (public.assigned_to_event(id));

grant update (role, status) on public.profiles to authenticated;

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

  if p_action = 'admin_account_updated' and actor_role <> 'chief_admin' then
    raise exception 'only the Chief Admin may audit admin account changes';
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
  elsif p_action = 'admin_account_updated' then
    null;
  else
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

revoke all on function public.record_api_audit(text, text, uuid, jsonb, text) from public, anon;
grant execute on function public.record_api_audit(text, text, uuid, jsonb, text) to authenticated;
