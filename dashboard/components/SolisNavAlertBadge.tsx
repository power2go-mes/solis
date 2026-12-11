"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { fetchDashboardData } from "@/lib/fetchDashboardData";

interface NocIncident {
  id: string;
  severity: "P0" | "P1" | "P2";
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
}

interface SolisNavAlertBadgeProps {
  onClick?: () => void;
}

export function SolisNavAlertBadge({ onClick }: SolisNavAlertBadgeProps) {
  const [incidents, setIncidents] = useState<NocIncident[]>([]);
  const [solisAlarmCount, setSolisAlarmCount] = useState(0);
  const solisAlarmSnapshot = useRef<Set<string> | null>(null);

  const fetchIncidents = useCallback(async () => {
    try {
      const [nocRes, solisRes] = await Promise.all([
        fetchDashboardData("/api/noc/incidents?status=OPEN,ACKNOWLEDGED", 5_000),
        fetchDashboardData("/api/alarms/all?status=Active&category=All&page=1&pageSize=100", 5_000),
      ]);
      const [data, solisData] = await Promise.all([nocRes.json(), solisRes.json()]);
      if (data.success && Array.isArray(data.incidents)) setIncidents(data.incidents);
      let readIds = new Set<string>();
      try {
        const storedIds: unknown = JSON.parse(localStorage.getItem("solis_read_alarm_ids") || "[]");
        if (Array.isArray(storedIds)) readIds = new Set<string>(storedIds.map((id) => String(id)));
      } catch { /* ignore */ }
      const records = Array.isArray(solisData?.records) ? solisData.records : [];
      const currentIds: Set<string> = new Set<string>(records.map((record: { id: unknown }) => String(record.id)));
      const previousIds = solisAlarmSnapshot.current;
      if (previousIds && currentIds.size > previousIds.size) {
        const newCount = [...currentIds].filter((id) => !previousIds.has(id)).length;
        if (newCount > 0 && "serviceWorker" in navigator && "Notification" in window && Notification.permission === "granted") {
          navigator.serviceWorker.ready.then((registration) => registration.showNotification("P2G-NOC · Solis Alarm", {
            body: `${newCount} new Solis alarm${newCount === 1 ? "" : "s"} detected.`,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            tag: "p2g-solis-alarm",
            data: { url: "/?view=om_alarms" },
          })).catch(() => undefined);
        }
      }
      solisAlarmSnapshot.current = currentIds;
      const unreadSolis = records.filter((record: {id: string}) => !readIds.has(String(record.id))).length;
      setSolisAlarmCount(unreadSolis);
    } catch (e) {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchIncidents();
    const refreshWhenVisible = () => { if (!document.hidden) void fetchIncidents(); };
    const interval = setInterval(refreshWhenVisible, 15000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", refreshWhenVisible); };
  }, [fetchIncidents]);

  useEffect(() => {
    const unreadCount = incidents.length + solisAlarmCount;
    if (typeof navigator === "undefined") return;
    const appBadge = navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (unreadCount > 0) void appBadge.setAppBadge?.(unreadCount).catch(() => undefined);
    else void appBadge.clearAppBadge?.().catch(() => undefined);
  }, [incidents.length, solisAlarmCount]);

  if (incidents.length === 0 && solisAlarmCount === 0) return null;

  // Determine highest severity: P0 > P1 > P2
  const hasP0 = incidents.some((i) => i.severity === "P0");
  const hasP1 = incidents.some((i) => i.severity === "P1");

  // Styling based on highest severity
  // P0 (Serious) -> Red
  // P1 (Medium) -> Yellow / Amber
  // P2 (Low / Minor) -> Blue
  const badgeStyle = hasP0
    ? "bg-rose-500/15 border-rose-400/30 text-rose-600 hover:bg-rose-500/25"
    : hasP1
    ? "bg-amber-500/15 border-amber-400/30 text-amber-700 hover:bg-amber-500/25"
    : "bg-blue-500/15 border-blue-400/30 text-blue-600 hover:bg-blue-500/25";

  const dotColor = hasP0
    ? "bg-rose-500"
    : hasP1
    ? "bg-amber-500"
    : "bg-blue-500";

  return (
    <div className="flex items-center gap-1.5">
      {incidents.length > 0 && <button onClick={onClick} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition-all cursor-pointer shadow-2xs ${badgeStyle}`} title={`${incidents.length} active Power2Go incident(s)`}>
        <span className={`w-2 h-2 rounded-full ${dotColor} animate-pulse`} /><AlertTriangle className="w-3.5 h-3.5" /><span>NOC Alert</span><span className="text-[10px] font-bold px-1 rounded-full bg-black/10">{incidents.length}</span>
      </button>}
      {solisAlarmCount > 0 && <button onClick={onClick} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-orange-300 bg-orange-50 text-orange-700 text-xs font-semibold shadow-2xs" title={`${solisAlarmCount} active Solis alarm(s)`}>
        <ShieldAlert className="w-3.5 h-3.5" /><span>Solis Alarm</span><span className="text-[10px] font-bold px-1 rounded-full bg-orange-200">{solisAlarmCount}</span>
      </button>}
    </div>
  );
}
