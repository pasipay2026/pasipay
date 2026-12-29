import { apiError, apiSuccess, readJsonObject, requireUser } from "@/lib/api/v1";
import { parseSiteContactFields } from "@/lib/site-contacts";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const publicContactColumns = "support_email, whatsapp_phone, instagram_url, x_url, tiktok_url";

export async function GET() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_contact_settings")
    .select(publicContactColumns)
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    console.error("Could not load public site contact settings.", error);
    return apiError("SITE_CONTACTS_UNAVAILABLE", "Contact details are temporarily unavailable.", 503);
  }
  return apiSuccess(data);
}

export async function PATCH(request: Request) {
  const auth = await requireUser(["admin", "chief_admin"]);
  if (!auth.ok) return auth.response;

  const body = await readJsonObject(request);
  if (!body.ok) {
    return apiError("INVALID_SITE_CONTACTS", "Provide valid contact settings.", 400);
  }

  const parsed = parseSiteContactFields(body.value);
  if (!parsed.ok) {
    return apiError("INVALID_SITE_CONTACTS", parsed.message, 400);
  }

  const { data, error } = await auth.context.supabase
    .from("site_contact_settings")
    .update(parsed.value)
    .eq("id", 1)
    .select(publicContactColumns)
    .maybeSingle();

  if (error || !data) {
    console.error("Could not update public site contact settings.", error);
    return apiError("SITE_CONTACT_UPDATE_FAILED", "Contact details could not be saved. Check the database migration and try again.", 503);
  }
  return apiSuccess(data);
}
