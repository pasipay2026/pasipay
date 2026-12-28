"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import OrganizerUsherManagement from "@/features/check-ins/organizer/events/[eventId]/ushers/usher-management";
import SignOutButton from "@/features/auth/sign-out-button";

type Profile = {
  full_name: string;
  phone_e164: string | null;
};

export default function OrganizerSettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function loadProfile() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        if (active) {
          setError("Your account details could not be loaded. Sign in again and retry.");
          setLoading(false);
        }
        return;
      }

      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("full_name, phone_e164")
        .eq("id", userData.user.id)
        .single();

      if (!active) return;
      if (profileError || !data) {
        setError("Your profile could not be loaded. Refresh the page to try again.");
      } else {
        setProfile(data);
        setEmail(userData.user.email ?? "");
      }
      setLoading(false);
    }

    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;

    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    const fullName = String(formData.get("name") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim();
    if (!fullName) {
      setError("Enter your name.");
      return;
    }
    if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
      setError("Enter the phone number in international format, such as +256700000000.");
      return;
    }

    setSubmitting(true);
    const supabase = createClient();
    const { data, error: updateError } = await supabase
      .from("profiles")
      .update({ full_name: fullName, phone_e164: phone || null })
      .select("full_name, phone_e164")
      .single();
    setSubmitting(false);

    if (updateError || !data) {
      setError("Your profile could not be saved. Check your connection and try again.");
      return;
    }
    setProfile(data);
    setNotice("Profile updated.");
  }

  if (loading) {
    return (
      <section className="loading-stage" aria-busy="true">
        <LoadingSpinner label="Loading profile settings" size="lg" />
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="space-y-4" role="alert">
        <h2 className="text-3xl font-extrabold tracking-tight">Profile and security</h2>
        <p className="text-sm text-[#5A5A5A]">{error}</p>
        <button className="secondary-button" type="button" onClick={() => window.location.reload()}>
          Retry
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Account</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Profile and security</h2>
      </section>
      <form onSubmit={submit} className="grid gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:grid-cols-2 sm:p-6">
        <label className="text-sm font-bold">
          Display name
          <input name="name" required maxLength={120} defaultValue={profile.full_name} className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5" />
        </label>
        <label className="text-sm font-bold">
          Email
          <input value={email} readOnly aria-readonly="true" className="mt-2 w-full rounded-md border border-[#E4E4E1] bg-[#F7F7F5] px-3 py-2.5" />
          <span className="mt-1 block text-xs font-normal text-[#5A5A5A]">Email changes require a separate confirmation flow.</span>
        </label>
        <label className="text-sm font-bold sm:col-span-2">
          Phone number (optional)
          <input name="phone" type="tel" autoComplete="tel" defaultValue={profile.phone_e164 ?? ""} placeholder="+256700000000" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5" />
        </label>
        {error && <p role="alert" className="sm:col-span-2 rounded-md bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">{error}</p>}
        {notice && <p role="status" aria-live="polite" className="sm:col-span-2 rounded-md bg-[#EAF5EE] px-3 py-2 text-sm text-[#187A45]">{notice}</p>}
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <button type="submit" disabled={submitting} className="rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">
            {submitting ? "Saving..." : "Save profile"}
          </button>
          <Link className="text-sm font-bold text-[#C95712] hover:underline" href="/auth/change-password">Change password</Link>
        </div>
      </form>
      <aside className="rounded-xl border border-[#E4E4E1] bg-white p-5">
        <h3 className="font-extrabold">Account security</h3>
        <p className="mt-2 text-sm text-[#5A5A5A]">Password updates use Supabase Authentication. Your email address is not editable from this form.</p>
      </aside>
      <OrganizerUsherManagement />
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5">
        <div>
          <h3 className="font-extrabold">Sign out</h3>
          <p className="mt-1 text-sm text-[#5A5A5A]">Sign out of your Organizer account on this device.</p>
        </div>
        <SignOutButton />
      </section>
    </div>
  );
}
