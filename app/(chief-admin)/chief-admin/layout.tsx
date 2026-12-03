import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedUser, getRedirectPathForRole } from "@/lib/auth";
import SignOutButton from "@/components/layout/sign-out-button";

export default async function ChiefAdminLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "chief_admin") redirect(getRedirectPathForRole(user.role));
  return (
    <>
      <div className="flex justify-end border-b border-[#E4E4E1] bg-white px-5 py-3">
        <SignOutButton />
      </div>
      {children}
    </>
  );
}
