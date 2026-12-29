"use client";

import Link from "next/link";
import {
  Bell,
  CalendarClock,
  ClipboardCheck,
  ExternalLink,
  LayoutDashboard,
  Menu,
  ReceiptText,
  Settings,
  ShieldCheck,
  TicketCheck,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import SignOutButton from "@/components/layout/sign-out-button";

export type AdminNavigationItem = {
  href: string;
  label: string;
  icon: "overview" | "organizers" | "events" | "eventRequests" | "activity" | "monitoring" | "approvals" | "admins" | "tickets" | "profile" | "settings";
};

const icons: Record<AdminNavigationItem["icon"], LucideIcon> = {
  overview: LayoutDashboard,
  organizers: Users,
  events: ClipboardCheck,
  eventRequests: CalendarClock,
  activity: ReceiptText,
  monitoring: Bell,
  approvals: ShieldCheck,
  admins: UserCog,
  tickets: TicketCheck,
  profile: UserRound,
  settings: Settings,
};

function isActivePath(pathname: string, href: string) {
  return href === "/admin"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function getActiveHref(pathname: string, hrefs: string[]) {
  return hrefs
    .filter((href) => isActivePath(pathname, href))
    .reduce<string | undefined>(
      (activeHref, href) =>
        !activeHref || href.length > activeHref.length ? href : activeHref,
      undefined,
    );
}

function NavigationLinks({
  items,
  activeHref,
  onNavigate,
}: {
  items: AdminNavigationItem[];
  activeHref: string | undefined;
  onNavigate?: () => void;
}) {
  return items.map(({ href, label, icon }) => {
    const Icon = icons[icon];
    const active = href === activeHref;
    return (
      <Link
        key={href}
        href={href}
        onClick={onNavigate}
        className={`admin-nav-link${active ? " is-active" : ""}`}
        aria-current={active ? "page" : undefined}
      >
        <Icon aria-hidden="true" />
        <span>{label}</span>
      </Link>
    );
  });
}

function NavigationContent({
  items,
  governanceItems,
  isChiefAdmin,
  pathname,
  onNavigate,
}: {
  items: AdminNavigationItem[];
  governanceItems: AdminNavigationItem[];
  isChiefAdmin: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const availableItems = isChiefAdmin
    ? [...items, ...governanceItems]
    : [...items];
  const activeHref = getActiveHref(
    pathname,
    availableItems.map(({ href }) => href),
  );

  return (
    <div className="admin-navigation-content">
      <nav className="admin-sidebar-nav" aria-label="Admin console navigation">
        <NavigationLinks items={items} activeHref={activeHref} onNavigate={onNavigate} />
        {isChiefAdmin ? (
          <div className="admin-nav-group">
            <p className="admin-nav-group-title">Chief governance</p>
            <NavigationLinks
              items={governanceItems}
              activeHref={activeHref}
              onNavigate={onNavigate}
            />
          </div>
        ) : (
          <div className="admin-nav-note">
            <strong>Limited editing</strong>
            <span>Manage public contact details. Other changes remain restricted.</span>
          </div>
        )}
      </nav>
      <div className="admin-sidebar-actions">
        <Link href="/" className="admin-nav-link" onClick={onNavigate}>
          <ExternalLink aria-hidden="true" />
          <span>Public site</span>
        </Link>
        <div className="admin-sidebar-signout">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}

export function AdminSidebar({
  items,
  governanceItems,
  isChiefAdmin,
}: {
  items: AdminNavigationItem[];
  governanceItems: AdminNavigationItem[];
  isChiefAdmin: boolean;
}) {
  const pathname = usePathname();

  return (
    <aside className="admin-sidebar">
      <NavigationContent
        items={items}
        governanceItems={governanceItems}
        isChiefAdmin={isChiefAdmin}
        pathname={pathname}
      />
    </aside>
  );
}

export function AdminMobileNavigation({
  items,
  governanceItems,
  isChiefAdmin,
}: {
  items: AdminNavigationItem[];
  governanceItems: AdminNavigationItem[];
  isChiefAdmin: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      menuButtonRef.current?.focus();
      return;
    }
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
    <div className="admin-mobile-navigation">
      <button
        ref={menuButtonRef}
        type="button"
        className="admin-mobile-nav-toggle"
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        aria-controls="admin-mobile-drawer"
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </button>
      <div
        id="admin-mobile-drawer"
        className="admin-mobile-drawer-layer"
        hidden={!open}
      >
        <button
          type="button"
          className="admin-mobile-drawer-backdrop"
          tabIndex={-1}
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
        <aside className="admin-mobile-drawer">
          <div className="admin-mobile-drawer-heading">
            <div>
              <p>{isChiefAdmin ? "Chief Admin console" : "Admin console"}</p>
              <span>Choose a destination</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              className="admin-mobile-drawer-close"
              aria-label="Close navigation"
              onClick={() => setOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <NavigationContent
            items={items}
            governanceItems={governanceItems}
            isChiefAdmin={isChiefAdmin}
            pathname={pathname}
            onNavigate={() => setOpen(false)}
          />
        </aside>
      </div>
    </div>
  );
}
