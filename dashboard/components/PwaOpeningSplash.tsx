"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

export default function PwaOpeningSplash() {
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const mobile = window.matchMedia("(max-width: 767px)").matches;

    if (!standalone || !mobile) return;

    const startTimer = window.requestAnimationFrame(() => setVisible(true));
    const exitTimer = window.setTimeout(() => setExiting(true), 1450);
    const removeTimer = window.setTimeout(() => setVisible(false), 1770);

    return () => {
      window.cancelAnimationFrame(startTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      className={`pwa-opening-splash fixed inset-0 z-[9999] grid place-items-center bg-white ${exiting ? "pwa-opening-splash--exiting" : ""}`}
      role="status"
      aria-label="P2G-CLOUD is opening"
    >
      <div className="flex w-full flex-col items-center px-8">
        <div className="pwa-opening-logo flex flex-col items-center">
          <Image
            src="/power2go-logo.png"
            alt="P2G-CLOUD"
            width={280}
            height={68}
            priority
            unoptimized
            className="h-auto w-[210px] max-w-[70vw]"
          />
          <span className="mt-3 text-[11px] font-bold tracking-[0.18em] text-emerald-700">
            P2G-CLOUD
          </span>
        </div>

        <div className="mt-8 h-1 w-28 overflow-hidden rounded-full bg-slate-100">
          <div className="pwa-opening-progress h-full rounded-full bg-emerald-500" />
        </div>
      </div>
    </div>
  );
}
