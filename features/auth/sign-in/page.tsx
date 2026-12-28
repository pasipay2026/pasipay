"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          next: new URLSearchParams(window.location.search).get("next"),
        }),
      });
      const data: unknown = await response.json();

      if (!response.ok) {
        setError(getApiErrorMessage(data, "Sign-in failed. Please try again."));
        return;
      }

      const payload = getApiData(data);
      if (
        payload &&
        typeof payload === "object" &&
        "redirectTo" in payload &&
        typeof payload.redirectTo === "string"
      ) {
        router.replace(payload.redirectTo);
        router.refresh();
      } else {
        setError("Sign-in completed but the account response was invalid. Refresh and try again.");
      }
    } catch {
      setError("Sign-in could not be completed. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-md rounded-xl border border-[#E4E4E1] bg-white p-6 sm:p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">
          PasiPay access
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
          Attendees, Organizers, and Ushers can sign in to their PasiPay accounts.
        </p>

        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold">
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524]"
              required
            />
          </label>
          <label className="block text-sm font-bold">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 outline-none focus:border-[#E87524]"
              required
            />
          </label>
          {error && (
            <p role="alert" className="rounded-md bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white disabled:opacity-60"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap justify-between gap-3 text-sm">
          <Link href="/auth/sign-up" className="font-bold underline underline-offset-4">
            Create an account
          </Link>
          <Link href="/auth/forgot-password" className="font-bold underline underline-offset-4">
            Forgot password
          </Link>
        </div>
      </section>
    </main>
  );
}
