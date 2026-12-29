import { createClient } from "@/lib/supabase/server";
import { apiError, apiSuccess, enforceRateLimit } from "@/lib/api/v1";
import { getSafeRedirectPathForRole } from "@/lib/auth";

type SignUpRole = "attendee" | "organizer" | "usher";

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

  const input = body as {
    fullName?: unknown;
    email?: unknown;
    password?: unknown;
    role?: unknown;
    organizerCode?: unknown;
    next?: unknown;
  };
  if (
    typeof input.fullName !== "string" ||
    typeof input.email !== "string" ||
    typeof input.password !== "string" ||
    (input.role !== "attendee" && input.role !== "organizer" && input.role !== "usher")
  ) {
    return apiError("INVALID_SIGNUP", "Name, email, password, and a valid account type are required.", 400);
  }

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const role = input.role;
  const redirectTo = getSafeRedirectPathForRole(role, input.next);
  const organizerCode = typeof input.organizerCode === "string"
    ? input.organizerCode.trim().toUpperCase()
    : "";
  if (!fullName || fullName.length > 120 || input.password.length < 6) {
    return apiError("INVALID_SIGNUP", "Enter a name and a password with at least 6 characters.", 400);
  }
  if (role === "usher" && !/^ORG-[A-F0-9]{16}$/.test(organizerCode)) {
    return apiError("INVALID_ORGANIZER_ID", "Enter the Organizer ID provided by the Organizer.", 400);
  }
  if (role !== "usher" && organizerCode) {
    return apiError("INVALID_ORGANIZER_ID", "Organizer IDs are only used for Usher accounts.", 400);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      data: {
        full_name: fullName,
        role,
        ...(role === "usher" ? { organizer_code: organizerCode } : {}),
      },
      emailRedirectTo: new URL(
        `/auth/callback?next=${encodeURIComponent(redirectTo)}&signup=1`,
        request.url,
      ).toString(),
    },
  });

  if (error) {
    return apiError(
      "SIGNUP_FAILED",
      `We couldn't finish setting up your account. Please check your details and try again. If you've used PasiPay before, you can sign in or check ${email}'s inbox for a confirmation link.`,
      400,
    );
  }

  if (!data.session) {
    return apiSuccess({
      success: true,
      requiresEmailConfirmation: true,
      message: `Almost there! If you're setting up a new PasiPay account, check ${email}'s inbox for the confirmation link. Already have an account? Sign in to continue.`,
      redirectTo,
    });
  }

  return apiSuccess({
    success: true,
    requiresEmailConfirmation: false,
    message: role === "usher"
      ? "Account registered successfully. The Organizer must approve you and assign active events before you can check in tickets."
      : "Account registered successfully.",
    redirectTo,
  });
}
