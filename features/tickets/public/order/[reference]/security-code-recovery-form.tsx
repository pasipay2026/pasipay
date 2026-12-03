"use client";

import { useState, type FormEvent } from "react";

export function SecurityCodeRecoveryForm({ orderReference }: { orderReference: string }) {
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [confirmSecurityCode, setConfirmSecurityCode] = useState("");
  const [codeRequested, setCodeRequested] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    const phase = codeRequested ? "confirm" : "request";
    if (phase === "confirm" && securityCode !== confirmSecurityCode) {
      setBusy(false);
      setError("The new PIN entries do not match.");
      return;
    }

    try {
      const response = await fetch("/api/v1/public/security-code/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phase,
          order_reference: orderReference,
          phone_e164: phone,
          ...(phase === "confirm" ? { otp, new_security_code: securityCode } : {}),
        }),
      });
      const result: unknown = await response.json();
      const errorMessage = typeof result === "object" && result !== null
        && "error" in result && typeof result.error === "object" && result.error !== null
        && "message" in result.error && typeof result.error.message === "string"
        ? result.error.message
        : "PIN recovery could not be completed.";
      if (!response.ok) {
        setError(errorMessage);
        return;
      }

      const successMessage = typeof result === "object" && result !== null
        && "data" in result && typeof result.data === "object" && result.data !== null
        && "message" in result.data && typeof result.data.message === "string"
        ? result.data.message
        : "PIN recovery request completed.";
      if (phase === "request") {
        setCodeRequested(true);
        setMessage(successMessage);
      } else {
        setComplete(true);
        setMessage(successMessage);
        setOtp("");
        setSecurityCode("");
        setConfirmSecurityCode("");
      }
    } catch {
      setError("The PIN recovery service could not be reached. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-lg border border-[#E4E4E1] bg-[#F7F7F5] p-4" aria-labelledby="pin-recovery-heading">
      <h2 id="pin-recovery-heading" className="font-extrabold">Forgot your ticket PIN?</h2>
      <p className="mt-1 text-sm leading-5 text-[#5A5A5A]">
        Verify the phone number used for this paid order to set a new PIN. Recovery codes expire after five minutes.
      </p>
      {!complete && (
        <form onSubmit={submit} className="mt-4 space-y-3">
          {!codeRequested && (
            <label className="block space-y-1 text-sm font-bold">
              Order phone number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required
                pattern="\+[1-9][0-9]{7,14}"
                title="Use international format, for example +2567XXXXXXXX."
                placeholder="+2567XXXXXXXX"
                className="min-h-11 w-full rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
              />
            </label>
          )}
          {codeRequested && (
            <>
              <label className="block space-y-1 text-sm font-bold">
                Phone verification code
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(event) => setOtp(event.target.value)}
                  required
                  minLength={6}
                  maxLength={6}
                  pattern="[0-9]{6}"
                  className="min-h-11 w-full rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
                />
              </label>
              <label className="block space-y-1 text-sm font-bold">
                New six-digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={securityCode}
                  onChange={(event) => setSecurityCode(event.target.value)}
                  required
                  minLength={6}
                  maxLength={6}
                  pattern="[0-9]{6}"
                  className="min-h-11 w-full rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
                />
              </label>
              <label className="block space-y-1 text-sm font-bold">
                Confirm new PIN
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={confirmSecurityCode}
                  onChange={(event) => setConfirmSecurityCode(event.target.value)}
                  required
                  minLength={6}
                  maxLength={6}
                  pattern="[0-9]{6}"
                  className="min-h-11 w-full rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
                />
              </label>
            </>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-lg bg-[#E87524] px-4 text-sm font-extrabold text-white hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "Please wait…" : codeRequested ? "Verify and update PIN" : "Send verification code"}
          </button>
          {codeRequested && (
            <button
              type="button"
              onClick={() => {
                setOtp("");
                setCodeRequested(false);
                setError("");
                setMessage("");
              }}
              disabled={busy}
              className="ml-3 min-h-11 rounded-lg border border-[#E4E4E1] bg-white px-4 text-sm font-bold disabled:opacity-60"
            >
              Request another code
            </button>
          )}
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-3 text-sm text-[#187A45]">{message}</p>}
    </section>
  );
}
