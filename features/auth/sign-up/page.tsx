"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";

type SignUpRole = "attendee" | "organizer" | "usher";

export default function SignUpPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [role, setRole] = useState<SignUpRole>("attendee");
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
    const organizerCode = String(form.get("organizerCode") ?? "").trim().toUpperCase();

    if (password.length < 6 || password !== confirmation) {
      setError("Use at least 6 characters and ensure both passwords match.");
      setSubmitting(false);
      return;
    }
    if (role === "usher" && !/^ORG-[A-F0-9]{16}$/.test(organizerCode)) {
      setError("Enter the Organizer ID provided by the Organizer.");
      setSubmitting(false);
      return;
    }

    try {
      const response = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          password,
          role,
          organizerCode: role === "usher" ? organizerCode : undefined,
          next: new URLSearchParams(window.location.search).get("next"),
        }),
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

      const redirectTo = payload && typeof payload === "object"
        && "redirectTo" in payload && typeof payload.redirectTo === "string"
        ? payload.redirectTo
        : role === "organizer" ? "/organizer" : role === "usher" ? "/usher" : "/my-tickets";
      router.replace(redirectTo);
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
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">PasiPay account</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Create an account</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
          Choose how you will use PasiPay. Usher access is approved by the Organizer you select.
        </p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold">
            Account type
            <select
              name="role"
              value={role}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "attendee" || value === "organizer" || value === "usher") setRole(value);
              }}
              className="mt-2 w-full rounded-md border border-[#E4E4E1] bg-white px-3 py-2.5 outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
            >
              <option value="attendee">Attendee</option>
              <option value="organizer">Organizer</option>
              <option value="usher">Usher</option>
            </select>
          </label>
          {role === "usher" && (
            <label className="block text-sm font-bold">
              Organizer ID
              <input
                name="organizerCode"
                required
                maxLength={20}
                autoComplete="off"
                placeholder="ORG-1234567890ABCDEF"
                className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 uppercase outline-none focus:border-[#E87524] focus:ring-2 focus:ring-[#E87524]/20"
              />
              <span className="mt-1 block font-normal text-[#5A5A5A]">Ask the Organizer for their ID. They must approve your request and assign you to active events before you can check in.</span>
            </label>
          )}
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
              minLength={6}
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
              minLength={6}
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
