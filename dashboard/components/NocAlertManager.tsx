"use client";

import { useEffect, useState, useCallback } from "react";
import { CheckCircle2, X } from "lucide-react";
import { fetchDashboardData } from "@/lib/fetchDashboardData";

export interface NocIncident {
  id: string;
  station_id: string;
  station_name: string;
  severity: "P0" | "P1" | "P2";
  category: string;
  title: string;
  description: string;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  created_at: string;
  acknowledged_by?: string;
  acknowledged_at?: string;
  resolved_by?: string;
  resolved_at?: string;
  resolution_notes?: string;
}

interface NocAlertManagerProps {
  embedded?: boolean;
}

export function NocAlertManager({ embedded = false }: NocAlertManagerProps) {
  const [incidents, setIncidents] = useState<NocIncident[]>([]);
  const [history, setHistory] = useState<NocIncident[]>([]);
  const [resolvingIncident, setResolvingIncident] = useState<NocIncident | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState("");

  // Poll active incidents every 30 seconds; the shared request cache deduplicates other NOC consumers.
  const fetchIncidents = useCallback(async () => {
    try {
      const activeRes = await fetchDashboardData("/api/noc/incidents?status=OPEN,ACKNOWLEDGED", 10_000);
      const historyRes = embedded ? null : await fetchDashboardData("/api/noc/incidents", 10_000);
      const activeData = await activeRes.json();
      const historyData = historyRes ? await historyRes.json() : null;
      if (!activeRes.ok || !activeData.success || !Array.isArray(activeData.incidents)) throw new Error("Incident data unavailable");
      setIncidents(activeData.incidents);
      if (historyRes?.ok && historyData?.success && Array.isArray(historyData.incidents)) setHistory(historyData.incidents);
      setLoadError(false);
    } catch (err) {
      setLoadError(true);
      console.error("NOC incident poll failed:", err);
    }
  }, []);

  useEffect(() => {
    fetchIncidents();
    const interval = setInterval(() => { if (!document.hidden) void fetchIncidents(); }, 30000);
    return () => clearInterval(interval);
  }, [fetchIncidents]);

  // Handle Ignore (instantly dismisses/resolves the alert)
  const handleIgnore = async (id: string) => {
    setActionError("");
    try {
      const response = await fetch("/api/noc/ignore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId: id, operatorName: "User" }),
      });
      if (!response.ok || !(await response.json()).success) throw new Error("Ignore failed");
      await fetchIncidents();
    } catch {
      setActionError("Could not ignore the incident. Try again.");
    }
  };

  const handleResolve = async () => {
    if (!resolvingIncident || !resolutionNote.trim()) return;
    setIsSubmitting(true);
    setActionError("");
    try {
      const response = await fetch("/api/noc/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incidentId: resolvingIncident.id,
          operatorName: "NOC Lead",
          resolutionNotes: resolutionNote.trim(),
        }),
      });
      if (!response.ok || !(await response.json()).success) throw new Error("Resolve failed");
      setResolvingIncident(null);
      setResolutionNote("");
      fetchIncidents();
    } catch (err) {
      setActionError("Could not resolve the incident. Your note is still available.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (incidents.length === 0 && history.length === 0 && !loadError && !actionError && !resolvingIncident) return null;

  return (
    <>
      {loadError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Incident feed is unavailable. <button className="underline" onClick={fetchIncidents}>Retry</button></p>}
      {actionError && !resolvingIncident && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}
      {/* Live NOC feed belongs on the dashboard; the dedicated O&M page is history-only. */}
      {embedded && <div className="w-full my-2 animate-in fade-in duration-300">
        <div className="noc-motion-list flex flex-col gap-2.5 w-full">
          {incidents.slice(0, embedded ? 5 : 3).map((inc) => {
            const isP0 = inc.severity === "P0";
            const isP1 = inc.severity === "P1";

            const bgClass = isP0
              ? "bg-red-500/95 border-red-600 text-white shadow-red-500/20"
              : isP1
              ? "bg-amber-500/95 border-amber-600 text-slate-900 shadow-amber-500/20"
              : "bg-blue-600/95 border-blue-700 text-white shadow-blue-500/20";

            return (
              <div
                key={inc.id}
                className={`noc-motion-card flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border shadow-md backdrop-blur-md transition-all animate-in slide-in-from-top-2 ${bgClass}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded text-[10px] font-black tracking-wider uppercase bg-black/20">
                    {inc.severity}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {inc.station_name}: {inc.title}
                    </p>
                    <p className="text-[11px] opacity-90 truncate">{inc.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {/* Status Indicator */}
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                      inc.status === "ACKNOWLEDGED"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-white/20 text-white"
                    }`}
                  >
                    {inc.status === "ACKNOWLEDGED" ? "Investigating" : "Action Required"}
                  </span>

                  {/* Ignore Button — replaces Acknowledge and dismisses the alert */}
                  <button
                    onClick={() => handleIgnore(inc.id)}
                    className="text-xs px-2.5 py-1 rounded-lg bg-white/90 text-slate-800 font-semibold shadow-xs hover:bg-white transition active:scale-95 cursor-pointer"
                    title="Ignore and dismiss this alert"
                  >
                    Ignore
                  </button>

                  {/* Resolve & Close Button */}
                  <button
                    onClick={() => setResolvingIncident(inc)}
                    className="text-xs px-2.5 py-1 rounded-lg bg-black/20 hover:bg-black/30 font-semibold transition active:scale-95 cursor-pointer flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Resolve
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>}

      {/* Resolution Notes Modal */}
      {resolvingIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-sm">
                  ✓
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Resolve & Close Incident</h3>
                  <p className="text-xs text-slate-500">{resolvingIncident.station_name}</p>
                </div>
              </div>
              <button
                onClick={() => setResolvingIncident(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Root Cause & Resolution Notes</label>
              {actionError && <p role="alert" className="mb-2 text-xs text-rose-700">{actionError}</p>}
              <textarea
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="e.g. K-Electric grid power restored, inverter sync confirmed normal."
                className="w-full text-xs p-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 h-24 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                onClick={() => setResolvingIncident(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-gray-100 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleResolve}
                disabled={isSubmitting || !resolutionNote.trim()}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition disabled:opacity-50"
              >
                {isSubmitting ? "Closing..." : "Close Incident"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!embedded && history.length > 0 && (
        <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">NOC Alert History</h2>
              <p className="text-xs text-slate-500">Active, acknowledged, resolved, and ignored incidents</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{history.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500">
                <tr><th className="px-2 py-2">Time</th><th className="px-2 py-2">Plant</th><th className="px-2 py-2">Incident</th><th className="px-2 py-2">Priority</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Resolved</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((item) => (
                  <tr key={item.id} className="text-slate-700">
                    <td className="whitespace-nowrap px-2 py-3">{new Date(item.created_at).toLocaleString()}</td>
                    <td className="px-2 py-3 font-medium text-emerald-700">{item.station_name}</td>
                    <td className="px-2 py-3"><div className="font-semibold">{item.title}</div><div className="max-w-[320px] truncate text-slate-500">{item.description}</div></td>
                    <td className="px-2 py-3 font-bold">{item.severity}</td>
                    <td className="px-2 py-3"><span className={`rounded-full px-2 py-1 font-semibold ${item.status === "RESOLVED" ? "bg-emerald-50 text-emerald-700" : item.status === "ACKNOWLEDGED" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700"}`}>{item.status}</span></td>
                    <td className="whitespace-nowrap px-2 py-3 text-slate-500">{item.resolved_at ? new Date(item.resolved_at).toLocaleString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
