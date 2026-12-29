import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  getAuthenticatedUser,
  getRedirectPathForRole,
} from "@/lib/auth";
import {
  AdminMobileNavigation,
  AdminSidebar,
  type AdminNavigationItem,
} from "@/components/layout/admin-navigation";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "admin" && user.role !== "chief_admin") {
    redirect(getRedirectPathForRole(user.role));
  }

  const isChiefAdmin = user.role === "chief_admin";
  const readOnlyLinks: AdminNavigationItem[] = [
    { href: "/admin", label: "Overview", icon: "overview" },
    { href: "/admin/organizers", label: "Organizers & KYC", icon: "organizers" },
    { href: "/admin/events", label: "Events", icon: "events" },
    { href: "/admin/activity", label: "Activity", icon: "activity" },
    { href: "/admin/monitoring", label: "Monitoring", icon: "monitoring" },
    { href: "/admin/site-contacts", label: "Public contacts", icon: "settings" },
  ];
  const governanceLinks: AdminNavigationItem[] = [
    { href: "/admin/approvals", label: "Approvals & payouts", icon: "approvals" },
    { href: "/admin/admins", label: "Admin accounts", icon: "admins" },
  ];

  return (
    <main className="admin-console min-h-screen bg-[#F7F7F5] text-[#171717]">
      <header className="site-sticky-header admin-header border-b border-[#E4E4E1] bg-white">
        <div className="admin-header-inner">
          <div className="admin-header-title">
            <Link href="/admin" aria-label="Admin dashboard" className="admin-header-brand">
              <Image src="/pasipay-logo.svg" alt="PasiPay" width={140} height={37} priority />
            </Link>
            <h1>{isChiefAdmin ? "Chief Admin console" : "Admin console"}</h1>
          </div>
          <AdminMobileNavigation
            items={readOnlyLinks}
            governanceItems={governanceLinks}
            isChiefAdmin={isChiefAdmin}
          />
        </div>
      </header>

      <div className="admin-shell">
        <AdminSidebar
          items={readOnlyLinks}
          governanceItems={governanceLinks}
          isChiefAdmin={isChiefAdmin}
        />
        <div className="admin-content">{children}</div>
      </div>
    </main>
  );
}
