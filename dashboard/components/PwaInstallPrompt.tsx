"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

const DISMISSED_KEY = "p2g_install_prompt_dismissed";

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export default function PwaInstallPrompt() {
  const [ready, setReady] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    let installed = false;
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      installed = true;
      setInstallPrompt(null);
      setShowPrompt(false);
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    const initialize = () => {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!installed && !isStandalone) {
        setIsIos(isIosDevice());
        try {
          setShowPrompt(localStorage.getItem(DISMISSED_KEY) !== "true");
        } catch (error) {
          console.error("Could not read PWA install prompt preference:", error);
          setShowPrompt(true);
        }
      }
      setReady(true);
    };
    const initializationTimer = window.setTimeout(initialize, 0);

    return () => {
      window.clearTimeout(initializationTimer);
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const dismiss = () => {
    setShowPrompt(false);
    try {
      localStorage.setItem(DISMISSED_KEY, "true");
    } catch (error) {
      console.error("Could not save PWA install prompt preference:", error);
    }
  };

  const install = async () => {
    if (!installPrompt) {
      setShowInstructions(value => !value);
      return;
    }

    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") setShowPrompt(false);
      else setShowInstructions(true);
    } catch (error) {
      console.error("Could not show the PWA install prompt:", error);
      setInstallPrompt(null);
      setShowInstructions(true);
    }
  };

  if (!ready || !showPrompt) return null;

  return (
    <aside className="fixed right-4 top-20 z-[45] w-[calc(100vw-2rem)] max-w-xs rounded-xl border border-slate-200 bg-white p-4 text-slate-700 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Install P2G-NOC</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Add the dashboard to your device for a standalone app experience.
          </p>
        </div>
        <button type="button" className="text-slate-400 hover:text-slate-700" aria-label="Dismiss install help" onClick={dismiss}>
          ×
        </button>
      </div>
      {showInstructions && (
        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {isIos
            ? "In Safari, tap Share, then Add to Home Screen. Open P2G-NOC from your Home Screen to enable push alerts."
            : "Open your browser menu and choose Install P2G-NOC or Add to Home Screen."}
        </p>
      )}
      <button
        type="button"
        className="mt-3 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
        onClick={install}
      >
        {installPrompt ? "Install" : showInstructions ? "Hide instructions" : "How to install"}
      </button>
    </aside>
  );
}
