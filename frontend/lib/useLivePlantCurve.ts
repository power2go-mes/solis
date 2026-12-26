"use client";

import { useCallback, useEffect, useRef } from "react";
import type { ChartSeriesData } from "@backend/lib/db";
import { fetchDashboardData } from "@/lib/fetchDashboardData";

const SERIES = ["pvData", "gridData", "batteryData", "loadData", "socData",
  "purchaseTariffData", "feedInTariffData"] as const;

export function mergePlantCurve(previous: ChartSeriesData, delta: ChartSeriesData, fromTime: string): ChartSeriesData {
  const keep = previous.timeLabels.findIndex(time => time >= fromTime);
  const prefix = keep === -1 ? previous.timeLabels.length : keep;
  const result: ChartSeriesData = {
    ...delta,
    timeLabels: [...previous.timeLabels.slice(0, prefix), ...delta.timeLabels],
    sampleCounts: [
      ...previous.timeLabels.slice(0, prefix).map((_, index) => previous.sampleCounts?.[index] ?? 1),
      ...delta.timeLabels.map((_, index) => delta.sampleCounts?.[index] ?? 1),
    ],
    currentNowIndex: (delta.currentNowIndex ?? -1) + prefix,
  };
  for (const key of SERIES) {
    result[key] = [
      ...previous.timeLabels.slice(0, prefix).map((_, index) => previous[key]?.[index] ?? null),
      ...delta.timeLabels.map((_, index) => delta[key]?.[index] ?? null),
    ];
  }
  return result;
}

export function useLivePlantCurve(stationId: string, date: string, setCurve: (curve: ChartSeriesData) => void) {
  const scope = stationId + ":" + date;
  const state = useRef<{scope: string; curve: ChartSeriesData; fetchedAt: number} | null>(null);
  const active = useRef<string | null>(null);
  useEffect(() => {
    active.current = scope;
    return () => { active.current = null; };
  }, [scope]);
  const remember = useCallback((curve: ChartSeriesData) => {
    if (active.current !== scope) return;
    state.current = {scope, curve, fetchedAt: Date.now()};
    setCurve(curve);
  }, [scope, setCurve]);
  const refresh = useCallback(async (loadFull: () => Promise<void>) => {
    const entry = state.current;
    if (entry?.scope !== scope || Date.now() - entry.fetchedAt >= 10 * 60_000) {
      await loadFull();
      return;
    }
    const last = entry.curve.timeLabels.at(-1);
    if (!last || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(last)) {
      await loadFull();
      return;
    }
    const [hour, minute] = last.split(":").map(Number);
    const overlap = Math.max(0, hour * 60 + minute - 15);
    const fromTime = [Math.floor(overlap / 60), overlap % 60].map(n => String(n).padStart(2, "0")).join(":");
    const query = new URLSearchParams({stationId, range: "day", date, fromTime});
    try {
      const response = await fetchDashboardData(`/api/telemetry/curve?${query}`, 20_000);
      if (!response.ok) return;
      const result = await response.json();
      if (!result.success || !result.chartData?.timeLabels?.length || active.current !== scope || state.current !== entry) return;
      const curve = mergePlantCurve(entry.curve, result.chartData, fromTime);
      state.current = {...entry, curve};
      setCurve(curve);
    } catch (error) {
      console.warn("Could not refresh the latest plant curve:", error);
    }
  }, [date, scope, setCurve, stationId]);
  return {remember, refresh};
}
