"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToastOnMessage } from "@/components/ui/toast-provider";
import { clearOfflineAccountData } from "@/lib/pwa/offline-data";

export default function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useToastOnMessage(error, "error");

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError("Sign out failed. Please try again.");
        setBusy(false);
        return;
      }
      await clearOfflineAccountData();
      router.replace("/auth/sign-in");
      router.refresh();
    } catch {
      setError("Sign out failed. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={signOut}
        disabled={busy}
        className="rounded-md border border-[#E4E4E1] px-3 py-2 text-sm font-bold text-[#171717] hover:border-[#C95712] disabled:opacity-60"
      >
        {busy ? "Signing out..." : "Sign out"}
      </button>
    </span>
  );
}
