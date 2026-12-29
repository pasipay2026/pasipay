"use client";

import { useEffect } from "react";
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
  useEffect(() => {
    saveOfflineSnapshot(userId, type, value);
  }, [type, userId, value]);

  return null;
}
