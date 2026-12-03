import "server-only";
import { createClient } from "@/lib/supabase/server";

export type OperationalRole =
  | "chief_admin"
  | "admin"
  | "organizer"
  | "usher";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: OperationalRole;
  mustChangePassword: boolean;
};

export function getRedirectPathForRole(role: OperationalRole): string {
  if (role === "chief_admin" || role === "admin") return "/admin";
  if (role === "organizer") return "/organizer";
  return "/usher";
}

export async function getAuthenticatedUser(): Promise<AuthUser | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, role, status, must_change_password")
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
    role: profile.role,
    mustChangePassword: profile.must_change_password,
  };
}
