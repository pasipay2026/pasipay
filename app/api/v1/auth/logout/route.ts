import { createClient } from "@/lib/supabase/server";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "auth-logout", 30, 60);
  if (limited) return limited;
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    return apiError("LOGOUT_FAILED", "Could not end the session.", 500);
  }

  return apiSuccess({ success: true });
}
