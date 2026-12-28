drop trigger if exists usher_assignments_expand_scope on public.usher_assignments;
drop trigger if exists events_expand_usher_scope on public.events;

update public.usher_assignments assignment
set status = 'revoked',
    revoked_at = now()
from public.events event
where assignment.event_id = event.id
  and assignment.status = 'active'
  and (
    event.status <> 'active'
    or coalesce(event.ends_at, event.starts_at + interval '12 hours') <= now()
  );

create or replace function public.assigned_to_event(event_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
    from public.usher_assignments assignment
    join public.profiles usher on usher.id = auth.uid()
    where assignment.usher_id = auth.uid()
      and assignment.event_id = event_uuid
      and assignment.status = 'active'
      and usher.role = 'usher'
      and usher.status = 'active'
  );
$$;

create or replace function public.validate_usher_assignment()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  usher_role public.user_role;
  event_organizer uuid;
  event_status text;
  event_starts_at timestamptz;
  event_ends_at timestamptz;
begin
  select role into usher_role
  from public.profiles
  where id = new.usher_id;

  if new.event_id is not null then
    select organizer_id, status, starts_at, ends_at
    into event_organizer, event_status, event_starts_at, event_ends_at
    from public.events
    where id = new.event_id;

    if event_organizer is distinct from new.organizer_id then
      raise exception 'usher assignment organizer must own the event';
    end if;

    if new.status = 'active'
       and (
         event_status <> 'active'
         or coalesce(event_ends_at, event_starts_at + interval '12 hours') <= now()
       ) then
      raise exception 'ushers can only be assigned to active events';
    end if;
  end if;

  if usher_role <> 'usher' then
    raise exception 'assigned user must have the usher role';
  end if;
  return new;
end;
$$;

drop function if exists public.set_organizer_usher_access(uuid, text, text);
drop function if exists public.set_organizer_usher_access(uuid, text, uuid[], text);

create function public.set_organizer_usher_access(
  p_assignment_id uuid,
  p_status text,
  p_event_ids uuid[],
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  assignment_record public.usher_assignments%rowtype;
  selected_event_id uuid;
begin
  if p_status not in ('active', 'revoked')
     or not public.is_active_account('organizer')
     or p_request_id is null
     or length(p_request_id) < 8 then
    raise exception 'active Organizer and valid access status required';
  end if;

  select *
  into assignment_record
  from public.usher_assignments
  where id = p_assignment_id
    and organizer_id = auth.uid()
    and event_id is null
  for update;

  if not found then
    raise exception 'Organizer Usher request not found';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = assignment_record.usher_id
      and role = 'usher'
      and status = 'active'
  ) then
    raise exception 'Usher account is not active';
  end if;

  if p_status = 'active' then
    if coalesce(cardinality(p_event_ids), 0) = 0 then
      raise exception 'select at least one active event';
    end if;

    foreach selected_event_id in array p_event_ids loop
      if not exists (
        select 1
        from public.events event
        where event.id = selected_event_id
          and event.organizer_id = auth.uid()
          and event.status = 'active'
          and coalesce(event.ends_at, event.starts_at + interval '12 hours') > now()
      ) then
        raise exception 'Ushers can only be assigned to active events';
      end if;
    end loop;

    update public.usher_assignments
    set status = 'revoked',
        revoked_at = now()
    where organizer_id = auth.uid()
      and usher_id = assignment_record.usher_id
      and event_id is not null
      and status = 'active'
      and not (event_id = any(p_event_ids));

    update public.usher_assignments
    set status = 'active',
        revoked_at = null
    where id = p_assignment_id;

    foreach selected_event_id in array p_event_ids loop
      insert into public.usher_assignments (organizer_id, usher_id, event_id, status)
      values (auth.uid(), assignment_record.usher_id, selected_event_id, 'active')
      on conflict (usher_id, event_id) do update
        set organizer_id = excluded.organizer_id,
            status = 'active',
            revoked_at = null;
    end loop;
  else
    update public.usher_assignments
    set status = 'revoked',
        revoked_at = now()
    where id = p_assignment_id;

    update public.usher_assignments
    set status = 'revoked',
        revoked_at = now()
    where organizer_id = auth.uid()
      and usher_id = assignment_record.usher_id
      and event_id is not null
      and status = 'active';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata, request_id)
  values (
    auth.uid(),
    case when p_status = 'active' then 'usher_access_activated' else 'usher_access_deactivated' end,
    'usher_assignment',
    p_assignment_id,
    jsonb_build_object(
      'usher_id', assignment_record.usher_id,
      'status', p_status,
      'event_ids', case when p_status = 'active' then to_jsonb(p_event_ids) else '[]'::jsonb end
    ),
    p_request_id
  );
end;
$$;

alter function public.set_organizer_usher_access(uuid, text, uuid[], text) owner to postgres;
revoke all on function public.set_organizer_usher_access(uuid, text, uuid[], text) from public;
grant execute on function public.set_organizer_usher_access(uuid, text, uuid[], text) to authenticated, service_role;
