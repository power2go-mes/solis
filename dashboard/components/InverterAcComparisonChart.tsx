"use client";

import { fetchDashboardData } from "@/lib/fetchDashboardData";
import { readChartResponse } from "@/lib/readChartResponse";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Brush,
} from "recharts";
import { Scale, RefreshCw, Zap } from "lucide-react";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import { AcParamsPoint } from "./InverterAcParamsChart";

interface InverterAcComparisonChartProps {
  plantName?: string;
  inverter1?: { sn: string; label: string };
  inverter2?: { sn: string; label: string };
  globalDateFrom?: string;
  globalDateTo?: string;
  globalGranularity?: "5min" | "hourly" | "daily";
  hideFilters?: boolean;
}

function formatBucket(bucket: string, granularity: string) {
  const d = new Date(bucket);
  if (granularity === "daily") {
    return d.toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" });
  }
  return d.toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
}

export default function InverterAcComparisonChart({
  plantName = "Menu Karachi Office",
  inverter1 = { sn: "1053050258180057", label: "INV1 (Master)" },
  inverter2 = { sn: "1053050258140015", label: "INV2 (Slave)" },
  globalDateFrom,
  globalDateTo,
  globalGranularity,
  hideFilters = false,
}: InverterAcComparisonChartProps) {
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" });
  const today = dayFormat.format(new Date());
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [granularity, setGranularity] = useState<"5min" | "hourly" | "daily">("5min");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawData, setRawData] = useState<AcParamsPoint[]>([]);
  const request = useRef(0);

  useEffect(() => {
    if (globalDateFrom) setDateFrom(globalDateFrom);
  }, [globalDateFrom]);

  useEffect(() => {
    if (globalDateTo) setDateTo(globalDateTo);
  }, [globalDateTo]);

  useEffect(() => {
    if (globalGranularity) setGranularity(globalGranularity);
  }, [globalGranularity]);

  // Parameter Group to compare: 'current' (A) | 'voltage' (V) | 'power' (kVA) | 'all'
  const [paramMode, setParamMode] = useState<"current" | "voltage" | "power" | "all">("current");

  const fetchData = useCallback(async (background = false, force = false) => {
    const id = ++request.current;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({
        source: "ac-parameters",
        dateFrom,
        dateTo,
        granularity,
      });
      for (const sn of [inverter1.sn, inverter2.sn].sort()) params.append("sn", sn);

      const res = await fetchDashboardData(`/api/bms/temperature-history?${params.toString()}`, force ? 0 : 90_000);
      const json = await readChartResponse(res);
      if (!json.success) throw new Error(json.error || "Failed to fetch AC telemetry comparison");
      if (id === request.current) {
        setError(null);
        if (!background || (json.data && json.data.length > 0)) {
          setRawData(json.data || []);
        }
      }
    } catch (e: any) {
      if (!background && id === request.current) setError(e.message);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [dateFrom, dateTo, granularity, inverter1.sn, inverter2.sn]);

  useEffect(() => {
    fetchData();
    return () => { request.current++; };
  }, [fetchData]);

  useBackgroundRefresh(async () => { if (!loading) await fetchData(true); }, 120_000);

  // Pivot data so each time bucket has inv1 and inv2 values side-by-side
  const chartData = useMemo(() => {
    const map = new Map<string, any>();
    rawData.forEach(pt => {
      const key = new Date(pt.bucket).toISOString();
      if (!map.has(key)) {
        map.set(key, { bucket: key, label: formatBucket(pt.bucket, granularity) });
      }
      const entry = map.get(key);
      const isInv1 = pt.device_id === inverter1.sn;
      const prefix = isInv1 ? "inv1" : "inv2";

      entry[`${prefix}_u1`] = pt.u_ac1;
      entry[`${prefix}_u2`] = pt.u_ac2;
      entry[`${prefix}_u3`] = pt.u_ac3;
      entry[`${prefix}_i1`] = pt.i_ac1;
      entry[`${prefix}_i2`] = pt.i_ac2;
      entry[`${prefix}_i3`] = pt.i_ac3;
      entry[`${prefix}_p1`] = pt.l1_kw;
      entry[`${prefix}_p2`] = pt.l2_kw;
      entry[`${prefix}_p3`] = pt.l3_kw;
    });

    return Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
  }, [rawData, inverter1.sn, granularity]);

  return (
    <div className="w-full min-w-0 bg-gray-900 rounded-xl border border-gray-700 p-3 sm:p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Scale className="shrink-0 text-cyan-400" size={18} />
          <h3 className="text-white font-semibold text-sm">
            Inverter Dual Comparison (INV1 vs INV2 — All 6 Parameters)
          </h3>
          <span className="text-gray-400 text-xs">— {plantName}</span>
        </div>
        <button
          onClick={() => fetchData(false, true)}
          disabled={loading}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-white px-2 py-1 rounded-md bg-gray-800 hover:bg-gray-700 transition"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Filter and Mode selection row */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex flex-wrap gap-2 items-center">
          {/* Comparison Mode Selector */}
          <div className="flex items-center bg-gray-800 rounded-lg p-0.5 border border-gray-700">
            <button
              onClick={() => setParamMode("current")}
              className={`px-2.5 py-1 text-xs rounded-md transition ${
                paramMode === "current" ? "bg-cyan-600 text-white font-semibold" : "text-gray-400 hover:text-white"
              }`}
            >
              Current (A)
            </button>
            <button
              onClick={() => setParamMode("voltage")}
              className={`px-2.5 py-1 text-xs rounded-md transition ${
                paramMode === "voltage" ? "bg-cyan-600 text-white font-semibold" : "text-gray-400 hover:text-white"
              }`}
            >
              Voltage (V)
            </button>
            <button
              onClick={() => setParamMode("power")}
              className={`px-2.5 py-1 text-xs rounded-md transition ${
                paramMode === "power" ? "bg-cyan-600 text-white font-semibold" : "text-gray-400 hover:text-white"
              }`}
            >
              Phase apparent power (kVA)
            </button>
            <button
              onClick={() => setParamMode("all")}
              className={`px-2.5 py-1 text-xs rounded-md transition ${
                paramMode === "all" ? "bg-cyan-600 text-white font-semibold" : "text-gray-400 hover:text-white"
              }`}
            >
              All 6 (V & A)
            </button>
          </div>

          {/* Date range */}
          {!hideFilters && (
          <>
          <div className="flex items-center gap-1">
            <label className="text-xs text-gray-400">From</label>
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              max={dateTo}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-cyan-500"
            />
          </div>
          <div className="flex items-center gap-1">
            <label className="text-xs text-gray-400">To</label>
            <input
              type="date"
              aria-label="To date"
              value={dateTo}
              min={dateFrom}
              max={today}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-cyan-500"
            />
          </div>

          {/* Granularity */}
          <select
            aria-label="Granularity"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as any)}
            className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-cyan-500"
          >
            <option value="5min">5 min</option>
            <option value="hourly">Hourly</option>
            <option value="daily">Daily</option>
          </select>
          </>
          )}
        </div>

        {/* Legend indicator */}
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-gray-100 inline-block" /> Solid: <b>INV1 (Master)</b>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-gray-100 inline-block" /> Dashed: <b>INV2 (Slave)</b>
          </span>
        </div>
      </div>

      {/* Main Chart Area */}
      <div className="h-80 w-full min-w-0">
        {loading && !chartData.length ? (
          <div className="h-full flex items-center justify-center text-gray-500 text-xs">
            Loading Dual Inverter comparison...
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center text-rose-400 text-xs">
            {error}
          </div>
        ) : !chartData.length ? (
          <div className="h-full flex items-center justify-center text-gray-500 text-xs">
            No telemetry data available for this range
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 25, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.5} />
              <XAxis
                dataKey="label"
                stroke="#9ca3af"
                fontSize={11}
                tickLine={false}
                interval="preserveStartEnd"
              />

              {/* Primary Y Axis */}
              <YAxis
                yAxisId="primary"
                stroke="#9ca3af"
                fontSize={11}
                tickLine={false}
                domain={paramMode === "voltage" ? ['auto', 'auto'] : [0, 'auto']}
                unit={paramMode === "voltage" ? " V" : paramMode === "current" ? " A" : paramMode === "power" ? " kVA" : " V"}
                width={50}
              />

              {/* Secondary Y Axis for 'all' mode */}
              {paramMode === "all" && (
                <YAxis
                  yAxisId="current"
                  orientation="right"
                  stroke="#38bdf8"
                  fontSize={11}
                  tickLine={false}
                  domain={[0, 'auto']}
                  unit=" A"
                  width={45}
                />
              )}

              <Tooltip
                content={({ active, payload, label }: any) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl min-w-56">
                      <p className="text-gray-300 font-medium mb-1.5 border-b border-gray-800 pb-1">{label}</p>
                      <div className="space-y-1">
                        {payload.map((p: any) => (
                          <div key={p.dataKey} className="flex items-center justify-between gap-4">
                            <span style={{ color: p.color }} className="font-medium">
                              {p.name}:
                            </span>
                            <span className="font-bold text-gray-100">
                              {p.value != null ? `${Number(p.value).toFixed(p.dataKey.includes("u") ? 1 : 2)}` : "—"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                formatter={(val: string) => <span className="text-gray-300">{val}</span>}
              />

              {/* CURRENT COMPARISON (A) */}
              {(paramMode === "current" || paramMode === "all") && (
                <>
                  {/* Phase A (L1 Current) - Red */}
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv1_i1"
                    name="INV1 AC Current L1"
                    stroke="#ef4444"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv2_i1"
                    name="INV2 AC Current L1"
                    stroke="#ef4444"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  {/* Phase B (L2 Current) - Yellow */}
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv1_i2"
                    name="INV1 AC Current L2"
                    stroke="#eab308"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv2_i2"
                    name="INV2 AC Current L2"
                    stroke="#eab308"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  {/* Phase C (L3 Current) - Blue */}
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv1_i3"
                    name="INV1 AC Current L3"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId={paramMode === "all" ? "current" : "primary"}
                    type="monotone"
                    dataKey="inv2_i3"
                    name="INV2 AC Current L3"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              {/* VOLTAGE COMPARISON (V) */}
              {(paramMode === "voltage" || paramMode === "all") && (
                <>
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_u1"
                    name="INV1 AC Voltage L1"
                    stroke="#f87171"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_u1"
                    name="INV2 AC Voltage L1"
                    stroke="#f87171"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_u2"
                    name="INV1 AC Voltage L2"
                    stroke="#facc15"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_u2"
                    name="INV2 AC Voltage L2"
                    stroke="#facc15"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_u3"
                    name="INV1 AC Voltage L3"
                    stroke="#60a5fa"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_u3"
                    name="INV2 AC Voltage L3"
                    stroke="#60a5fa"
                    strokeWidth={paramMode === "all" ? 1.5 : 2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              {/* PHASE POWER COMPARISON (kVA) */}
              {paramMode === "power" && (
                <>
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_p1"
                    name="INV1 Power L1 (kVA)"
                    stroke="#ef4444"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_p1"
                    name="INV2 Power L1 (kVA)"
                    stroke="#ef4444"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_p2"
                    name="INV1 Power L2 (kVA)"
                    stroke="#eab308"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_p2"
                    name="INV2 Power L2 (kVA)"
                    stroke="#eab308"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />

                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv1_p3"
                    name="INV1 Power L3 (kVA)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    yAxisId="primary"
                    type="monotone"
                    dataKey="inv2_p3"
                    name="INV2 Power L3 (kVA)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              {chartData.length > 50 && (
                <Brush dataKey="label" height={18} stroke="#4b5563" fill="#1f2937" travellerWidth={6} />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <p className="text-[10px] text-gray-500 text-right">
        Side-by-side comparison of Menu Karachi INV1 ({inverter1.sn}) vs INV2 ({inverter2.sn}) across all three phases (L1 / L2 / L3). Solid = Master (INV1), Dashed = Slave (INV2).
      </p>
    </div>
  );
}
