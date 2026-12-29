import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedUser, getRedirectPathForRole } from "@/lib/auth";
import {
  PortalHeader,
  type PortalNavigationItem,
} from "@/components/layout/portal-header";

export default async function ChiefAdminLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "chief_admin") redirect(getRedirectPathForRole(user.role));
  const navigation: PortalNavigationItem[] = [
    { href: "/admin", label: "Overview", icon: "dashboard" },
    { href: "/admin/approvals", label: "Approvals & payouts", icon: "approvals" },
    { href: "/admin/admins", label: "Admin accounts", icon: "admins" },
    { href: "/admin/site-contacts", label: "Public contacts", icon: "settings" },
    { href: "/profile", label: "Profile", icon: "profile" },
    { href: "/", label: "Public site", icon: "public" },
  ];

  return (
    <>
      <PortalHeader
        title="Chief Admin workspace"
        items={navigation}
        showSignOut
        homeHref="/admin"
      />
      {children}
    </>
  );
}
