"use client";

import { useEffect, useRef, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function ServiceWorkerRegistration() {
  const [offline, setOffline] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installInstructions, setInstallInstructions] = useState(false);
  const [iosInstall, setIosInstall] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const updateDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const updateNetworkStatus = () => setOffline(!navigator.onLine);
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setIosInstall(false);
      setInstallInstructions(false);
    };
    const handleOfflineNavigation = (event: MouseEvent) => {
      if (navigator.onLine || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) {
        return;
      }
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      event.preventDefault();
      window.location.assign(destination.href);
    };
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;

    updateNetworkStatus();
    setIosInstall(isIos && !isStandalone);
    window.addEventListener("online", updateNetworkStatus);
    window.addEventListener("offline", updateNetworkStatus);
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    document.addEventListener("click", handleOfflineNavigation, true);

    if (!("serviceWorker" in navigator)) {
      return () => {
        window.removeEventListener("online", updateNetworkStatus);
        window.removeEventListener("offline", updateNetworkStatus);
        window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
        window.removeEventListener("appinstalled", handleInstalled);
        document.removeEventListener("click", handleOfflineNavigation, true);
      };
    }

    let registration: ServiceWorkerRegistration | null = null;
    let installingWorker: ServiceWorker | null = null;
    let shouldReloadForUpdate = false;
    const handleControllerChange = () => {
      if (shouldReloadForUpdate) window.location.reload();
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
        registration = nextRegistration;
        registration.addEventListener("updatefound", handleUpdateFound);
        if (registration.waiting) setUpdateAvailable(true);
      })
      .catch((error: unknown) => {
        console.error("PasiPay offline support could not be enabled.", error);
      });

    return () => {
      window.removeEventListener("online", updateNetworkStatus);
      window.removeEventListener("offline", updateNetworkStatus);
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
      document.removeEventListener("click", handleOfflineNavigation, true);
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      registration?.removeEventListener("updatefound", handleUpdateFound);
      installingWorker?.removeEventListener("statechange", handleInstallingStateChange);
    };
  }, []);

  useEffect(() => {
    const dialog = updateDialogRef.current;
    if (!dialog) return;
    if (updateAvailable && !dialog.open) dialog.showModal();
    if (!updateAvailable && dialog.open) dialog.close();
  }, [updateAvailable]);

  async function installApp() {
    if (!installPrompt) {
      setInstallInstructions(true);
      return;
    }
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      console.error("PasiPay could not open the browser install prompt.", error);
    } finally {
      setInstallPrompt(null);
    }
  }

  async function updateApp() {
    try {
      const registration = await navigator.serviceWorker?.getRegistration("/");
      if (!registration?.waiting) {
        setUpdateAvailable(false);
        return;
      }
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
    } catch (error) {
      console.error("PasiPay could not apply the available update.", error);
    }
  }

  if (!offline && !installPrompt && !iosInstall && !updateAvailable) return null;

  return (
    <>
      {(offline || installPrompt || iosInstall) && (
        <aside className="pwa-status" aria-live="polite">
          {offline && (
            <p>
              You're offline. Previously saved profile and ticket information is available on this device; payments and account changes need internet.
            </p>
          )}
          {(installPrompt || iosInstall) && (
            <button type="button" className="pwa-status-action" onClick={() => void installApp()}>
              Install PasiPay
            </button>
          )}
          {installInstructions && (
            <p>To install, open your browser menu and choose "Add to Home Screen" or "Install app".</p>
          )}
        </aside>
      )}
      {updateAvailable && (
        <dialog
          ref={updateDialogRef}
          className="pwa-update-dialog"
          aria-labelledby="pwa-update-title"
          aria-describedby="pwa-update-description"
          onCancel={() => setUpdateAvailable(false)}
          onClose={() => setUpdateAvailable(false)}
        >
          <p className="eyebrow">PasiPay update</p>
          <h2 id="pwa-update-title">A new version is ready</h2>
          <p id="pwa-update-description">
            Update now to use the latest version of PasiPay. The page will reload after updating.
          </p>
          <div className="pwa-update-actions">
            <button
              type="button"
              className="pwa-update-later"
              onClick={() => setUpdateAvailable(false)}
            >
              Later
            </button>
            <button type="button" className="pwa-status-action" onClick={() => void updateApp()}>
              Update now
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
