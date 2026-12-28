create or replace function public.attach_order_to_attendee(
  p_order_id uuid,
  p_attendee_id uuid
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     or not exists (
       select 1
       from public.profiles
       where id = p_attendee_id
         and role in ('attendee', 'organizer', 'usher', 'admin', 'chief_admin')
         and status = 'active'
     ) then
    raise exception 'service role and active ticket buyer required';
  end if;

  update public.orders
  set attendee_id = p_attendee_id
  where id = p_order_id
    and (attendee_id is null or attendee_id = p_attendee_id);

  if not found then
    raise exception 'order could not be linked to this ticket buyer';
  end if;
end;
$$;

alter function public.attach_order_to_attendee(uuid, uuid) owner to postgres;
revoke all on function public.attach_order_to_attendee(uuid, uuid) from public;
grant all on function public.attach_order_to_attendee(uuid, uuid) to service_role;
