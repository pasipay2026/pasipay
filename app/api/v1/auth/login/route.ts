import { getRedirectPathForRole, getSafeRedirectPathForRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "auth-login", 10, 900);
  if (limited) return limited;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (!body || typeof body !== "object") {
    return apiError("INVALID_CREDENTIALS", "Email and password are required.", 400);
  }

  const credentials = body as { email?: unknown; password?: unknown; next?: unknown };
  if (typeof credentials.email !== "string" || typeof credentials.password !== "string") {
    return apiError("INVALID_CREDENTIALS", "Email and password are required.", 400);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: credentials.email.trim(),
    password: credentials.password,
  });

  if (error || !data.user?.email) {
    return apiError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, phone_e164, role, status, must_change_password")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    await supabase.auth.signOut();
    return apiError("PROFILE_UNAVAILABLE", "Your account profile is unavailable. Contact support.", 503);
  }

  if (profile.status !== "active") {
    await supabase.auth.signOut();
    return apiError("ACCOUNT_INACTIVE", "This account is not active. Contact support.", 403);
  }

  const user = {
    id: profile.id,
    name: profile.full_name,
    email: data.user.email,
    phone: profile.phone_e164,
    role: profile.role,
    mustChangePassword: profile.must_change_password,
  };
  return apiSuccess({
    user,
    message: "This account was already registered; you are now signed in.",
    redirectTo: user.mustChangePassword
      ? "/auth/change-password"
      : getSafeRedirectPathForRole(user.role, credentials.next),
  });
}
