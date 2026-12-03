import { getAuthenticatedUser } from "@/lib/auth";
import { apiSuccess, enforceRateLimit } from "@/lib/api/v1";

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, "auth-session", 120, 60);
  if (limited) return limited;
  const user = await getAuthenticatedUser();
  return apiSuccess({ user });
}
