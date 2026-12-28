import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AuthUser, OperationalRole } from "@/lib/auth";
import type { Database } from "@/types/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ApiContext = {
  supabase: SupabaseClient<Database>;
  user: AuthUser;
};

export type AuthResult =
  | { ok: true; context: ApiContext }
  | { ok: false; response: Response };

const noStore = { "Cache-Control": "no-store" };

export function apiSuccess(data: unknown, status = 200, extra?: Record<string, unknown>) {
  return Response.json({ data, ...extra }, { status, headers: noStore });
}

export function apiError(code: string, message: string, status: number) {
  return Response.json(
    { error: { code, message } },
    { status, headers: noStore },
  );
}

export function requestId(request: Request) {
  const supplied = request.headers.get("x-request-id");
  return supplied && /^[A-Za-z0-9._:-]{1,128}$/.test(supplied) ? supplied : randomUUID();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function readJsonObject(request: Request) {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return { ok: false as const };
  }
  return isRecord(value) ? { ok: true as const, value } : { ok: false as const };
}

export async function requireUser(
  roles: OperationalRole[],
): Promise<AuthResult> {
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user?.email) {
    return { ok: false, response: apiError("UNAUTHENTICATED", "Sign in to continue.", 401) };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, phone_e164, role, status, must_change_password")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    return { ok: false, response: apiError("PROFILE_UNAVAILABLE", "Your account profile could not be loaded.", 503) };
  }
  if (!profile || profile.status !== "active") {
    return { ok: false, response: apiError("ACCOUNT_INACTIVE", "This account is not active.", 403) };
  }
  if (!roles.includes(profile.role)) {
    return { ok: false, response: apiError("FORBIDDEN", "You do not have permission to perform this action.", 403) };
  }
  if (profile.must_change_password) {
    return { ok: false, response: apiError("PASSWORD_CHANGE_REQUIRED", "Change your password before continuing.", 403) };
  }

  return {
    ok: true,
    context: {
      supabase,
      user: {
        id: profile.id,
        name: profile.full_name,
        email: authData.user.email,
        phone: profile.phone_e164,
        role: profile.role,
        mustChangePassword: profile.must_change_password,
      },
    },
  };
}

export async function enforceRateLimit(
  request: Request,
  action: string,
  maxRequests: number,
  windowSeconds: number,
  identity?: string,
) {
  const admin = createAdminClient();
  if (!admin) {
    return apiError(
      "RATE_LIMIT_CONFIGURATION_MISSING",
      "This operation is temporarily unavailable because server-side rate limiting is not configured.",
      503,
    );
  }

  const forwarded = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
  const key = createHash("sha256")
    .update(`${action}:${forwarded}:${identity ?? "anonymous"}`)
    .digest("hex");
  const { data, error } = await admin.rpc("consume_api_rate_limit", {
    p_key_hash: key,
    p_max_requests: maxRequests,
    p_window_seconds: windowSeconds,
  });

  if (error) {
    return apiError(
      "RATE_LIMIT_UNAVAILABLE",
      "This operation is temporarily unavailable because the server-side rate limiter could not be reached. Check the Supabase service key and consume_api_rate_limit database function.",
      503,
    );
  }
  if (!data) {
    return apiError("RATE_LIMITED", "Too many requests. Wait before trying again.", 429);
  }
  return null;
}

export function parsePage(url: URL, max = 100) {
  const rawLimit = url.searchParams.get("limit");
  const rawOffset = url.searchParams.get("offset");
  const limit = rawLimit === null ? 25 : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  if (!Number.isInteger(limit) || limit < 1 || limit > max ||
      !Number.isInteger(offset) || offset < 0 || offset > 10000) {
    return null;
  }
  return { limit, offset };
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isApiRole(role: string): role is OperationalRole {
  return role === "attendee" || role === "organizer" || role === "usher" || role === "admin" || role === "chief_admin";
}
