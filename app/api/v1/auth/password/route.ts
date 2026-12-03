import { createClient } from "@/lib/supabase/server";
import { getRedirectPathForRole } from "@/lib/auth";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (!body || typeof body !== "object" || !("password" in body) || typeof body.password !== "string") {
    return apiError("INVALID_PASSWORD", "Enter a new password.", 400);
  }
  if (body.password.length < 10) {
    return apiError("INVALID_PASSWORD", "Use a password with at least 10 characters.", 400);
  }

  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return apiError("UNAUTHENTICATED", "Sign in again before changing your password.", 401);
  }
  const limited = await enforceRateLimit(request, "auth-password-change", 10, 3600, userData.user.id);
  if (limited) return limited;

  const { error: passwordError } = await supabase.auth.updateUser({ password: body.password });
  if (passwordError) {
    return apiError("PASSWORD_CHANGE_FAILED", "The password could not be updated. Try again.", 400);
  }

  const { error: profileError } = await supabase.rpc("complete_password_change");
  if (profileError) {
    return apiError("ACCOUNT_SETUP_INCOMPLETE", "The password changed, but account setup could not be completed. Contact support.", 500);
  }

  const { data: profile, error: roleError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .single();

  if (roleError || !profile) {
    return apiError("ACCOUNT_SETUP_INCOMPLETE", "The password changed, but account setup could not be completed. Contact support.", 500);
  }

  return apiSuccess({ success: true, redirectTo: getRedirectPathForRole(profile.role) });
}
