export type SiteContactFields = {
  support_email: string;
  whatsapp_phone: string;
  instagram_url: string | null;
  x_url: string | null;
  tiktok_url: string | null;
};

type ParseSiteContactResult =
  | { ok: true; value: SiteContactFields }
  | { ok: false; message: string };

const SOCIAL_HOSTS = {
  instagram_url: ["instagram.com", "www.instagram.com"],
  x_url: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
  tiktok_url: ["tiktok.com", "www.tiktok.com", "m.tiktok.com"],
} as const;

export function normalizeWhatsAppPhone(phone: string) {
  const compact = phone.trim().replace(/[\s()-]/g, "");
  if (/^0\d{9}$/.test(compact)) return compact;
  if (/^\+?256\d{9}$/.test(compact)) return compact;
  return null;
}

export function getWhatsAppChatUrl(phone: string) {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  const international = normalized.startsWith("0")
    ? `256${normalized.slice(1)}`
    : normalized.replace(/^\+/, "");
  return `https://wa.me/${international}`;
}

function parseSocialUrl(value: unknown, hosts: readonly string[]) {
  if (value === null || value === "") return { ok: true as const, value: null };
  if (typeof value !== "string" || value.length > 2048) {
    return { ok: false as const };
  }

  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:"
      || !hosts.includes(url.hostname.toLowerCase())
      || url.username
      || url.password
      || url.port
    ) {
      return { ok: false as const };
    }
    return { ok: true as const, value: url.toString() };
  } catch {
    return { ok: false as const };
  }
}

export function parseSiteContactFields(value: unknown): ParseSiteContactResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "Enter the contact details before saving." };
  }
  const input = value as Record<string, unknown>;
  const email = typeof input.support_email === "string" ? input.support_email.trim() : "";
  const phone = typeof input.whatsapp_phone === "string" ? input.whatsapp_phone.trim() : "";

  if (
    email.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return { ok: false, message: "Enter a valid support email address." };
  }
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  if (!normalizedPhone) {
    return { ok: false, message: "Enter a valid Ugandan WhatsApp number, such as 0786454809." };
  }

  const instagram = parseSocialUrl(input.instagram_url, SOCIAL_HOSTS.instagram_url);
  const x = parseSocialUrl(input.x_url, SOCIAL_HOSTS.x_url);
  const tiktok = parseSocialUrl(input.tiktok_url, SOCIAL_HOSTS.tiktok_url);
  if (!instagram.ok) {
    return { ok: false, message: "Enter an HTTPS Instagram profile URL or leave it blank." };
  }
  if (!x.ok) {
    return { ok: false, message: "Enter an HTTPS X profile URL or leave it blank." };
  }
  if (!tiktok.ok) {
    return { ok: false, message: "Enter an HTTPS TikTok profile URL or leave it blank." };
  }

  return {
    ok: true,
    value: {
      support_email: email,
      whatsapp_phone: normalizedPhone,
      instagram_url: instagram.value,
      x_url: x.value,
      tiktok_url: tiktok.value,
    },
  };
}
