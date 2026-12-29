"use client";

import { useEffect, useState } from "react";

export default function OfflineEventsNotice() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const updateNetworkStatus = () => setOffline(!navigator.onLine);
    updateNetworkStatus();
    window.addEventListener("online", updateNetworkStatus);
    window.addEventListener("offline", updateNetworkStatus);
    return () => {
      window.removeEventListener("online", updateNetworkStatus);
      window.removeEventListener("offline", updateNetworkStatus);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="offline-events-notice" role="status" aria-live="polite">
      <strong>You&apos;re offline.</strong>
      <span> Showing saved event information. Booking and payments need an internet connection.</span>
    </div>
  );
}
