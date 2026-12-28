"use client";

import { useState, type FormEvent } from "react";

type PayoutMethod = "bank" | "paypal" | "mobile_money";
type MobileMoneyProvider = "mtn_momo" | "airtel_momo";

export function PayoutDestinationForm() {
  const [method, setMethod] = useState<PayoutMethod>("bank");
  const [country, setCountry] = useState<"UG" | "NG">("UG");
  const [provider, setProvider] = useState<MobileMoneyProvider>("mtn_momo");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setStatus("submitting");
    setMessage("");
    try {
      const response = await fetch("/api/v1/organizer/payout-destination", {
        method: "POST",
        body: new FormData(formElement),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const errorMessage = result
          && typeof result === "object"
          && "error" in result
          && result.error
          && typeof result.error === "object"
          && "message" in result.error
          && typeof result.error.message === "string"
          ? result.error.message
          : "Payout details could not be submitted.";
        setStatus("error");
        setMessage(errorMessage);
        return;
      }
      setStatus("success");
      setMessage("Payout details submitted. They are pending separate Chief Admin review.");
      formElement.reset();
    } catch {
      setStatus("error");
      setMessage("The payout service could not be reached. Your details were not confirmed as submitted.");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border border-[#E4E4E1] bg-white p-5">
      <div>
        <h3 className="font-extrabold">Submit payout details</h3>
        <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
          Choose one payout method. Details are encrypted before storage and reviewed by Chief Admin. The full destination is not shown again after submission.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-bold">
          Payout method
          <select
            value={method}
            onChange={(event) => {
              const nextMethod = event.target.value as PayoutMethod;
              setMethod(nextMethod);
              if (nextMethod === "mobile_money") setCountry("UG");
            }}
            className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
          >
            <option value="bank">Bank account</option>
            <option value="paypal">PayPal</option>
            <option value="mobile_money">Mobile Money</option>
          </select>
        </label>

        {method === "bank" && (
          <>
            <label className="space-y-1 text-sm font-bold">
              Country
              <select
                name="payout_country"
                value={country}
                onChange={(event) => setCountry(event.target.value as "UG" | "NG")}
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
              >
                <option value="UG">Uganda</option>
                <option value="NG">Nigeria</option>
              </select>
            </label>
            <input type="hidden" name="payout_destination_type" value="bank" />
            <label className="space-y-1 text-sm font-bold">
              Bank code
              <input
                name="payout_bank_code"
                required
                maxLength={32}
                autoComplete="off"
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
                placeholder="Enter your bank code"
              />
              <span className="block text-xs font-normal text-[#5A5A5A]">Use the bank code without spaces.</span>
            </label>
            <label className="space-y-1 text-sm font-bold">
              Bank account number
              <input
                name="account_number"
                type="text"
                required
                maxLength={34}
                autoComplete="off"
                inputMode="numeric"
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
                placeholder="Account number"
              />
            </label>
          </>
        )}

        {method === "paypal" && (
          <>
            <input type="hidden" name="payout_country" value="UG" />
            <input type="hidden" name="payout_destination_type" value="paypal" />
            <input type="hidden" name="payout_bank_code" value="" />
            <label className="space-y-1 text-sm font-bold">
              PayPal email address
              <input
                name="account_number"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
                placeholder="name@example.com"
              />
            </label>
          </>
        )}

        {method === "mobile_money" && (
          <>
            <input type="hidden" name="payout_country" value="UG" />
            <input type="hidden" name="payout_destination_type" value={provider} />
            <input type="hidden" name="payout_bank_code" value={provider === "mtn_momo" ? "MTN" : "AIRTEL"} />
            <label className="space-y-1 text-sm font-bold">
              Mobile Money provider
              <select
                value={provider}
                onChange={(event) => setProvider(event.target.value as MobileMoneyProvider)}
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
              >
                <option value="mtn_momo">MTN Mobile Money</option>
                <option value="airtel_momo">Airtel Money</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-bold">
              Mobile Money number
              <input
                name="account_number"
                type="tel"
                required
                maxLength={18}
                autoComplete="tel"
                inputMode="tel"
                className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
                placeholder="+256…"
              />
            </label>
          </>
        )}
      </div>
      <button
        type="submit"
        disabled={status === "submitting" || status === "success"}
        className="rounded-lg bg-[#E87524] px-5 py-3 font-extrabold text-white hover:bg-[#C95712] disabled:opacity-60"
      >
        {status === "submitting" ? "Submitting securely…" : status === "success" ? "Submitted" : "Submit payout details"}
      </button>
      {message && (
        <p role={status === "error" ? "alert" : "status"} className="text-sm leading-6 text-[#5A5A5A]">
          {message}
        </p>
      )}
    </form>
  );
}
