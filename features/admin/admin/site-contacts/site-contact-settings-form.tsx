"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSiteContactSettings } from "@/components/layout/site-contact-provider";
import { parseSiteContactFields, type SiteContactFields } from "@/lib/site-contacts";

const emptyValues: SiteContactFields = {
  support_email: "",
  whatsapp_phone: "",
  instagram_url: null,
  x_url: null,
  tiktok_url: null,
};

function getErrorMessage(value: unknown) {
  if (!value || typeof value !== "object" || !("error" in value)) return null;
  const error = value.error;
  if (!error || typeof error !== "object" || !("message" in error)) return null;
  return typeof error.message === "string" ? error.message : null;
}

export function SiteContactSettingsForm() {
  const { status, contacts, replaceContacts } = useSiteContactSettings();
  const [values, setValues] = useState<SiteContactFields>(emptyValues);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (contacts) setValues(contacts);
  }, [contacts]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch("/api/v1/site-contacts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(getErrorMessage(payload) ?? "Contact details could not be saved.");
      }
      if (!payload || typeof payload !== "object" || !("data" in payload)) {
        throw new Error("The saved contact settings response was incomplete.");
      }
      const parsed = parseSiteContactFields(payload.data);
      if (!parsed.ok) throw new Error("The saved contact settings were invalid.");
      replaceContacts(parsed.value);
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Contact details could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function updateField(field: keyof SiteContactFields, value: string) {
    setValues((current) => {
      switch (field) {
        case "support_email":
          return { ...current, support_email: value };
        case "whatsapp_phone":
          return { ...current, whatsapp_phone: value };
        case "instagram_url":
          return { ...current, instagram_url: value || null };
        case "x_url":
          return { ...current, x_url: value || null };
        case "tiktok_url":
          return { ...current, tiktok_url: value || null };
      }
    });
  }

  if (status === "loading" && !contacts) {
    return <p className="mt-5 text-sm text-[#5A5A5A]">Loading public contact settings…</p>;
  }
  if (status === "error" && !contacts) {
    return (
      <p className="mt-5 rounded-xl border border-[#F2C6C1] bg-[#FFF1F0] p-4 text-sm text-[#8F2018]" role="alert">
        Contact settings could not be loaded. Apply the site contact settings migration, then refresh this page.
      </p>
    );
  }

  return (
    <form className="mt-5 grid gap-5 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6" onSubmit={handleSubmit}>
      <label className="grid gap-2 text-sm font-bold text-[#171717]">
        Support email
        <input
          required
          type="email"
          autoComplete="email"
          maxLength={254}
          value={values.support_email}
          onChange={(event) => updateField("support_email", event.target.value)}
          className="min-h-11 rounded-lg border border-[#D8D6D1] px-3 font-normal"
        />
      </label>
      <label className="grid gap-2 text-sm font-bold text-[#171717]">
        WhatsApp phone number
        <input
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={values.whatsapp_phone}
          onChange={(event) => updateField("whatsapp_phone", event.target.value)}
          className="min-h-11 rounded-lg border border-[#D8D6D1] px-3 font-normal"
        />
        <span className="font-normal text-[#5A5A5A]">Use a Ugandan mobile number, such as 0786454809 or +256786454809.</span>
      </label>
      <div className="grid gap-4 md:grid-cols-3">
        <label className="grid gap-2 text-sm font-bold text-[#171717]">
          Instagram profile URL
          <input
            type="url"
            maxLength={2048}
            placeholder="https://www.instagram.com/yourprofile/"
            value={values.instagram_url ?? ""}
            onChange={(event) => updateField("instagram_url", event.target.value)}
            className="min-h-11 rounded-lg border border-[#D8D6D1] px-3 font-normal"
          />
        </label>
        <label className="grid gap-2 text-sm font-bold text-[#171717]">
          X profile URL
          <input
            type="url"
            maxLength={2048}
            placeholder="https://x.com/yourprofile"
            value={values.x_url ?? ""}
            onChange={(event) => updateField("x_url", event.target.value)}
            className="min-h-11 rounded-lg border border-[#D8D6D1] px-3 font-normal"
          />
        </label>
        <label className="grid gap-2 text-sm font-bold text-[#171717]">
          TikTok profile URL
          <input
            type="url"
            maxLength={2048}
            placeholder="https://www.tiktok.com/@yourprofile"
            value={values.tiktok_url ?? ""}
            onChange={(event) => updateField("tiktok_url", event.target.value)}
            className="min-h-11 rounded-lg border border-[#D8D6D1] px-3 font-normal"
          />
        </label>
      </div>
      {error && <p className="text-sm font-bold text-[#B42318]" role="alert">{error}</p>}
      {saved && <p className="text-sm font-bold text-[#187A45]" role="status">Public contact details saved.</p>}
      <div>
        <button
          type="submit"
          disabled={saving || status !== "loaded"}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#E87524] px-5 text-sm font-extrabold text-white transition hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save contact details"}
        </button>
      </div>
    </form>
  );
}
