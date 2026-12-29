CREATE TABLE public.site_contact_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  support_email text NOT NULL DEFAULT 'pasipay2026@gmail.com',
  whatsapp_phone text NOT NULL DEFAULT '0786454809',
  instagram_url text,
  x_url text,
  tiktok_url text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT site_contact_settings_email_check
    CHECK (support_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT site_contact_settings_whatsapp_check
    CHECK (whatsapp_phone ~ '^(0[0-9]{9}|\+?256[0-9]{9})$'),
  CONSTRAINT site_contact_settings_instagram_check
    CHECK (instagram_url IS NULL OR instagram_url ~* '^https://(www\.)?instagram\.com(/|$)'),
  CONSTRAINT site_contact_settings_x_check
    CHECK (x_url IS NULL OR x_url ~* '^https://(www\.)?(x\.com|twitter\.com)(/|$)'),
  CONSTRAINT site_contact_settings_tiktok_check
    CHECK (tiktok_url IS NULL OR tiktok_url ~* '^https://(www\.|m\.)?tiktok\.com(/|$)')
);

INSERT INTO public.site_contact_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.set_site_contact_settings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_site_contact_settings_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER site_contact_settings_updated_at
BEFORE UPDATE ON public.site_contact_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_site_contact_settings_updated_at();

ALTER TABLE public.site_contact_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY site_contact_settings_public_read
  ON public.site_contact_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY site_contact_settings_staff_update
  ON public.site_contact_settings
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_account('admin')
    OR public.is_active_account('chief_admin')
  )
  WITH CHECK (
    public.is_active_account('admin')
    OR public.is_active_account('chief_admin')
  );

REVOKE ALL ON public.site_contact_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, support_email, whatsapp_phone, instagram_url, x_url, tiktok_url)
  ON public.site_contact_settings TO anon, authenticated;
GRANT UPDATE (support_email, whatsapp_phone, instagram_url, x_url, tiktok_url)
  ON public.site_contact_settings TO authenticated;
