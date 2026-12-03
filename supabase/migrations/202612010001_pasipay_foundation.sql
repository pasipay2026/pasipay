create extension if not exists pgcrypto;

create type public.user_role as enum ('organizer', 'usher', 'admin', 'chief_admin');
create type public.profile_status as enum ('active', 'suspended', 'locked');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone_e164 text unique,
  role public.user_role not null default 'organizer',
  status public.profile_status not null default 'active',
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone_e164, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'PasiPay User'),
    nullif(trim(new.raw_user_meta_data->>'phone_e164'), ''),
    'organizer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.protect_profile_changes()
returns trigger
language plpgsql
set search_path = public
as $$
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
     ) then
    raise exception 'privileged profile fields require Chief Admin or service-role access';
  end if;
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger profiles_protect_changes before update on public.profiles
for each row execute function public.protect_profile_changes();

create table public.organizer_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null unique references public.profiles(id) on delete restrict,
  legal_entity_type text not null check (legal_entity_type in ('individual', 'registered_business')),
  legal_name text not null,
  nin_or_reg_number text not null,
  ura_tin text,
  kyc_status text not null default 'pending'
    check (kyc_status in ('pending', 'verified', 'rejected', 'suspended')),
  flutterwave_subaccount_id text unique,
  payout_bank_code text not null,
  payout_account_masked text not null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kyc_status <> 'verified' or (flutterwave_subaccount_id is not null and verified_at is not null))
);

create trigger payout_accounts_updated_at before update on public.organizer_payout_accounts
for each row execute function public.set_updated_at();

create or replace function public.protect_payout_account_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role'
     and not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'chief_admin'
         and p.status = 'active'
     ) then
    new.kyc_status = 'pending';
    new.flutterwave_subaccount_id = null;
    new.verified_at = null;
  end if;
  return new;
end;
$$;

create trigger payout_accounts_protect_insert before insert on public.organizer_payout_accounts
for each row execute function public.protect_payout_account_insert();

create or replace function public.protect_payout_account_changes()
returns trigger
language plpgsql
set search_path = public
as $$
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
       old.kyc_status is distinct from new.kyc_status
       or old.flutterwave_subaccount_id is distinct from new.flutterwave_subaccount_id
       or old.verified_at is distinct from new.verified_at
     ) then
    raise exception 'payout verification fields require Chief Admin or service-role access';
  end if;
  return new;
end;
$$;

create trigger payout_accounts_protect_changes before update on public.organizer_payout_accounts
for each row execute function public.protect_payout_account_changes();

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  description text,
  venue text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  keyword text unique,
  status text not null default 'draft'
    check (status in ('draft', 'active', 'suspended', 'completed', 'cancelled')),
  currency char(3) not null default 'UGX',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  activated_at timestamptz,
  check (ends_at is null or ends_at >= starts_at)
);

create trigger events_updated_at before update on public.events
for each row execute function public.set_updated_at();

create or replace function public.protect_event_activation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  payout record;
begin
  if new.status = 'active'
     and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    select * into payout
    from public.organizer_payout_accounts
    where organizer_id = new.organizer_id;

    if payout is null
       or payout.kyc_status <> 'verified'
       or payout.flutterwave_subaccount_id is null then
      raise exception 'live event activation requires verified KYC and a Flutterwave subaccount';
    end if;
    new.activated_at = coalesce(new.activated_at, now());
  end if;
  return new;
end;
$$;

create trigger events_protect_activation before insert or update on public.events
for each row execute function public.protect_event_activation();

create table public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null,
  description text,
  price_ugx bigint not null check (price_ugx >= 0),
  capacity integer not null check (capacity >= 0),
  status text not null default 'active' check (status in ('active', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, name)
);

create trigger ticket_types_updated_at before update on public.ticket_types
for each row execute function public.set_updated_at();

create or replace function public.protect_sold_ticket_type_changes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.ticket_type_id = old.id
      and o.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
  ) and (
    old.name is distinct from new.name
    or old.description is distinct from new.description
    or old.price_ugx is distinct from new.price_ugx
    or old.capacity is distinct from new.capacity
    or old.event_id is distinct from new.event_id
  ) then
    raise exception 'sold ticket type history cannot be changed';
  end if;
  return new;
end;
$$;

create or replace function public.prevent_sold_ticket_type_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.ticket_type_id = old.id
      and o.status in ('paid', 'disputed', 'partially_refunded', 'refunded')
  ) then
    raise exception 'sold ticket type history cannot be deleted';
  end if;
  return old;
end;
$$;

