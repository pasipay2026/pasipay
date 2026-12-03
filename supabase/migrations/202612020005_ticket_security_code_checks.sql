create table public.security_code_attempts (
  order_id uuid primary key references public.orders(id) on delete cascade,
  window_started_at timestamptz not null,
  attempt_count integer not null check (attempt_count > 0),
  updated_at timestamptz not null default now()
);

alter table public.security_code_attempts enable row level security;
revoke all on public.security_code_attempts from public, anon, authenticated;
create index security_code_attempts_updated_idx
on public.security_code_attempts(updated_at);

create or replace function public.check_ticket_with_code(
  p_ticket_code text,
  p_event_id uuid,
  p_security_code text
)
returns table (
  ticket_id uuid,
  event_id uuid,
  ticket_type_name text,
  result text,
  security_code_matches boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  ticket_order_id uuid;
  stored_code_hash text;
  attempt_total integer;
  check_request_id text := gen_random_uuid()::text;
begin
  if p_security_code !~ '^[0-9]{6}$' then
    raise exception 'security code must contain six digits';
  end if;

  if auth.uid() is null
     or not exists (
       select 1 from public.profiles
       where id = auth.uid() and role = 'usher' and status = 'active'
     )
     or not exists (
       select 1 from public.usher_assignments ua
       where ua.usher_id = auth.uid()
         and ua.event_id = p_event_id
         and ua.status = 'active'
     ) then
    return query
    select c.ticket_id, c.event_id, c.ticket_type_name, c.result, false
    from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) c;
    return;
  end if;

  select t.order_id, o.security_code_hash
  into ticket_order_id, stored_code_hash
  from public.tickets t
  join public.orders o on o.id = t.order_id
  where t.ticket_code = p_ticket_code
    and t.event_id = p_event_id
  for update of t;

  if not found then
    return query
    select c.ticket_id, c.event_id, c.ticket_type_name, c.result, false
    from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) c;
    return;
  end if;

  delete from public.security_code_attempts
  where updated_at < clock_timestamp() - interval '15 minutes';

  insert into public.security_code_attempts (order_id, window_started_at, attempt_count)
  values (ticket_order_id, clock_timestamp(), 1)
  on conflict (order_id) do update
  set window_started_at = case
        when public.security_code_attempts.window_started_at <= clock_timestamp() - interval '15 minutes'
        then clock_timestamp()
        else public.security_code_attempts.window_started_at
      end,
      attempt_count = case
        when public.security_code_attempts.window_started_at <= clock_timestamp() - interval '15 minutes'
        then 1
        else public.security_code_attempts.attempt_count + 1
      end,
      updated_at = clock_timestamp()
  returning attempt_count into attempt_total;

  if attempt_total > 5 then
    return query select null::uuid, p_event_id, null::text, 'security_code_locked'::text, false;
    return;
  end if;

  if stored_code_hash is null
     or stored_code_hash !~ '^\$2[aby]\$'
     or crypt(p_security_code, stored_code_hash) <> stored_code_hash then
    return query select null::uuid, p_event_id, null::text, 'security_code_mismatch'::text, false;
    return;
  end if;

  return query
  select c.ticket_id, c.event_id, c.ticket_type_name, c.result, true
  from public.check_ticket(p_ticket_code, p_event_id, 'web', check_request_id, null) c;
end;
$$;

revoke all on function public.check_ticket(text, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.check_ticket(text, uuid, text, text, uuid) to service_role;
revoke all on function public.check_ticket_with_code(text, uuid, text) from public, anon;
grant execute on function public.check_ticket_with_code(text, uuid, text) to authenticated;
