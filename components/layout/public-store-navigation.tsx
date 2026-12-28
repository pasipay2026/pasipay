"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, House, TicketCheck, UserRound } from "lucide-react";

const tabs = [
  { href: "/", label: "Home", icon: House },
  { href: "/events", label: "Events", icon: CalendarDays },
  { href: "/my-tickets", label: "My Tickets", icon: TicketCheck },
  { href: "/profile", label: "Profile", icon: UserRound },
];

export default function PublicStoreNavigation() {
  const pathname = usePathname() ?? "/";
  const activeHref = pathname === "/"
    ? "/"
    : pathname.startsWith("/my-tickets") || pathname.startsWith("/order/")
      ? "/my-tickets"
      : pathname.startsWith("/profile")
        ? "/profile"
        : pathname.startsWith("/help")
          ? null
          : "/events";

  return (
    <>
      <header className="public-store-header">
        <div className="public-store-header-inner">
          <Link className="public-store-brand" href="/" aria-label="PasiPay home">
            <Image src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} priority />
          </Link>
          <nav className="public-store-header-nav" aria-label="PasiPay navigation">
            {tabs.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`public-store-header-link${activeHref === href ? " is-active" : ""}`}
                aria-current={activeHref === href ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <nav className="public-store-mobile-tabs" aria-label="PasiPay navigation">
        {tabs.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={`public-store-mobile-tab${activeHref === href ? " is-active" : ""}`}
            aria-current={activeHref === href ? "page" : undefined}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
