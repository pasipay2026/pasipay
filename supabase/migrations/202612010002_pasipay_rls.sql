create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role::text
  from public.profiles
  where id = auth.uid();
$$;

create or replace function public.is_platform_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('admin', 'chief_admin')
      and status = 'active'
  );
$$;

create or replace function public.is_active_account(required_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role::text = required_role
      and status = 'active'
  );
$$;

create or replace function public.owns_event(event_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.events e
    join public.profiles p on p.id = auth.uid()
    where e.id = event_uuid
      and e.organizer_id = auth.uid()
      and p.role = 'organizer'
      and p.status = 'active'
  );
$$;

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
      and ua.event_id = event_uuid
      and ua.status = 'active'
      and p.role = 'usher'
      and p.status = 'active'
  );
$$;

-- Profiles
create policy profiles_select_own on public.profiles
for select to authenticated
using (id = auth.uid());

create policy profiles_select_staff on public.profiles
for select to authenticated
using (public.is_platform_staff());

create policy profiles_update_own on public.profiles
for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy profiles_update_chief_admin on public.profiles
for update to authenticated
using (public.is_active_account('chief_admin'))
with check (public.is_active_account('chief_admin'));

-- Payout accounts
create policy payout_select_owner on public.organizer_payout_accounts
for select to authenticated
using (organizer_id = auth.uid());

create policy payout_select_staff on public.organizer_payout_accounts
for select to authenticated
using (public.is_platform_staff());

create policy payout_insert_owner on public.organizer_payout_accounts
for insert to authenticated
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy payout_update_owner on public.organizer_payout_accounts
for update to authenticated
using (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
)
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy payout_update_chief_admin on public.organizer_payout_accounts
for update to authenticated
using (public.is_active_account('chief_admin'))
with check (public.is_active_account('chief_admin'));

-- Usher assignments
create policy usher_assignments_select_owner on public.usher_assignments
for select to authenticated
using (organizer_id = auth.uid());

create policy usher_assignments_select_usher on public.usher_assignments
for select to authenticated
using (usher_id = auth.uid());

create policy usher_assignments_select_staff on public.usher_assignments
for select to authenticated
using (public.is_platform_staff());

create policy usher_assignments_insert_owner on public.usher_assignments
for insert to authenticated
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy usher_assignments_update_owner on public.usher_assignments
for update to authenticated
using (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
)
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy usher_assignments_delete_owner on public.usher_assignments
for delete to authenticated
using (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

-- Events
create policy events_select_public on public.events
for select to anon, authenticated
using (status = 'active');

create policy events_select_owner on public.events
for select to authenticated
using (organizer_id = auth.uid());

create policy events_select_staff on public.events
for select to authenticated
using (public.is_platform_staff());

create policy events_insert_owner on public.events
for insert to authenticated
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

create policy events_update_owner on public.events
for update to authenticated
using (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
)
with check (
  organizer_id = auth.uid()
  and public.is_active_account('organizer')
);

-- Ticket types
create policy ticket_types_select_public on public.ticket_types
for select to anon, authenticated
using (
  exists (
    select 1
    from public.events e
    where e.id = ticket_types.event_id
      and e.status = 'active'
  )
);

create policy ticket_types_select_owner on public.ticket_types
for select to authenticated
using (public.owns_event(event_id));

create policy ticket_types_select_staff on public.ticket_types
for select to authenticated
using (public.is_platform_staff());

create policy ticket_types_insert_owner on public.ticket_types
for insert to authenticated
with check (
  public.owns_event(event_id)
  and public.is_active_account('organizer')
);

create policy ticket_types_update_owner on public.ticket_types
for update to authenticated
using (
  public.owns_event(event_id)
  and public.is_active_account('organizer')
)
with check (
  public.owns_event(event_id)
  and public.is_active_account('organizer')
);

create policy ticket_types_delete_owner on public.ticket_types
for delete to authenticated
using (
  public.owns_event(event_id)
  and public.is_active_account('organizer')
);

-- Orders, items and payments: guest and webhook mutations stay server-side.
create policy order_items_select_owner on public.order_items
for select to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_items.order_id
      and public.owns_event(o.event_id)
  )
);

create policy order_items_select_staff on public.order_items
for select to authenticated
using (public.is_platform_staff());

create policy payment_select_owner on public.payment_transactions
for select to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = payment_transactions.order_id
      and public.owns_event(o.event_id)
  )
);

create policy payment_select_staff on public.payment_transactions
for select to authenticated
using (public.is_platform_staff());

-- Tickets and check-ins
create policy tickets_select_owner on public.tickets
for select to authenticated
using (public.owns_event(event_id));

create policy tickets_select_staff on public.tickets
for select to authenticated
using (public.is_platform_staff());

create policy tickets_select_usher on public.tickets
for select to authenticated
using (public.assigned_to_event(event_id));

create policy check_ins_select_owner on public.check_ins
for select to authenticated
using (public.owns_event(event_id));

create policy check_ins_select_usher on public.check_ins
for select to authenticated
using (
  usher_id = auth.uid()
  and public.assigned_to_event(event_id)
);

create policy check_ins_select_staff on public.check_ins
for select to authenticated
using (public.is_platform_staff());

-- Replacements, ledger and notifications
create policy replacements_select_owner on public.ticket_replacements
for select to authenticated
using (
  exists (
    select 1
    from public.tickets t
    where t.id = ticket_replacements.old_ticket_id
      and public.owns_event(t.event_id)
  )
);

