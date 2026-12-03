-- Development-only fixture data. Run only against local/test databases.
-- These are fictitious PasiPay accounts and example domains; no real credentials or KYC data.

create extension if not exists pgcrypto;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-4000-8000-000000000001',
    'authenticated',
    'authenticated',
    'dev-organizer@example.test',
    crypt('DevOrganizer123!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Development Organizer","phone_e164":"+256700000001"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-4000-8000-000000000002',
    'authenticated',
    'authenticated',
    'dev-usher@example.test',
    crypt('DevUsher123!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Development Usher","phone_e164":"+256700000002"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-4000-8000-000000000003',
    'authenticated',
    'authenticated',
    'dev-admin@example.test',
    crypt('DevAdmin123!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Development Admin","phone_e164":"+256700000003"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-4000-8000-000000000004',
    'authenticated',
    'authenticated',
    'dev-chief@example.test',
    crypt('DevChief123!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Development Chief Admin","phone_e164":"+256700000004"}',
    now(),
    now()
  )
on conflict (id) do nothing;

insert into auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
) values
  (
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '{"sub":"10000000-0000-4000-8000-000000000001","email":"dev-organizer@example.test"}',
    'email',
    '10000000-0000-4000-8000-000000000001',
    now(),
    now(),
    now()
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    '{"sub":"10000000-0000-4000-8000-000000000002","email":"dev-usher@example.test"}',
    'email',
    '10000000-0000-4000-8000-000000000002',
    now(),
    now(),
    now()
  ),
  (
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000003',
    '{"sub":"10000000-0000-4000-8000-000000000003","email":"dev-admin@example.test"}',
    'email',
    '10000000-0000-4000-8000-000000000003',
    now(),
    now(),
    now()
  ),
  (
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000004',
    '{"sub":"10000000-0000-4000-8000-000000000004","email":"dev-chief@example.test"}',
    'email',
    '10000000-0000-4000-8000-000000000004',
    now(),
    now(),
    now()
  )
on conflict (provider, provider_id) do nothing;

update public.profiles
set role = 'usher'
where id = '10000000-0000-4000-8000-000000000002';

update public.profiles
set role = 'admin'
where id = '10000000-0000-4000-8000-000000000003';

update public.profiles
set role = 'chief_admin'
where id = '10000000-0000-4000-8000-000000000004';

insert into public.events (
  id,
  organizer_id,
  name,
  description,
  venue,
  starts_at,
  ends_at,
  keyword,
  status,
  currency
) values (
  '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'Development Showcase',
  'Fictitious local development event.',
  'Example Venue',
  now() + interval '14 days',
  now() + interval '14 days 4 hours',
  'DEVSHOW',
  'draft',
  'UGX'
) on conflict (id) do nothing;

insert into public.ticket_types (
  id,
  event_id,
  name,
  description,
  price_ugx,
  capacity,
  status
) values (
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  'General Entry',
  'Fictitious development ticket.',
  25000,
  100,
  'active'
) on conflict (event_id, name) do nothing;
