alter function public.create_event_draft_idempotent(
  text,
  text,
  text,
  timestamptz,
  jsonb,
  text,
  text
)
set search_path = public, extensions;
