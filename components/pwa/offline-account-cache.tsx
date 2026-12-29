"use client";

import { useEffect, useState } from "react";
import { saveOfflineSnapshot } from "@/lib/pwa/offline-data";

type OfflineAccountCacheProps = {
  userId: string;
  type: "profile" | "tickets";
  value: unknown;
};

export default function OfflineAccountCache({
  userId,
  type,
  value,
}: OfflineAccountCacheProps) {
  const [saved, setSaved] = useState<boolean | null>(null);

  useEffect(() => {
    setSaved(saveOfflineSnapshot(userId, type, value));
  }, [type, userId, value]);

  return (
    <p className="offline-cache-notice" role="status">
      {saved === null
        ? "Preparing an offline copy on this device..."
        : saved
          ? "This page is saved on this device for offline viewing. Account changes require internet."
          : "This page could not be saved for offline viewing. Check this device's available storage."}
    </p>
  );
}
