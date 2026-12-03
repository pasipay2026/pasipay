"use client";

import { useState, type FormEvent } from "react";

const documentFields = [
  { name: "identity_document", label: "National ID, passport, or director ID", required: true },
  { name: "payout_proof", label: "Proof of payout-account ownership", required: true },
  { name: "business_registration", label: "Certificate of incorporation (businesses)", required: false },
  { name: "beneficial_ownership", label: "Beneficial-ownership evidence (if needed)", required: false },
] as const;

export function KycSubmissionForm() {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setStatus("submitting");
    setMessage("");
    const formData = new FormData(formElement);
    try {
      const response = await fetch("/api/v1/organizer/payout-account", {
        method: "POST",
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) {
        setStatus("error");
        setMessage(result.error?.message ?? "The secure KYC submission failed.");
        return;
      }
      setStatus("success");
      setMessage("KYC documents submitted securely. Chief Admin review is pending.");
      formElement.reset();
    } catch {
      setStatus("error");
      setMessage("The KYC service could not be reached. Your information was not confirmed as submitted.");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border border-[#E4E4E1] bg-white p-5">
      <div>
        <h3 className="font-extrabold">Submit KYC and payout details</h3>
        <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
          Documents are private, limited to you and Chief Admin reviewers, and retained for seven years after closure or final settlement. Rejected documents are purged after 30 days.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-bold">
          Legal entity
          <select name="legal_entity_type" required className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal">
            <option value="individual">Individual</option>
            <option value="registered_business">Registered business</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-bold">
          Legal name
          <input name="legal_name" required maxLength={200} autoComplete="organization" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
        <label className="space-y-1 text-sm font-bold">
          NIN, passport, or registration number
          <input name="identity_number" required minLength={4} maxLength={64} autoComplete="off" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
        <label className="space-y-1 text-sm font-bold">
          URA TIN (required for registered businesses)
          <input name="ura_tin" maxLength={64} autoComplete="off" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
        <label className="space-y-1 text-sm font-bold">
          Payout destination
          <select name="payout_destination_type" required className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal">
            <option value="bank">Ugandan bank</option>
            <option value="mtn_momo">MTN Mobile Money</option>
            <option value="airtel_momo">Airtel Mobile Money</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-bold">
          Bank/operator code
          <input name="account_bank" required maxLength={32} placeholder="Bank code, MTN, or AIRTEL" autoComplete="off" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
        <label className="space-y-1 text-sm font-bold">
          Account number or Mobile Money MSISDN
          <input name="account_number" required minLength={6} maxLength={34} autoComplete="off" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
        <label className="space-y-1 text-sm font-bold">
          Bank branch code (bank accounts)
          <input name="branch_code" maxLength={32} autoComplete="off" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {documentFields.map((field) => (
          <label key={field.name} className="space-y-1 text-sm font-bold">
            {field.label}
            <input
              name={field.name}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              required={field.required}
              className="block w-full rounded-lg border border-[#E4E4E1] p-3 text-sm font-normal"
            />
            <span className="block text-xs font-normal text-[#5A5A5A]">PDF, JPG, or PNG; maximum 5 MB.</span>
          </label>
        ))}
      </div>
      <button
        type="submit"
        disabled={status === "submitting"}
        className="rounded-lg bg-[#E87524] px-5 py-3 font-extrabold text-white hover:bg-[#C95712] disabled:opacity-60"
      >
        {status === "submitting" ? "Submitting securely…" : "Submit KYC"}
      </button>
      {message && (
        <p role={status === "error" ? "alert" : "status"} className="text-sm leading-6 text-[#5A5A5A]">
          {message}
        </p>
      )}
    </form>
  );
}
