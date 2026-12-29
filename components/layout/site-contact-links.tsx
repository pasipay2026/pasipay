"use client";

import {
  Mail,
  MessageCircle,
  Music2,
  type LucideIcon,
} from "lucide-react";
import type { SVGProps } from "react";
import { getWhatsAppChatUrl } from "@/lib/site-contacts";
import { useSiteContactSettings } from "@/components/layout/site-contact-provider";

function XMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M18.9 2h3.3l-7.3 8.4L23.5 22h-6.7l-5.3-7-6.1 7H2.1l7.8-9L1.5 2h6.9l4.8 6.4L18.9 2Zm-1.2 18h1.8L7.4 3.9H5.5L17.7 20Z" />
    </svg>
  );
}

function InstagramMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

type ContactIcon = LucideIcon | typeof XMark | typeof InstagramMark;

function ContactIconLink({
  label,
  href,
  icon: Icon,
  external = false,
}: {
  label: string;
  href: string | null;
  icon: ContactIcon;
  external?: boolean;
}) {
  const content = <Icon aria-hidden="true" />;
  if (!href) {
    return (
      <span
        className="site-contact-icon is-unconfigured"
        aria-label={`${label} link is not configured`}
        title={`${label} link is not configured`}
      >
        {content}
      </span>
    );
  }

  return (
    <a
      className="site-contact-icon"
      href={href}
      aria-label={label}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
    >
      {content}
    </a>
  );
}

export function FooterContactIcons() {
  const { contacts } = useSiteContactSettings();
  return (
    <nav className="site-contact-icons site-contact-icons-footer" aria-label="PasiPay contact links">
      <ContactIconLink
        label="Email PasiPay"
        href={contacts ? `mailto:${contacts.support_email}` : null}
        icon={Mail}
      />
      <ContactIconLink
        label="WhatsApp PasiPay"
        href={contacts ? getWhatsAppChatUrl(contacts.whatsapp_phone) : null}
        icon={MessageCircle}
        external
      />
      <SiteSocialIcons />
    </nav>
  );
}

export function SiteSocialIcons() {
  const { contacts } = useSiteContactSettings();
  return (
    <>
      <ContactIconLink label="Instagram" href={contacts?.instagram_url ?? null} icon={InstagramMark} external />
      <ContactIconLink label="X" href={contacts?.x_url ?? null} icon={XMark} external />
      <ContactIconLink label="TikTok" href={contacts?.tiktok_url ?? null} icon={Music2} external />
    </>
  );
}

export function HelpContactDetails() {
  const { contacts, status, error } = useSiteContactSettings();

  if (status === "loading") {
    return <p className="help-contact-status">Loading contact details…</p>;
  }
  if (status === "error" || !contacts) {
    return <p className="help-contact-status" role="alert">{error ?? "Contact details are unavailable."}</p>;
  }

  const whatsappUrl = getWhatsAppChatUrl(contacts.whatsapp_phone);
  return (
    <div className="help-contact-methods">
      <a className="help-contact-method" href={`mailto:${contacts.support_email}`}>
        <span className="help-contact-method-icon"><Mail aria-hidden="true" /></span>
        <span>
          <small>Email</small>
          <strong>{contacts.support_email}</strong>
        </span>
      </a>
      {whatsappUrl ? (
        <a
          className="help-contact-method"
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="help-contact-method-icon"><MessageCircle aria-hidden="true" /></span>
          <span>
            <small>WhatsApp</small>
            <strong>{contacts.whatsapp_phone}</strong>
          </span>
        </a>
      ) : (
        <p className="help-contact-status" role="alert">The WhatsApp contact number is invalid.</p>
      )}
      <div className="help-contact-social-row">
        <span className="help-contact-social-label">
          Follow PasiPay
          {!contacts.instagram_url && !contacts.x_url && !contacts.tiktok_url && (
            <small>Social profiles coming soon.</small>
          )}
        </span>
        <div className="site-contact-icons site-contact-icons-social">
          <SiteSocialIcons />
        </div>
      </div>
    </div>
  );
}
