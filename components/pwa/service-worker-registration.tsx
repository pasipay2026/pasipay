"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  getNextPwaPrompt,
  getNextPwaPromptTime,
  snoozePwaPrompt,
  type PwaPromptKind,
  type PwaPromptSnoozes,
} from "@/lib/pwa/prompt-snooze";
import { getOfflineWorkspaceLabel } from "@/lib/pwa/offline-navigation";

const snoozeStorageKeys: Record<PwaPromptKind, string> = {
  install: "pasipay:pwa:install-snoozed-until",
  update: "pasipay:pwa:update-snoozed-until",
};

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function ServiceWorkerRegistration() {
  const [offline, setOffline] = useState(false);
  const [offlineWorkspaceNotice, setOfflineWorkspaceNotice] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installInstructions, setInstallInstructions] = useState(false);
  const [iosInstall, setIosInstall] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [activePrompt, setActivePrompt] = useState<PwaPromptKind | null>(null);
  const [snoozes, setSnoozes] = useState<PwaPromptSnoozes>({ install: 0, update: 0 });
  const [snoozesLoaded, setSnoozesLoaded] = useState(false);
  const updateDialogRef = useRef<HTMLDialogElement>(null);
  const shouldReloadForUpdateRef = useRef(false);

  useEffect(() => {
    try {
      const installUntil = Number(localStorage.getItem(snoozeStorageKeys.install) || 0);
      const updateUntil = Number(localStorage.getItem(snoozeStorageKeys.update) || 0);
      setSnoozes({
        install: Number.isFinite(installUntil) ? installUntil : 0,
        update: Number.isFinite(updateUntil) ? updateUntil : 0,
      });
    } catch (error) {
      console.error("PasiPay could not read update prompt preferences.", error);
    } finally {
      setSnoozesLoaded(true);
    }

    const updateNetworkStatus = () => {
      const isOffline = !navigator.onLine;
      setOffline(isOffline);
      if (!isOffline) setOfflineWorkspaceNotice(null);
    };
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setIosInstall(false);
      setInstallInstructions(false);
      setActivePrompt((current) => current === "install" ? null : current);
    };
    const handleOfflineWorkspaceNavigation = (event: MouseEvent) => {
      if (
        navigator.onLine
        || event.defaultPrevented
        || event.button !== 0
        || event.metaKey
        || event.ctrlKey
        || event.shiftKey
        || event.altKey
        || !(event.target instanceof Element)
      ) {
        return;
      }
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) {
        return;
      }
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      const workspace = getOfflineWorkspaceLabel(destination.pathname);
      if (!workspace) {
        setOfflineWorkspaceNotice(null);
        return;
      }
      event.preventDefault();
      setOfflineWorkspaceNotice(`${workspace} pages aren't available offline. Reconnect to access this workspace.`);
    };
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let registration: ServiceWorkerRegistration | null = null;
    let installingWorker: ServiceWorker | null = null;
    let updateCheckTimer: number | null = null;
    let disposed = false;
    function checkForUpdates() {
      if (disposed || !registration || !navigator.onLine) return;
      void registration.update()
        .then(() => {
          if (registration?.waiting) setUpdateAvailable(true);
        })
        .catch((error: unknown) => {
          console.error("PasiPay could not check for an update.", error);
        });
    }
    const handleOnline = () => {
      updateNetworkStatus();
      checkForUpdates();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") checkForUpdates();
    };

    updateNetworkStatus();
    setIosInstall(isIos && !isStandalone);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", updateNetworkStatus);
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    document.addEventListener("click", handleOfflineWorkspaceNavigation, true);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (!("serviceWorker" in navigator)) {
      return () => {
        disposed = true;
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", updateNetworkStatus);
        window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
        window.removeEventListener("appinstalled", handleInstalled);
        document.removeEventListener("click", handleOfflineWorkspaceNavigation, true);
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      };
    }

    const handleControllerChange = () => {
      if (shouldReloadForUpdateRef.current) window.location.reload();
    };
    const handleInstallingStateChange = () => {
      if (installingWorker?.state === "installed" && navigator.serviceWorker.controller) {
        setUpdateAvailable(true);
      }
    };
    const handleUpdateFound = () => {
      installingWorker = registration?.installing ?? null;
      installingWorker?.addEventListener("statechange", handleInstallingStateChange);
    };

    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((nextRegistration) => {
        if (disposed) return;
        registration = nextRegistration;
        registration.addEventListener("updatefound", handleUpdateFound);
        if (registration.waiting) setUpdateAvailable(true);
        checkForUpdates();
        updateCheckTimer = window.setInterval(checkForUpdates, 60 * 60 * 1000);
      })
      .catch((error: unknown) => {
        console.error("PasiPay offline support could not be enabled.", error);
      });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", updateNetworkStatus);
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
      document.removeEventListener("click", handleOfflineWorkspaceNavigation, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      registration?.removeEventListener("updatefound", handleUpdateFound);
      installingWorker?.removeEventListener("statechange", handleInstallingStateChange);
      if (updateCheckTimer !== null) window.clearInterval(updateCheckTimer);
    };
  }, []);

  useEffect(() => {
    const dialog = updateDialogRef.current;
    if (!dialog) return;
    if (activePrompt && !dialog.open) dialog.showModal();
    if (!activePrompt && dialog.open) dialog.close();
  }, [activePrompt]);

  useEffect(() => {
    if (!snoozesLoaded) return;

    const installAvailable = Boolean(installPrompt || iosInstall);
    const activeAvailable = activePrompt === "update"
      ? updateAvailable
      : activePrompt === "install"
        ? installAvailable
        : false;
    if (activePrompt && !activeAvailable) {
      setActivePrompt(null);
      return;
    }
    if (activePrompt) return;

    const prompt = getNextPwaPrompt(updateAvailable, installAvailable, snoozes, Date.now());
    if (prompt) {
      setInstallInstructions(false);
      setActivePrompt(prompt);
      return;
    }

    const nextPromptTime = getNextPwaPromptTime(updateAvailable, installAvailable, snoozes, Date.now());
    if (nextPromptTime === null) return;
    const timer = window.setTimeout(
      () => setSnoozes((current) => ({ ...current })),
      Math.max(0, nextPromptTime - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [activePrompt, installPrompt, iosInstall, snoozes, snoozesLoaded, updateAvailable]);

  async function installApp() {
    if (!installPrompt) {
      setInstallInstructions(true);
      return;
    }
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
      setActivePrompt(null);
    } catch (error) {
      console.error("PasiPay could not open the browser install prompt.", error);
    }
  }

  function dismissActivePrompt() {
    if (!activePrompt) return;
    const nextSnoozes = snoozePwaPrompt(snoozes, activePrompt, Date.now());
    try {
      localStorage.setItem(snoozeStorageKeys[activePrompt], String(nextSnoozes[activePrompt]));
    } catch (error) {
      console.error("PasiPay could not save the prompt reminder preference.", error);
    }
    setSnoozes(nextSnoozes);
    setInstallInstructions(false);
    setActivePrompt(null);
  }

  async function updateApp() {
    try {
      const registration = await navigator.serviceWorker?.getRegistration("/");
      if (!registration?.waiting) {
        setUpdateAvailable(false);
        return;
      }
      shouldReloadForUpdateRef.current = true;
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
    } catch (error) {
      console.error("PasiPay could not apply the available update.", error);
    }
  }

  if (!offline && !installPrompt && !iosInstall && !updateAvailable) return null;

  return (
    <>
      {offline && (
        <aside className="pwa-status" aria-live="polite">
          <p>
            You're offline. Saved events, profile, and ticket information is available on this device; payments and account changes need internet.
          </p>
          {offlineWorkspaceNotice && <p className="pwa-offline-navigation-message">{offlineWorkspaceNotice}</p>}
        </aside>
      )}
      <dialog
        ref={updateDialogRef}
        className="pwa-update-dialog"
        aria-labelledby="pwa-update-title"
        aria-describedby="pwa-update-description"
        onCancel={(event) => {
          event.preventDefault();
          dismissActivePrompt();
        }}
        onClose={() => setActivePrompt(null)}
      >
        {activePrompt === "update" && (
          <>
            <Image className="pwa-prompt-logo" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
            <p className="eyebrow">PasiPay update</p>
            <h2 id="pwa-update-title">A new version is ready</h2>
            <p id="pwa-update-description">
              Update now to use the latest version of PasiPay. The page will reload after updating.
            </p>
            <div className="pwa-update-actions">
              <button type="button" className="pwa-update-later" onClick={dismissActivePrompt}>
                Later
              </button>
              <button type="button" className="pwa-status-action" onClick={() => void updateApp()}>
                Update now
              </button>
            </div>
          </>
        )}
        {activePrompt === "install" && (
          <>
            <Image className="pwa-prompt-logo" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
            <p className="eyebrow">PasiPay app</p>
            <h2 id="pwa-update-title">Install PasiPay</h2>
            <p id="pwa-update-description">
              {iosInstall
                ? installInstructions
                  ? 'In Safari, tap Share, then choose "Add to Home Screen".'
                  : "Add PasiPay to your home screen for quick access to your tickets."
                : "Install PasiPay for quick access to your events and tickets."}
            </p>
            <div className="pwa-update-actions">
              <button type="button" className="pwa-update-later" onClick={dismissActivePrompt}>
                Later
              </button>
              {iosInstall ? (
                !installInstructions && (
                  <button
                    type="button"
                    className="pwa-status-action"
                    onClick={() => setInstallInstructions(true)}
                  >
                    Show install steps
                  </button>
                )
              ) : (
                <button type="button" className="pwa-status-action" onClick={() => void installApp()}>
                  Install app
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
