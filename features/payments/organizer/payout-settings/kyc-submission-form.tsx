"use client";

import { useState, type FormEvent } from "react";

export function KycSubmissionForm() {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [legalName, setLegalName] = useState("");
  const [entityType, setEntityType] = useState<"individual" | "registered_business">("individual");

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
      setLegalName("");
      setEntityType("individual");
    } catch {
      setStatus("error");
      setMessage("The KYC service could not be reached. Your information was not confirmed as submitted.");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border border-[#E4E4E1] bg-white p-5">
      <div>
        <h3 className="font-extrabold">Submit KYC documents</h3>
        <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
          Documents are private, limited to you and Chief Admin reviewers, and retained for seven years after closure or final settlement. Rejected documents are purged after 30 days.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-bold">
          Legal entity
          <select
            name="legal_entity_type"
            required
            value={entityType}
            onChange={(event) => setEntityType(event.target.value as "individual" | "registered_business")}
            className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
          >
            <option value="individual">Individual</option>
            <option value="registered_business">Registered business</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-bold">
          {entityType === "individual" ? "Name exactly as shown on National ID" : "Registered business name"}
          <input
            name="legal_name"
            required
            maxLength={200}
            autoComplete={entityType === "individual" ? "name" : "organization"}
            value={legalName}
            onChange={(event) => setLegalName(event.target.value)}
            className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
          />
        </label>
        <label className="space-y-1 text-sm font-bold">
          National Identification Number (NIN)
          <input name="nin" required minLength={4} maxLength={64} autoComplete="off" placeholder="Enter the organiser's NIN" className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-bold">
          Front of National ID
          <input
            name="national_id_front"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            required
            className="block w-full rounded-lg border border-[#E4E4E1] p-3 text-sm font-normal"
          />
          <span className="block text-xs font-normal text-[#5A5A5A]">Clear front side; PDF, JPG, or PNG; maximum 5 MB.</span>
        </label>
        <label className="space-y-1 text-sm font-bold">
          Back of National ID
          <input
            name="national_id_back"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            required
            className="block w-full rounded-lg border border-[#E4E4E1] p-3 text-sm font-normal"
          />
          <span className="block text-xs font-normal text-[#5A5A5A]">Clear back side; PDF, JPG, or PNG; maximum 5 MB.</span>
        </label>
        {entityType === "registered_business" && (
          <label className="space-y-1 text-sm font-bold">
            Certificate of incorporation
            <input
              name="certificate_of_incorporation"
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              required
              className="block w-full rounded-lg border border-[#E4E4E1] p-3 text-sm font-normal"
            />
            <span className="block text-xs font-normal text-[#5A5A5A]">Official certificate; PDF, JPG, or PNG; maximum 5 MB.</span>
          </label>
        )}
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
