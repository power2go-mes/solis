"use client";

import { useEffect, useState } from "react";

export default function PwaUpdatePrompt() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      setRegistration(reg);
      if (reg.waiting) setAvailable(true);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) setAvailable(true);
        });
      });
    }).catch(() => undefined);
  }, []);

  if (!available) return null;
  return (
    <div className="fixed bottom-4 left-4 right-4 z-[120] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs text-slate-700 shadow-xl">
      <span>New P2G-NOC version available.</span>
      <button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white" onClick={() => { registration?.waiting?.postMessage({ type: "SKIP_WAITING" }); window.location.reload(); }}>Update now</button>
    </div>
  );
}
