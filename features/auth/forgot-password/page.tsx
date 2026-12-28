"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";

export default function ForgotPasswordPage() {
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setNotice("");
    setError("");

    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/v1/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.get("email") }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(getApiErrorMessage(result, "The reset request failed."));
        return;
      }

      const payload = getApiData(result);
      setNotice(
        payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
          ? payload.message
          : "If an account exists, a reset link will be sent.",
      );
    } catch {
      setError("The reset request could not be completed. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-md rounded-xl border border-[#E4E4E1] bg-white p-6 sm:p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Account recovery</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Forgot password</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">Enter the account email to request a password reset link.</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold">Email
            <input name="email" type="email" required autoComplete="email" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20" />
          </label>
          {error && <p role="alert" className="rounded-md bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">{error}</p>}
          {notice && <p role="status" aria-live="polite" className="rounded-md bg-[#EAF5EE] px-3 py-2 text-sm text-[#187A45]">{notice}</p>}
          <button type="submit" disabled={submitting} className="w-full rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60">{submitting ? "Sending request..." : "Send reset link"}</button>
        </form>
        <p className="mt-5 flex justify-center">
          <Link
            className="back-link"
            href="/auth/sign-in"
            aria-label="Back to sign in"
            title="Back to sign in"
          >
            <ArrowLeft aria-hidden="true" />
          </Link>
        </p>
      </section>
    </main>
  );
}