create policy replacements_select_staff on public.ticket_replacements
for select to authenticated
using (public.is_platform_staff());

create policy ledger_select_owner on public.ledger_entries
for select to authenticated
using (
  (owner_type = 'organizer' and owner_id = auth.uid())
  or (event_id is not null and public.owns_event(event_id))
);

create policy ledger_select_staff on public.ledger_entries
for select to authenticated
using (public.is_platform_staff());

create policy notifications_select_staff on public.system_notifications
for select to authenticated
using (public.is_platform_staff());

create policy notifications_update_staff on public.system_notifications
for update to authenticated
using (public.is_platform_staff())
with check (public.is_platform_staff());

create policy audit_select_staff on public.audit_logs
for select to authenticated
using (public.is_platform_staff());

-- Minimize direct client visibility of sensitive columns and operational data.
revoke all on table public.orders from anon, authenticated;
revoke all on table public.sms_messages from anon, authenticated;
revoke all on table public.payment_transactions from anon, authenticated;
revoke all on table public.ledger_entries from anon, authenticated;
revoke all on table public.audit_logs from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, phone_e164) on public.profiles to authenticated;
grant select, insert, update on public.organizer_payout_accounts to authenticated;
grant select, insert, update, delete on public.usher_assignments to authenticated;
grant select, insert, update on public.events to authenticated;
grant select, insert, update, delete on public.ticket_types to authenticated;
grant select on public.order_items to authenticated;
grant select on public.payment_transactions to authenticated;
grant select on public.tickets to authenticated;
grant select on public.check_ins to authenticated;
grant select on public.ticket_replacements to authenticated;
grant select on public.ledger_entries to authenticated;
grant select, update on public.system_notifications to authenticated;
grant select on public.audit_logs to authenticated;

revoke select (buyer_phone_e164, buyer_name, security_code_hash) on public.orders from anon, authenticated;
revoke select (ticket_code, holder_phone_e164) on public.tickets from anon, authenticated;
revoke select (callback_payload) on public.payment_transactions from anon, authenticated;

-- Append-only financial/audit/check-in protections.
create or replace function public.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'append-only records cannot be changed by public clients';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger ledger_entries_append_only before update or delete on public.ledger_entries
for each row execute function public.prevent_append_only_mutation();
create trigger audit_logs_append_only before update or delete on public.audit_logs
for each row execute function public.prevent_append_only_mutation();
create trigger check_ins_append_only before update or delete on public.check_ins
for each row execute function public.prevent_append_only_mutation();

-- Atomic one-time ticket check. Web callers must be assigned ushers.
create or replace function public.check_ticket(
  p_ticket_code text,
  p_event_id uuid,
  p_channel text,
  p_request_id text default null,
  p_usher_id uuid default null
)
returns table (
  ticket_id uuid,
  event_id uuid,
  ticket_type_name text,
  result text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  resolved_usher uuid;
  existing_check record;
begin
  if p_channel not in ('web', 'sms') then
    raise exception 'invalid check channel';
  end if;

  if coalesce(auth.jwt()->>'role', '') = 'service_role' then
    resolved_usher := p_usher_id;
  else
    resolved_usher := auth.uid();
  end if;

  if p_request_id is not null then
    select ci.* into existing_check
    from public.check_ins ci
    where ci.request_id = p_request_id;
    if found then
      select tt.name into ticket_type_name
      from public.tickets tk
      left join public.ticket_types tt on tt.id = tk.ticket_type_id
      where tk.id = existing_check.ticket_id;
      return query
      select existing_check.ticket_id,
             existing_check.event_id,
             ticket_type_name,
             existing_check.result;
      return;
    end if;
  end if;

  if resolved_usher is null
     or not exists (
       select 1
       from public.profiles p
       where p.id = resolved_usher
         and p.role = 'usher'
         and p.status = 'active'
     )
     or not exists (
       select 1
       from public.usher_assignments ua
       where ua.usher_id = resolved_usher
         and ua.event_id = p_event_id
         and ua.status = 'active'
     ) then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'unauthorized', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'unauthorized'::text;
    return;
  end if;

  select tk.*, tt.name as ticket_type_name
  into t
  from public.tickets tk
  join public.ticket_types tt on tt.id = tk.ticket_type_id
  where tk.ticket_code = p_ticket_code
    and tk.event_id = p_event_id
  for update of tk;

  if not found then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (null, p_event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select null::uuid, p_event_id, null::text, 'not_found'::text;
    return;
  end if;

  if t.status = 'used' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (t.id, t.event_id, resolved_usher, p_channel, 'already_used', p_request_id);
    return query select t.id, t.event_id, t.ticket_type_name, 'already_used'::text;
    return;
  end if;

  if t.status <> 'active' then
    insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
    values (t.id, t.event_id, resolved_usher, p_channel, 'not_found', p_request_id);
    return query select t.id, t.event_id, t.ticket_type_name, 'not_found'::text;
    return;
  end if;

  update public.tickets
  set status = 'used', used_at = now(), updated_at = now()
  where id = t.id;

  insert into public.check_ins(ticket_id, event_id, usher_id, channel, result, request_id)
  values (t.id, t.event_id, resolved_usher, p_channel, 'valid', p_request_id);

  return query select t.id, t.event_id, t.ticket_type_name, 'valid'::text;
end;
$$;

revoke execute on function public.check_ticket(text, uuid, text, text, uuid) from public, anon;
grant execute on function public.check_ticket(text, uuid, text, text, uuid) to authenticated, service_role;
