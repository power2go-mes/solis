"use client";

import { useEffect } from "react";

export default function PwaServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let checkForUpdate: (() => void) | null = null;
    let disposed = false;

    navigator.serviceWorker.register("/sw.js").then((reg) => {
      if (disposed) return;
      reg.update().catch((error) => console.warn("Service worker update check failed:", error));
      checkForUpdate = () => {
        if (document.visibilityState === "visible") {
          reg.update().catch((error) => console.warn("Service worker update check failed:", error));
        }
      };
      document.addEventListener("visibilitychange", checkForUpdate);
    }).catch((error) => {
      console.error("Service worker registration failed:", error);
    });

    return () => {
      disposed = true;
      if (checkForUpdate) document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, []);

  return null;
}
