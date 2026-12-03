"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type AdminAccount = {
  id: string;
  full_name: string;
  status: "active" | "suspended" | "locked";
  created_at: string;
};

function AdminAccountRow({ account }: { account: AdminAccount }) {
  const router = useRouter();
  const [role, setRole] = useState<"admin" | "organizer">("admin");
  const [status, setStatus] = useState(account.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/admins/${account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, status }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The account changes could not be saved.");
        return;
      }

      setMessage("Admin account updated.");
      router.refresh();
    } catch {
      setError("The Admin management service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-extrabold">{account.full_name}</h2>
          <p className="mt-1 text-xs text-[#5A5A5A]">
            Created {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(account.created_at))}
          </p>
        </div>
        <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold">ID {account.id.slice(0, 8)}</span>
      </div>

      <form onSubmit={saveAccount} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-bold">
          Role
          <select
            value={role}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (value === "admin" || value === "organizer") setRole(value);
            }}
            className="min-h-11 rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
            disabled={busy}
          >
            <option value="admin">Admin</option>
            <option value="organizer">Organizer</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">
          Account status
          <select
            value={status}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (value === "active" || value === "suspended" || value === "locked") setStatus(value);
            }}
            className="min-h-11 rounded-lg border border-[#E4E4E1] bg-white px-3 font-normal"
            disabled={busy}
          >
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="locked">Locked</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-lg border border-[#E4E4E1] px-4 text-sm font-bold hover:border-[#C95712] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-[#187A45]">{message}</p>}
    </article>
  );
}

export function AdminManagementControls({ accounts }: { accounts: AdminAccount[] }) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [invitationUrl, setInvitationUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setInvitationUrl("");
    try {
      const response = await fetch("/api/v1/chief-admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName, email }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The Admin invitation could not be created.");
        return;
      }
      if (typeof result.data?.invitation_url !== "string") {
        setError("The invitation was created, but its secure link was not returned. Contact support before retrying.");
        router.refresh();
        return;
      }

      setInvitationUrl(result.data.invitation_url);
      setFullName("");
      setEmail("");
      setMessage("Admin invitation created. Deliver this link to the invitee through a secure channel.");
      router.refresh();
    } catch {
      setError("The Admin invitation service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitationUrl);
      setMessage("Invitation link copied. Share it only with the intended Admin.");
      setError("");
    } catch {
      setError("The invitation link could not be copied. Select and copy the link manually.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E4E1] bg-white p-5">
        <h2 className="text-lg font-extrabold">Invite an Admin</h2>
        <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
          The invitation is created by the secured backend. Its link is shown here for secure delivery and is not emailed automatically.
        </p>
        <form onSubmit={createInvitation} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-bold">
            Full name
            <input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              required
              maxLength={120}
              autoComplete="name"
              className="min-h-11 rounded-lg border border-[#E4E4E1] px-3 font-normal"
            />
          </label>
          <label className="grid gap-1 text-sm font-bold">
            Email address
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              className="min-h-11 rounded-lg border border-[#E4E4E1] px-3 font-normal"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 w-fit rounded-lg bg-[#E87524] px-4 text-sm font-bold text-white hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60 sm:col-span-2"
          >
            {busy ? "Creating invitation…" : "Create Admin invitation"}
          </button>
        </form>
        {invitationUrl && (
          <div className="mt-4 space-y-3 rounded-lg bg-[#F7F7F5] p-4">
            <label htmlFor="admin-invitation-link" className="block text-sm font-bold">
              Sensitive invitation link
            </label>
            <input
              id="admin-invitation-link"
              readOnly
              value={invitationUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 w-full rounded-lg border border-[#E4E4E1] bg-white px-3 text-sm"
            />
            <button
              type="button"
              onClick={copyInvitation}
              className="min-h-10 rounded-lg border border-[#E4E4E1] bg-white px-4 text-sm font-bold hover:border-[#C95712]"
            >
              Copy invitation link
            </button>
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="mt-3 text-sm text-[#187A45]">{message}</p>}
      </section>

      <section aria-labelledby="admin-accounts-heading" className="space-y-3">
        <h2 id="admin-accounts-heading" className="text-lg font-extrabold">Current Admin accounts</h2>
        {accounts.length === 0 ? (
          <div className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <p className="font-bold">No Admin accounts yet.</p>
            <p className="mt-1 text-sm text-[#5A5A5A]">Use the invitation form above to add the first Admin.</p>
          </div>
        ) : accounts.map((account) => (
          <div key={account.id} className="divide-y divide-[#E4E4E1] overflow-hidden rounded-xl border border-[#E4E4E1] bg-white">
            <AdminAccountRow account={account} />
          </div>
        ))}
      </section>
    </div>
  );
}
