import { createClient } from "@/lib/supabase/server";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "auth-password-reset", 3, 3600);
  if (limited) return limited;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (!body || typeof body !== "object" || !("email" in body) || typeof body.email !== "string") {
    return apiError("INVALID_EMAIL", "Enter the email address for your account.", 400);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(body.email.trim(), {
    redirectTo: new URL("/auth/callback?next=/auth/change-password", request.url).toString(),
  });

  if (error) {
    return apiError("PASSWORD_RESET_UNAVAILABLE", "The reset request could not be completed. Try again shortly.", 503);
  }

  return apiSuccess({
    success: true,
    message: "If an account exists for that email, a password reset link will be sent.",
  });
}