create table public.usher_assignments (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete restrict,
  usher_id uuid not null references public.profiles(id) on delete restrict,
  event_id uuid not null references public.events(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (usher_id, event_id)
);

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
  select organizer_id into event_organizer from public.events where id = new.event_id;
  if usher_role <> 'usher' then
    raise exception 'assigned user must have the usher role';
  end if;
  if event_organizer <> new.organizer_id then
    raise exception 'usher assignment organizer must own the event';
  end if;
  return new;
end;
$$;

create trigger usher_assignments_validate before insert or update on public.usher_assignments
for each row execute function public.validate_usher_assignment();

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  event_id uuid not null references public.events(id) on delete restrict,
  buyer_phone_e164 text not null,
  buyer_name text,
  security_code_hash text not null,
  status text not null check (status in ('pending', 'paid', 'failed', 'expired', 'disputed', 'partially_refunded', 'refunded')),
  subtotal_ugx bigint not null check (subtotal_ugx >= 0),
  platform_fee_ugx bigint not null check (platform_fee_ugx >= 0),
  organizer_share_ugx bigint not null check (organizer_share_ugx >= 0),
  provider_fee_ugx bigint not null default 0 check (provider_fee_ugx >= 0),
  total_paid_ugx bigint not null check (total_paid_ugx >= 0),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger orders_updated_at before update on public.orders
for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  ticket_type_id uuid not null references public.ticket_types(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price_ugx bigint not null check (unit_price_ugx >= 0),
  line_total_ugx bigint not null check (line_total_ugx >= 0),
  check (line_total_ugx = unit_price_ugx * quantity)
);

create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null default 'flutterwave',
  provider_transaction_id text unique,
  provider_reference text unique,
  flutterwave_subaccount_id text,
  amount_ugx bigint not null check (amount_ugx >= 0),
  status text not null
    check (status in ('initiated', 'pending', 'succeeded', 'failed', 'disputed', 'reversed', 'refunded')),
  settlement_status text not null default 'pending_t1'
    check (settlement_status in ('pending_t1', 'settled_split', 'failed_transfer', 'held_dispute')),
  callback_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create trigger payment_transactions_updated_at before update on public.payment_transactions
for each row execute function public.set_updated_at();

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  event_id uuid not null references public.events(id) on delete restrict,
  ticket_type_id uuid not null references public.ticket_types(id) on delete restrict,
  holder_phone_e164 text not null,
  status text not null default 'active'
    check (status in ('active', 'used', 'replaced', 'refunded', 'cancelled')),
  replaced_by_ticket_id uuid references public.tickets(id),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger tickets_updated_at before update on public.tickets
for each row execute function public.set_updated_at();

create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid references public.tickets(id) on delete restrict,
  event_id uuid not null references public.events(id) on delete restrict,
  usher_id uuid references public.profiles(id) on delete restrict,
  channel text not null check (channel in ('web', 'sms')),
  result text not null
    check (result in ('valid', 'already_used', 'not_found', 'unauthorized', 'system_error')),
  request_id text unique,
  created_at timestamptz not null default now()
);

create table public.ticket_replacements (
  id uuid primary key default gen_random_uuid(),
  old_ticket_id uuid not null references public.tickets(id) on delete restrict,
  new_ticket_id uuid unique references public.tickets(id),
  requested_phone_e164 text not null,
  fee_ugx bigint not null check (fee_ugx >= 0),
  payment_transaction_id uuid references public.payment_transactions(id),
  status text not null
    check (status in ('requested', 'fee_pending', 'completed', 'rejected', 'failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create unique index ticket_replacements_one_completed_per_old
on public.ticket_replacements (old_ticket_id)
where status = 'completed';

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  owner_type text not null check (owner_type in ('organizer', 'platform')),
  owner_id uuid references public.profiles(id) on delete restrict,
  entry_type text not null
    check (entry_type in (
      'sale_split_credit',
      'agency_commission',
      'provider_fee',
      'dispute_debit',
      'refund_debit',
      'offset_adjustment'
    )),
  amount_ugx bigint not null,
  reference_type text not null,
  reference_id uuid not null,
  created_at timestamptz not null default now()
);

create table public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  provider_message_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  phone_e164 text not null,
  message_type text not null,
  related_order_id uuid references public.orders(id) on delete restrict,
  related_ticket_id uuid references public.tickets(id) on delete restrict,
  status text not null,
  failure_code text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

create table public.system_notifications (
  id uuid primary key default gen_random_uuid(),
  severity text not null,
  category text not null,
  event_id uuid references public.events(id) on delete restrict,
  dedupe_key text unique,
  message text not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  request_id text
);

create trigger ticket_types_protect_sold before update on public.ticket_types
for each row execute function public.protect_sold_ticket_type_changes();
create trigger ticket_types_prevent_sold_delete before delete on public.ticket_types
for each row execute function public.prevent_sold_ticket_type_delete();

create index profiles_role_status_idx on public.profiles(role, status);
create index payout_organizer_status_idx on public.organizer_payout_accounts(organizer_id, kyc_status);
create index usher_assignment_scope_idx on public.usher_assignments(usher_id, event_id, status);
create index events_organizer_status_idx on public.events(organizer_id, status);
create index events_active_starts_idx on public.events(status, starts_at);
create index ticket_types_event_status_idx on public.ticket_types(event_id, status);
create index orders_event_status_idx on public.orders(event_id, status);
create index orders_reference_idx on public.orders(order_reference);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_ticket_type_idx on public.order_items(ticket_type_id);
create index payment_transactions_order_status_idx on public.payment_transactions(order_id, status);
create index payment_transactions_provider_status_idx on public.payment_transactions(provider_transaction_id, status);
create index tickets_event_status_idx on public.tickets(event_id, status);
create index tickets_order_idx on public.tickets(order_id);
create index check_ins_event_created_idx on public.check_ins(event_id, created_at desc);
create index check_ins_ticket_idx on public.check_ins(ticket_id);
create index ledger_event_created_idx on public.ledger_entries(event_id, created_at desc);
create index ledger_owner_created_idx on public.ledger_entries(owner_type, owner_id, created_at desc);
create index sms_phone_created_idx on public.sms_messages(phone_e164, created_at desc);
create index audit_actor_created_idx on public.audit_logs(actor_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.organizer_payout_accounts enable row level security;
alter table public.usher_assignments enable row level security;
alter table public.events enable row level security;
alter table public.ticket_types enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.tickets enable row level security;
alter table public.check_ins enable row level security;
alter table public.ticket_replacements enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.sms_messages enable row level security;
alter table public.system_notifications enable row level security;
alter table public.audit_logs enable row level security;
