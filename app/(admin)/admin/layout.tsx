import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import {
  Bell,
  ClipboardCheck,
  FileCheck2,
  LayoutDashboard,
  ReceiptText,
  ShieldCheck,
  Ticket,
  Users,
  UserCog,
} from "lucide-react";
import Link from "next/link";
import {
  getAuthenticatedUser,
  getRedirectPathForRole,
} from "@/lib/auth";
import SignOutButton from "@/components/layout/sign-out-button";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "admin" && user.role !== "chief_admin") {
    redirect(getRedirectPathForRole(user.role));
  }

  const roleLabel = user.role === "chief_admin" ? "Chief Admin" : "Admin";
  const readOnlyLinks = [
    { href: "/admin", label: "Overview", icon: LayoutDashboard },
    { href: "/admin/organizers", label: "Organizers & KYC", icon: Users },
    { href: "/admin/events", label: "Events", icon: ClipboardCheck },
    { href: "/admin/transactions", label: "Transactions", icon: ReceiptText },
    { href: "/admin/tickets", label: "Tickets", icon: Ticket },
    { href: "/admin/notifications", label: "Notifications", icon: Bell },
  ];

  return (
    <main className="min-h-screen bg-[#F7F7F5] text-[#171717]">
      <header className="border-b border-[#E4E4E1] bg-white">
        <div className="mx-auto flex max-w-[1080px] items-center justify-between px-5 py-4 sm:px-6">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">
              PasiPay Operations
            </p>
            <h1 className="mt-1 text-lg font-extrabold tracking-tight">Admin console</h1>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                user.role === "chief_admin"
                  ? "bg-[#EAF5EE] text-[#187A45]"
                  : "bg-[#F7F7F5] text-[#5A5A5A]"
              }`}
            >
              {roleLabel}
            </span>
            <Link
              href="/"
              className="rounded-md border border-[#E4E4E1] px-3 py-2 text-sm font-bold text-[#171717] hover:border-[#C95712]"
            >
              Public site
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1080px] gap-6 px-5 py-8 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="h-fit rounded-xl border border-[#E4E4E1] bg-white p-3 lg:sticky lg:top-6">
          <nav aria-label="Admin operations navigation" className="space-y-1">
            {readOnlyLinks.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-[#5A5A5A] hover:bg-[#F7F7F5] hover:text-[#171717]"
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </Link>
            ))}

            {user.role === "chief_admin" ? (
              <div className="mt-4 border-t border-[#E4E4E1] pt-4">
                <p className="mb-2 px-3 text-xs font-extrabold uppercase tracking-[0.14em] text-[#187A45]">
                  Chief governance
                </p>
                <Link
                  href="/chief-admin/kyc-approvals"
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-[#171717] hover:bg-[#EAF5EE]"
                >
                  <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  KYC & payout control
                </Link>
                <Link
                  href="/admin/audit-logs"
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-[#171717] hover:bg-[#EAF5EE]"
                >
                  <FileCheck2 aria-hidden="true" className="h-4 w-4" />
                  Audit & escalation logs
                </Link>
                <Link
                  href="/chief-admin/admins"
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-[#171717] hover:bg-[#EAF5EE]"
                >
                  <UserCog aria-hidden="true" className="h-4 w-4" />
                  Admin accounts
                </Link>
              </div>
            ) : (
              <div className="mt-4 border-t border-[#E4E4E1] px-3 pt-4">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#5A5A5A]">
                  Read-only access
                </p>
                <p className="mt-1 text-xs leading-5 text-[#5A5A5A]">
                  Platform visibility without mutations or payout overrides.
                </p>
              </div>
            )}
          </nav>
        </aside>

        <div className="min-w-0">{children}</div>
      </div>
    </main>
  );
}
