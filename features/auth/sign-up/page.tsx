"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";

export default function SignUpPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");

    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("confirmation") ?? "");

    if (password.length < 10 || password !== confirmation) {
      setError("Use at least 10 characters and ensure both passwords match.");
      setSubmitting(false);
      return;
    }

    try {
      const response = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, password }),
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        setError(getApiErrorMessage(result, "Account creation failed. Please try again."));
        return;
      }

      const payload = getApiData(result);
      if (
        payload &&
        typeof payload === "object" &&
        "requiresEmailConfirmation" in payload &&
        payload.requiresEmailConfirmation === true
      ) {
        setNotice(
          "message" in payload && typeof payload.message === "string"
            ? payload.message
            : "Check your email to continue.",
        );
        return;
      }

      router.replace("/organizer");
      router.refresh();
    } catch {
      setError("Account creation could not be completed. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-md rounded-xl border border-[#E4E4E1] bg-white p-6 sm:p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">
          Organizer account
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Create an account</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
          New accounts are Organizers. Ticket buyers do not need to sign up.
        </p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold">
            Full name
            <input
              name="name"
              required
              maxLength={120}
              autoComplete="name"
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
            />
          </label>
          <label className="block text-sm font-bold">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
            />
          </label>
          <label className="block text-sm font-bold">
            Password
            <input
              name="password"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
            />
          </label>
          <label className="block text-sm font-bold">
            Confirm password
            <input
              name="confirmation"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
            />
          </label>
          {error && (
            <p role="alert" className="rounded-md bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" aria-live="polite" className="rounded-md bg-[#EAF5EE] px-3 py-2 text-sm text-[#187A45]">
              {notice}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#C95712] disabled:opacity-60"
          >
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-[#5A5A5A]">
          Already registered?{" "}
          <Link className="font-bold text-[#171717] underline underline-offset-4" href="/auth/sign-in">
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
