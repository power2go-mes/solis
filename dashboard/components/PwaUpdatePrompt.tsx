"use client";

import { useEffect, useState } from "react";

export default function PwaUpdatePrompt() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let removeVisibilityListener: (() => void) | undefined;
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      setRegistration(reg);
      // Check immediately and whenever the app returns to the foreground so
      // installed PWAs do not remain on an old cached bundle.
      reg.update().catch(() => undefined);
      const checkForUpdate = () => {
        if (document.visibilityState === "visible") reg.update().catch(() => undefined);
      };
      document.addEventListener("visibilitychange", checkForUpdate);
      removeVisibilityListener = () => document.removeEventListener("visibilitychange", checkForUpdate);
      if (reg.waiting) setAvailable(true);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) setAvailable(true);
        });
      });
    }).catch(() => undefined);
    return () => removeVisibilityListener?.();
  }, []);

  if (!available) return null;
  const applyUpdate = () => {
    const waiting = registration?.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }
    let fallbackTimer: number | undefined;
    const reload = () => {
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
    waiting.postMessage({ type: "SKIP_WAITING" });
    // Older browsers may not emit controllerchange reliably.
    fallbackTimer = window.setTimeout(reload, 1500);
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[120] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs text-slate-700 shadow-xl">
      <span>New P2G-NOC version available.</span>
      <button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white" onClick={applyUpdate}>Update now</button>
    </div>
  );
}
