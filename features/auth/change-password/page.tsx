"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    const confirmation = String(form.get("confirmation") || "");
    if (password.length < 10 || password !== confirmation) {
      setError("Use matching passwords with at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(getApiErrorMessage(result, "The password could not be changed."));
        return;
      }
      setNotice("Your password has been updated.");
      const payload = getApiData(result);
      router.replace(
        payload && typeof payload === "object" && "redirectTo" in payload && typeof payload.redirectTo === "string"
          ? payload.redirectTo
          : "/auth/sign-in",
      );
      router.refresh();
    } catch {
      setError("The password could not be changed. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-md rounded-xl border border-[#E4E4E1] bg-white p-6 sm:p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#B42318]">Mandatory first login</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Change temporary password</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">Choose a new password for your PasiPay account.</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold">New password
            <input name="password" type="password" required minLength={10} autoComplete="new-password" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5" />
          </label>
          <label className="block text-sm font-bold">Confirm new password
            <input name="confirmation" type="password" required minLength={10} autoComplete="new-password" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5" />
          </label>
          {error && <p role="alert" className="rounded-md bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">{error}</p>}
          {notice && <p role="status" aria-live="polite" className="rounded-md bg-[#EAF5EE] px-3 py-2 text-sm text-[#187A45]">{notice}</p>}
          <button type="submit" disabled={submitting} className="w-full rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60">{submitting ? "Updating..." : "Update password"}</button>
        </form>
      </section>
    </main>
  );
}
