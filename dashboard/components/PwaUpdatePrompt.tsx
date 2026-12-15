"use client";

import { useEffect, useState } from "react";

export default function PwaUpdatePrompt() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let activeRegistration: ServiceWorkerRegistration | null = null;
    let installingWorker: ServiceWorker | null = null;
    let checkForUpdate: (() => void) | null = null;
    let handleUpdateFound: (() => void) | null = null;
    let handleWorkerStateChange: (() => void) | null = null;
    let disposed = false;

    navigator.serviceWorker.register("/sw.js").then((reg) => {
      if (disposed) return;
      activeRegistration = reg;
      setRegistration(reg);
      reg.update().catch((error) => console.warn("Service worker update check failed:", error));
      checkForUpdate = () => {
        if (document.visibilityState === "visible") {
          reg.update().catch((error) => console.warn("Service worker update check failed:", error));
        }
      };
      document.addEventListener("visibilitychange", checkForUpdate);
      if (reg.waiting) setAvailable(true);
      handleUpdateFound = () => {
        installingWorker = reg.installing;
        if (!installingWorker) return;
        handleWorkerStateChange = () => {
          if (installingWorker?.state === "installed" && navigator.serviceWorker.controller) setAvailable(true);
        };
        installingWorker.addEventListener("statechange", handleWorkerStateChange);
      };
      reg.addEventListener("updatefound", handleUpdateFound);
    }).catch((error) => {
      console.error("Service worker registration failed:", error);
    });

    return () => {
      disposed = true;
      if (activeRegistration && handleUpdateFound) {
        activeRegistration.removeEventListener("updatefound", handleUpdateFound);
      }
      if (installingWorker && handleWorkerStateChange) {
        installingWorker.removeEventListener("statechange", handleWorkerStateChange);
      }
      if (checkForUpdate) document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, []);

  if (!available) return null;
  const applyUpdate = () => {
    const waiting = registration?.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }
    const fallbackTimer = window.setTimeout(() => window.location.reload(), 5000);
    const reloadOnControllerChange = () => {
      window.clearTimeout(fallbackTimer);
      navigator.serviceWorker.removeEventListener("controllerchange", reloadOnControllerChange);
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", reloadOnControllerChange, { once: true });
    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[120] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs text-slate-700 shadow-xl">
      <span>New P2G-NOC version available.</span>
      <button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white" onClick={applyUpdate}>Update now</button>
    </div>
  );
}
