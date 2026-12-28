"use client";

import Image from "next/image";
import Link from "next/link";
import {
  CalendarDays,
  CalendarClock,
  ExternalLink,
  LayoutDashboard,
  Menu,
  ScanLine,
  Settings,
  ShieldCheck,
  TicketCheck,
  UserCog,
  UserRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import SignOutButton from "@/components/layout/sign-out-button";

export type PortalNavigationIcon =
  | "dashboard"
  | "events"
  | "eventRequests"
  | "payout"
  | "settings"
  | "public"
  | "checkin"
  | "tickets"
  | "profile"
  | "approvals"
  | "admins";

export type PortalNavigationItem = {
  href: string;
  label: string;
  icon: PortalNavigationIcon;
};

const icons: Record<PortalNavigationIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  events: CalendarDays,
  eventRequests: CalendarClock,
  payout: Wallet,
  settings: Settings,
  public: ExternalLink,
  checkin: ScanLine,
  tickets: TicketCheck,
  profile: UserRound,
  approvals: ShieldCheck,
  admins: UserCog,
};

function isActivePath(pathname: string, href: string) {
  return href === "/"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function getActiveHref(pathname: string, items: PortalNavigationItem[]) {
  return items
    .filter(({ href }) => isActivePath(pathname, href))
    .reduce<string | undefined>(
      (activeHref, { href }) =>
        !activeHref || href.length > activeHref.length ? href : activeHref,
      undefined,
    );
}

export function PortalHeader({
  title,
  items,
  showSignOut = false,
  homeHref = "/",
}: {
  title: string;
  items: PortalNavigationItem[];
  showSignOut?: boolean;
  homeHref?: string;
}) {
  const pathname = usePathname() ?? "/";
  const activeHref = getActiveHref(pathname, items);

  return (
    <header className="site-sticky-header border-b border-[#E4E4E1] bg-white">
      <div className="mx-auto flex min-h-16 w-full max-w-[1080px] items-center gap-4 px-5 py-3 sm:px-6">
        <Link href={homeHref} aria-label="PasiPay home" className="shrink-0 rounded-md">
          <Image src="/pasipay-logo.svg" alt="PasiPay" width={160} height={42} priority />
        </Link>
        <p className="hidden text-sm font-extrabold text-[#5A5A5A] lg:block">{title}</p>
        <nav className="ml-auto hidden items-center justify-end gap-1 lg:flex" aria-label={`${title} navigation`}>
          {items.map(({ href, label, icon }) => {
            const Icon = icons[icon];
            const active = href === activeHref;
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-bold transition hover:bg-[#F7F7F5] ${
                  active ? "bg-[#FFF3E9] text-[#C95712]" : "text-[#5A5A5A]"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
        {showSignOut && (
          <div className="hidden lg:block">
            <SignOutButton />
          </div>
        )}
        <PortalMobileNavigation title={title} items={items} showSignOut={showSignOut} />
      </div>
    </header>
  );
}

function PortalMobileNavigation({
  title,
  items,
  showSignOut,
}: {
  title: string;
  items: PortalNavigationItem[];
  showSignOut: boolean;
}) {
  const pathname = usePathname() ?? "/";
  const activeHref = getActiveHref(pathname, items);
  const [open, setOpen] = useState(false);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const hasOpenedRef = useRef(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      if (hasOpenedRef.current) toggleButtonRef.current?.focus();
      return;
    }

    hasOpenedRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="ml-auto lg:hidden">
      <button
        ref={toggleButtonRef}
        type="button"
        className="inline-flex size-10 items-center justify-center rounded-lg border border-[#E4E4E1] text-sm font-extrabold text-[#171717] hover:bg-[#F7F7F5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87524]"
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        aria-controls="portal-mobile-drawer"
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
      </button>
      <div
        id="portal-mobile-drawer"
        className="fixed inset-0 z-[100]"
        hidden={!open}
      >
        <button
          type="button"
          className="absolute inset-0 h-full w-full border-0 bg-black/40"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => setOpen(false)}
        />
        <aside className="absolute inset-y-0 right-0 flex w-[min(320px,88vw)] flex-col overflow-y-auto rounded-l-2xl bg-white p-5 shadow-2xl">
          <div className="mb-5 flex items-center justify-between gap-3 border-b border-[#E4E4E1] pb-4">
            <div>
              <p className="font-extrabold text-[#171717]">{title}</p>
              <span className="mt-1 block text-xs text-[#5A5A5A]">Choose a destination</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-lg border border-[#E4E4E1] text-[#171717] hover:bg-[#F7F7F5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87524]"
              aria-label="Close navigation"
              onClick={() => setOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <nav className="grid gap-1" aria-label={`${title} navigation`}>
            {items.map(({ href, label, icon }) => {
              const Icon = icons[icon];
              const active = href === activeHref;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-bold ${
                    active ? "bg-[#FFF3E9] text-[#C95712]" : "text-[#5A5A5A] hover:bg-[#F7F7F5] hover:text-[#171717]"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
          {showSignOut && (
            <div className="mt-auto border-t border-[#E4E4E1] pt-4">
              <SignOutButton />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
