"use client";

import { useEffect, useState } from "react";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const PUSH_CONFIGURED = Boolean(VAPID_PUBLIC_KEY);
const PROMPT_LAST_SHOWN_KEY = "solis_push_notification_prompt_last_shown";
const PROMPT_SNOOZE_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/\-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function subscriptionUsesKey(subscription: PushSubscription, expectedKey: Uint8Array) {
  const currentKey = subscription.options.applicationServerKey;
  if (!currentKey) return false;
  const currentBytes = new Uint8Array(currentKey);
  return currentBytes.length === expectedKey.length &&
    currentBytes.every((value, index) => value === expectedKey[index]);
}

export function PushNotificationManager() {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    const initialize = () => {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) return;

      setPermission(Notification.permission);
      if (!VAPID_PUBLIC_KEY) {
        setPushError("Plant alerts are not configured for this deployment.");
        setShowPrompt(true);
        return;
      }

      const showPermissionPrompt = () => {
        let shouldShowPrompt = true;
        try {
          const lastShownAt = Number(localStorage.getItem(PROMPT_LAST_SHOWN_KEY));
          const elapsedSinceLastShown = Date.now() - lastShownAt;
          shouldShowPrompt = !(
            Number.isFinite(lastShownAt) &&
            lastShownAt > 0 &&
            elapsedSinceLastShown >= 0 &&
            elapsedSinceLastShown < PROMPT_SNOOZE_DURATION_MS
          );
        } catch (error) {
          console.error("Could not read push prompt display time:", error);
        }

        if (shouldShowPrompt) {
          window.setTimeout(() => {
            try {
              localStorage.setItem(PROMPT_LAST_SHOWN_KEY, String(Date.now()));
            } catch (error) {
              console.error("Could not save push prompt display time:", error);
            }
            setShowPrompt(true);
          }, 1500);
        }
      };

      navigator.serviceWorker.ready.then(async (reg) => {
        const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
        let subscription = await reg.pushManager.getSubscription();
        if (subscription && !subscriptionUsesKey(subscription, applicationServerKey)) {
          await subscription.unsubscribe();
          subscription = null;
        }

        if (subscription) {
          const response = await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription, userAgent: navigator.userAgent })
          });
          if (!response.ok) throw new Error(`Subscription sync failed (${response.status}).`);
          setIsSubscribed(true);
        } else if (Notification.permission === "granted") {
          const newSubscription = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey
          });
          const response = await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription: newSubscription, userAgent: navigator.userAgent })
          });
          if (!response.ok) throw new Error(`Subscription save failed (${response.status}).`);
          setIsSubscribed(true);
        } else if (Notification.permission === "default") {
          showPermissionPrompt();
        }
      }).catch((error) => {
        console.error("Could not initialize push notifications:", error);
        setPushError("Plant alerts could not be initialized. Please try again later.");
        setShowPrompt(true);
      });
    };

    const initializationTimer = window.setTimeout(initialize, 0);
    return () => window.clearTimeout(initializationTimer);
  }, []);

  const enableNotifications = async () => {
    try {
      setPushError(null);
      setShowPrompt(false);
      if (!VAPID_PUBLIC_KEY) throw new Error("Missing NEXT_PUBLIC_VAPID_PUBLIC_KEY.");
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm === "granted") {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });

        const response = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub, userAgent: navigator.userAgent })
        });
        if (!response.ok) throw new Error(`Subscription save failed (${response.status}).`);

        setIsSubscribed(true);
      }
    } catch (err) {
      console.error("Push subscribe error:", err);
      setPushError("Plant alerts could not be enabled. Please try again later.");
      setShowPrompt(true);
    }
  };

  if (!showPrompt || isSubscribed || permission === "denied") {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-white dark:bg-slate-900 border border-emerald-500/30 rounded-xl shadow-2xl p-4 flex flex-col gap-2.5 animate-in fade-in slide-in-from-bottom-5 duration-300">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0 text-lg">
          🔔
        </div>
        <div className="flex-1">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Enable Plant Offline Alerts</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            Get instant Web Push alerts on your laptop and mobile when a plant stops transmitting data or goes offline.
          </p>
        </div>
      </div>
      {pushError && <p role="alert" className="text-xs text-rose-600">{pushError}</p>}
      <div className="flex items-center justify-end gap-2 mt-1">
        <button
          onClick={() => setShowPrompt(false)}
          className="text-xs px-3 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          Later
        </button>
        {PUSH_CONFIGURED && (
          <button
            onClick={enableNotifications}
            className="text-xs px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium shadow-sm transition flex items-center gap-1.5"
          >
            Enable Alerts
          </button>
        )}
      </div>
    </div>
  );
}
