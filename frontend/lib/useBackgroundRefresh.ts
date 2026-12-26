"use client";

import { useEffect } from "react";

export function useBackgroundRefresh(refresh: () => Promise<void>, intervalMs: number) {
  useEffect(() => {
    let running = false;
    const tick = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        await refresh();
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, intervalMs]);
}
