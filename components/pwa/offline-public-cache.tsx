"use client";

import { useEffect } from "react";
import {
  saveOfflinePublicSnapshot,
  type OfflinePublicSnapshot,
} from "@/lib/pwa/offline-data";

export default function OfflinePublicCache({
  snapshot,
}: {
  snapshot: OfflinePublicSnapshot;
}) {
  useEffect(() => {
    saveOfflinePublicSnapshot(snapshot);
  }, [snapshot]);

  return null;
}
