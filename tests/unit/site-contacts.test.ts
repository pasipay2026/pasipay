import { describe, expect, it } from "vitest";
import { getWhatsAppChatUrl, parseSiteContactFields } from "../../lib/site-contacts";

describe("public site contacts", () => {
  it("creates WhatsApp links from Ugandan local and international numbers", () => {
    expect(getWhatsAppChatUrl("0786454809")).toBe("https://wa.me/256786454809");
    expect(getWhatsAppChatUrl("+256 786 454 809")).toBe("https://wa.me/256786454809");
    expect(getWhatsAppChatUrl("077")).toBeNull();
  });

  it("accepts omitted social profiles and validates configured platform URLs", () => {
    const result = parseSiteContactFields({
      support_email: "pasipay2026@gmail.com",
      whatsapp_phone: "0786454809",
      instagram_url: "",
      x_url: "https://x.com/pasipay",
      tiktok_url: null,
    });

    expect(result).toEqual({
      ok: true,
      value: {
        support_email: "pasipay2026@gmail.com",
        whatsapp_phone: "0786454809",
        instagram_url: null,
        x_url: "https://x.com/pasipay",
        tiktok_url: null,
      },
    });
  });

  it("normalizes formatted phone input before it is stored", () => {
    const result = parseSiteContactFields({
      support_email: "pasipay2026@gmail.com",
      whatsapp_phone: "+256 786 454 809",
      instagram_url: null,
      x_url: null,
      tiktok_url: null,
    });

    expect(result.ok && result.value.whatsapp_phone).toBe("+256786454809");
  });

  it("rejects invalid email, WhatsApp numbers, and off-platform or insecure social URLs", () => {
    const base = {
      support_email: "pasipay2026@gmail.com",
      whatsapp_phone: "0786454809",
      instagram_url: null,
      x_url: null,
      tiktok_url: null,
    };

    expect(parseSiteContactFields({ ...base, support_email: "not-an-email" }).ok).toBe(false);
    expect(parseSiteContactFields({ ...base, whatsapp_phone: "12345" }).ok).toBe(false);
    expect(parseSiteContactFields({ ...base, instagram_url: "http://instagram.com/pasipay" }).ok).toBe(false);
    expect(parseSiteContactFields({ ...base, x_url: "https://example.com/pasipay" }).ok).toBe(false);
  });
});
