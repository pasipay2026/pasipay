"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToastOnMessage } from "@/components/ui/toast-provider";
import { clearOfflineAccountData } from "@/lib/pwa/offline-data";

export default function SignOutButton() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  useToastOnMessage(error, "error");

  async function signOut() {
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError("You could not be signed out. Please try again.");
        return;
      }
      await clearOfflineAccountData();
      router.replace("/");
      router.refresh();
    } catch {
      setError("You could not be signed out. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <button type="button" className="secondary-button inline-flex items-center gap-2" onClick={() => void signOut()} disabled={submitting}>
        <LogOut size={16} aria-hidden="true" />
        {submitting ? "Signing out..." : "Sign out"}
      </button>
    </div>
  );
}
