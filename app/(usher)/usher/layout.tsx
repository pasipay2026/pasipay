import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedUser, getRedirectPathForRole } from "@/lib/auth";

export default async function UsherLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "usher") {
    redirect(getRedirectPathForRole(user.role));
  }

  return <>{children}</>;
}
