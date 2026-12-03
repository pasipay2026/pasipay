import { createClient } from "@/lib/supabase/server";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "auth-signup", 5, 3600);
  if (limited) return limited;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (!body || typeof body !== "object") {
    return apiError("INVALID_SIGNUP", "Name, email, and password are required.", 400);
  }

  const input = body as { fullName?: unknown; email?: unknown; password?: unknown };
  if (
    typeof input.fullName !== "string" ||
    typeof input.email !== "string" ||
    typeof input.password !== "string"
  ) {
    return apiError("INVALID_SIGNUP", "Name, email, and password are required.", 400);
  }

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName || fullName.length > 120 || input.password.length < 10) {
    return apiError("INVALID_SIGNUP", "Enter a name and a password with at least 10 characters.", 400);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: new URL("/auth/callback?next=/organizer", request.url).toString(),
    },
  });

  if (error) {
    return apiError("SIGNUP_FAILED", "Could not create the account. Check the details and try again.", 400);
  }

  if (!data.session) {
    return apiSuccess({
      success: true,
      requiresEmailConfirmation: true,
      message: "If the address can be registered, check its inbox to confirm the account.",
    });
  }

  return apiSuccess({
    success: true,
    requiresEmailConfirmation: false,
    message: "Your Organizer account is ready.",
  });
}
