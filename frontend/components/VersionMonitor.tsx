"use client";

import { useEffect, useRef } from "react";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

type VersionResponse = {
  frontendVersion?: string;
};

export default function VersionMonitor() {
  const currentFrontendVersion = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    const checkVersion = async () => {
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as VersionResponse;
        if (!active || !data.frontendVersion) return;

        if (currentFrontendVersion.current === null) {
          currentFrontendVersion.current = data.frontendVersion;
          return;
        }

        if (currentFrontendVersion.current !== data.frontendVersion) {
          window.location.reload();
        }
      } catch {
        // Version checks are best-effort and must never interrupt the dashboard.
      }
    };

    void checkVersion();
    const timer = window.setInterval(() => void checkVersion(), CHECK_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
