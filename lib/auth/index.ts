import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getRedirectPathForRole } from "@/lib/auth/redirect";
import type { OperationalRole } from "@/lib/auth/redirect";

export { getRedirectPathForRole, getSafeRedirectPathForRole } from "@/lib/auth/redirect";
export type { OperationalRole } from "@/lib/auth/redirect";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: OperationalRole;
  mustChangePassword: boolean;
};

export async function getAuthenticatedUser(): Promise<AuthUser | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, phone_e164, role, status, must_change_password")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(`Could not load the signed-in user's profile: ${profileError.message}`);
  }

  if (!profile || profile.status !== "active" || !data.user.email) return null;

  return {
    id: profile.id,
    name: profile.full_name,
    email: data.user.email,
    phone: profile.phone_e164,
    role: profile.role,
    mustChangePassword: profile.must_change_password,
  };
}
