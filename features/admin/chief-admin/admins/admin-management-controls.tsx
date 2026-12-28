"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { UserRound, Users } from "lucide-react";

type AdminAccount = {
  id: string;
  full_name: string;
  role: "attendee" | "organizer" | "usher" | "admin" | "chief_admin";
  admin_previous_role: "attendee" | "organizer" | "usher" | null;
  created_at: string;
};

const roleLabels = {
  attendee: "Attendee",
  organizer: "Organizer",
  usher: "Usher",
} as const;

function isRestoredRole(value: unknown): value is keyof typeof roleLabels {
  return value === "attendee" || value === "organizer" || value === "usher";
}

function AdminAccountRow({
  account,
  onRemoved,
}: {
  account: AdminAccount;
  onRemoved: (role: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function removeFromAdmin() {
    const restoreRole = account.admin_previous_role ?? "attendee";
    if (!window.confirm(
      `Remove ${account.full_name} from Admin? Their role will be restored to ${roleLabels[restoreRole]}, and their account status will remain unchanged.`,
    )) return;

    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/chief-admin/admins/${account.id}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The Admin role could not be removed.");
        return;
      }

      const restoredRole = result.data?.role;
      onRemoved(isRestoredRole(restoredRole)
        ? roleLabels[restoredRole]
        : roleLabels.attendee);
      router.refresh();
    } catch {
      setError("The Admin account service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="admin-account-card">
      <div className="admin-account-card-heading">
        <span className="admin-account-avatar" aria-hidden="true">
          {(account.full_name || "A").slice(0, 2).toUpperCase()}
        </span>
        <div className="admin-account-name">
          <h2>{account.full_name}</h2>
          <p>
            Created {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(account.created_at))}
          </p>
        </div>
        <div className="admin-account-identity-meta">
          <span className="admin-account-id">ID {account.id.slice(0, 8).toUpperCase()}</span>
          <span className={`admin-account-role is-${account.role}`}>
            {account.role === "chief_admin" ? "Chief Admin" : "Admin"}
          </span>
        </div>
      </div>

      {account.role === "admin" && (
        <button
          type="button"
          onClick={() => void removeFromAdmin()}
          disabled={busy}
          className="admin-account-remove"
        >
          {busy ? "Removing…" : "Remove from Admin"}
        </button>
      )}
      {error && <p role="alert" className="admin-account-feedback is-error">{error}</p>}
    </article>
  );
}

export function AdminManagementControls({ accounts }: { accounts: AdminAccount[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function handleAccountRemoved(restoredRole: string) {
    setError("");
    setMessage(`Admin access removed. The account's role was restored to ${restoredRole}; its status was unchanged.`);
  }

  async function promoteExistingAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/v1/chief-admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The registered account could not be promoted.");
        return;
      }

      setEmail("");
      setMessage("Registered account promoted to Admin. The account's existing status was not changed.");
      router.refresh();
    } catch {
      setError("The Admin account service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-account-management">
      <section className="admin-account-promote">
        <div className="admin-account-section-heading">
          <span><UserRound aria-hidden="true" /></span>
          <div><p>Registered users only</p><h2>Promote to Admin</h2></div>
        </div>
        <p className="admin-account-promote-copy">
          Enter the email address already registered with PasiPay. Only the account role changes; its current access status and sign-in details stay the same.
        </p>
        <form onSubmit={promoteExistingAccount} className="admin-account-promote-form">
          <label>
            Registered email address
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              placeholder="name@example.com"
              disabled={busy}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !email.trim()}
            className="admin-account-promote-submit"
          >
            {busy ? "Promoting account…" : "Promote to Admin"}
          </button>
        </form>
        {error && <p role="alert" className="admin-account-feedback is-error">{error}</p>}
        {message && <p role="status" className="admin-account-feedback is-success">{message}</p>}
      </section>

      <section aria-labelledby="admin-accounts-heading" className="admin-account-list-section">
        <div className="admin-account-list-heading">
          <span><Users aria-hidden="true" /></span>
          <div>
            <p>Access directory</p>
            <h2 id="admin-accounts-heading">Current administrative accounts</h2>
          </div>
          <strong>{accounts.length}</strong>
        </div>
        {accounts.length === 0 ? (
          <div className="admin-account-empty">
            <p>No Admin accounts yet.</p>
            <span>Promote a registered PasiPay account using its email address above.</span>
          </div>
        ) : accounts.map((account) => (
          <div key={account.id} className="admin-account-list-item">
            <AdminAccountRow account={account} onRemoved={handleAccountRemoved} />
          </div>
        ))}
      </section>
    </div>
  );
}
