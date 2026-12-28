import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedUser, getRedirectPathForRole } from "@/lib/auth";
import {
  PortalHeader,
  type PortalNavigationItem,
} from "@/components/layout/portal-header";

export default async function UsherLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "usher") {
    redirect(getRedirectPathForRole(user.role));
  }

  const navigation: PortalNavigationItem[] = [
    { href: "/usher", label: "Check-ins", icon: "checkin" },
    { href: "/", label: "Public site", icon: "public" },
  ];

  return (
    <>
      <PortalHeader title="Usher workspace" items={navigation} showSignOut homeHref="/usher" />
      {children}
    </>
  );
}
