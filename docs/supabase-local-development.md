# Local Supabase development

## Requirements

- Docker Desktop running
- Node.js and npm

## Start the local stack

1. Copy `.env.example` to `.env.local`. Keep `.env.local` private and untracked.
2. Run `npm run supabase:start`.
3. Run `npm run supabase:status` and copy the local API URL, `anon` key, and `service_role` key into `.env.local` as `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key is server-only and is required for durable API rate limits and invitation creation; never expose or commit it.
4. Set `PAYOUT_ENCRYPTION_KEY` in `.env.local` to a Base64-encoded 32-byte random key. In PowerShell, generate one with:
   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   [Convert]::ToBase64String($bytes)
   $rng.Dispose()
   ```
   Keep the key stable and private; replacing it makes previously encrypted payout details unreadable.
5. Set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for invitation redirects.
6. Run `npm run supabase:reset` to apply migrations and load the development-only seed.
7. In another terminal, run `npm run dev`.

The local Supabase Studio is available at `http://127.0.0.1:54323`. Local Auth confirmation is disabled for development, so new email/password accounts can sign in immediately. The local email testing server is available at `http://127.0.0.1:54324`.

`supabase:reset` destroys and recreates the local Supabase database. Never point it at a production or shared database. The seed contains fictitious local-only users and must never be applied to a hosted project.

## Migrations

Create future migrations with `npx supabase migration new descriptive_name`, edit the generated SQL, and run `npm run supabase:reset` to validate it against a fresh local database. Do not edit an already-applied shared/hosted migration; create a new migration instead.

The public event catalog is exposed through the `public.public_events` view. It lists only active events whose Organizer profile is active and whose KYC-verified payout account has an encrypted payout destination. Public pages use this limited view rather than reading Organizer payout records directly.

The versioned API contract and provider-dependent disabled routes are documented in [api-v1.md](./api-v1.md).

## Hosted projects

Configure hosted Auth URL allowlists and email confirmation in the Supabase Dashboard for each environment. Use the hosted project URL and publishable key in deployment environment variables. Do not use a service-role key in browser code or commit credentials.

For each Cloudflare Worker environment, configure `SUPABASE_SERVICE_ROLE_KEY` as a Worker secret (not a `vars` entry). Wrangler prompts for the secret value:

```powershell
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config wrangler.jsonc
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config wrangler.staging.jsonc
```

Login and signup fail closed with HTTP 503 when this secret is missing or the deployed database does not have the `consume_api_rate_limit` function. Confirm the secret is set for the Worker receiving requests and that the Supabase schema migration has been applied.

For a **new, empty hosted project**, either link this repository with `npx supabase link --project-ref <project-ref>` and run `npx supabase db push --remote`, or run the complete `supabase/migrations/202612260001_pasi_pay_fresh_schema.sql` file in the Supabase SQL Editor. Neither method loads `seed.sql`; do not pass `--include-seed`. This baseline is only for fresh projects and must not replace migration history on an existing database.

If you apply the baseline through the SQL Editor and later want to use `db push`, first link the project and record the migration as applied with `npx supabase migration repair --status applied --remote <project-ref> 202612260001`. Otherwise, `db push` will try to apply the baseline again.

The initial Chief Admin account is not created by public signup or by the development seed. Create its Auth account through a trusted administrative channel, replace the email placeholder in `supabase/bootstrap_chief_admin.sql`, then run that script exactly once in the trusted SQL Editor. Do not expose this script through an app route or run it against an unapproved account.
