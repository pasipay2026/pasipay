import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import Link from "next/link";
import {
  PortalHeader,
  type PortalNavigationItem,
} from "@/components/layout/portal-header";

export default async function OrganizerLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "organizer") {
    return (
      <main className="min-h-screen bg-[#F7F7F5] px-5 py-12 text-[#171717]">
        <section className="mx-auto max-w-xl rounded-xl border border-[#E4E4E1] bg-white p-6 sm:p-8">
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">
            Organizer access required
          </p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight">
            You can’t create an event with this account
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#5A5A5A]">
            This page is for Organizer accounts. Sign in with an Organizer account to continue.
          </p>
          <Link
            href="/auth/sign-in"
            className="mt-6 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]"
          >
            Sign in as an Organizer
          </Link>
        </section>
      </main>
    );
  }

  const navigation: PortalNavigationItem[] = [
    { href: "/organizer", label: "Dashboard", icon: "dashboard" },
    { href: "/organizer/events", label: "Events", icon: "events" },
    { href: "/organizer/payout-settings", label: "Payout & KYC", icon: "payout" },
    { href: "/organizer/settings", label: "Settings", icon: "settings" },
    { href: "/", label: "Public site", icon: "public" },
  ];

  return (
    <main className="min-h-screen bg-[#F7F7F5] text-[#171717]">
      <PortalHeader title="Organizer workspace" items={navigation} homeHref="/organizer" />
      <div className="mx-auto max-w-[1080px] px-5 py-8 sm:px-6">{children}</div>
    </main>
  );
}
