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
import { Zap, RefreshCw, Cpu, Activity } from "lucide-react";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";

export interface AcParamsPoint {
  bucket: string;
  device_id: string;
  u_ac1: number;
  u_ac2: number;
  u_ac3: number;
  i_ac1: number;
  i_ac2: number;
  i_ac3: number;
  l1_kw?: number;
  l2_kw?: number;
  l3_kw?: number;
  sample_count: number;
}

interface InverterAcParamsChartProps {
  availableInverters?: { sn: string; label: string }[];
  plantName?: string;
  defaultInverterSn?: string;
}

const PARAM_CONFIG = [
  { key: "u_ac1", name: "AC Voltage L1 (V)", color: "#ef4444", yAxisId: "voltage", defaultChecked: true },
  { key: "u_ac2", name: "AC Voltage L2 (V)", color: "#eab308", yAxisId: "voltage", defaultChecked: true },
  { key: "u_ac3", name: "AC Voltage L3 (V)", color: "#3b82f6", yAxisId: "voltage", defaultChecked: true },
  { key: "i_ac1", name: "AC Current L1 (A)", color: "#f87171", yAxisId: "current", defaultChecked: true },
  { key: "i_ac2", name: "AC Current L2 (A)", color: "#facc15", yAxisId: "current", defaultChecked: true },
  { key: "i_ac3", name: "AC Current L3 (A)", color: "#60a5fa", yAxisId: "current", defaultChecked: true },
];

function formatBucket(bucket: string, granularity: string) {
  const d = new Date(bucket);
  if (granularity === "daily") {
    return d.toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" });
  }
  return d.toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
}

export default function InverterAcParamsChart({
  availableInverters = [
    { sn: "1053050258180057", label: "Menu Karachi INV1 (Master)" },
    { sn: "1053050258140015", label: "Menu Karachi INV2 (Slave)" },
  ],
  plantName = "Menu Karachi Office",
  defaultInverterSn = "1053050258180057",
}: InverterAcParamsChartProps) {
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" });
  const today = dayFormat.format(new Date());
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [granularity, setGranularity] = useState<"5min" | "hourly" | "daily">("5min");
  const [selectedInverter, setSelectedInverter] = useState(defaultInverterSn);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawData, setRawData] = useState<AcParamsPoint[]>([]);
  const request = useRef(0);

  // Parameter toggles
  const [activeParams, setActiveParams] = useState<Record<string, boolean>>({
    u_ac1: true,
    u_ac2: true,
    u_ac3: true,
    i_ac1: true,
    i_ac2: true,
    i_ac3: true,
  });

  const toggleParam = (key: string) => {
    setActiveParams(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const fetchData = useCallback(async (background = false, force = false) => {
    const id = ++request.current;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({
        source: "ac-parameters",
        dateFrom,
        dateTo,
        granularity,
        sn: selectedInverter,
      });
      const res = await fetchDashboardData(`/api/bms/temperature-history?${params.toString()}`, force ? 0 : 90_000);
      const json = await readChartResponse(res);
      if (!json.success) throw new Error(json.error || "Failed to fetch AC parameters");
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
  }, [dateFrom, dateTo, granularity, selectedInverter]);

  useEffect(() => {
    fetchData();
    return () => { request.current++; };
  }, [fetchData]);

  useBackgroundRefresh(async () => { if (!loading) await fetchData(true); }, 120_000);

  const chartData = useMemo(() => {
    return rawData
      .filter(d => d.device_id === selectedInverter)
      .map(d => ({
        ...d,
        label: formatBucket(d.bucket, granularity),
      }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket));
  }, [rawData, selectedInverter, granularity]);

  const inverterObj = availableInverters.find(i => i.sn === selectedInverter);
  const inverterLabel = inverterObj ? inverterObj.label : selectedInverter;

  return (
    <div className="w-full min-w-0 bg-gray-900 rounded-xl border border-gray-700 p-3 sm:p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Activity className="shrink-0 text-amber-400" size={18} />
          <h3 className="text-white font-semibold text-sm">
            Inverter 6-Parameter AC Telemetry (V & A)
          </h3>
          <span className="text-gray-400 text-xs">— {inverterLabel}</span>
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

      {/* Controls row */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex flex-wrap gap-2 items-center">
          {/* Inverter Selector */}
          <div className="flex items-center gap-1">
            <Cpu size={14} className="text-gray-400" />
            <select
              aria-label="Select Inverter"
              value={selectedInverter}
              onChange={(e) => setSelectedInverter(e.target.value)}
              className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-amber-500 font-medium"
            >
              {availableInverters.map(inv => (
                <option key={inv.sn} value={inv.sn}>
                  {inv.label} ({inv.sn})
                </option>
              ))}
            </select>
          </div>

          {/* Date range */}
          <div className="flex items-center gap-1">
            <label className="text-xs text-gray-400">From</label>
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              max={dateTo}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-amber-500"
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
              className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-amber-500"
            />
          </div>

          {/* Granularity */}
          <select
            aria-label="Granularity"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as any)}
            className="text-xs bg-gray-800 text-gray-200 border border-gray-700 rounded px-2 py-1 focus:outline-hidden focus:border-amber-500"
          >
            <option value="5min">5 min</option>
            <option value="hourly">Hourly</option>
            <option value="daily">Daily</option>
          </select>
        </div>

        {/* Parameter Pill Checkboxes */}
        <div className="flex flex-wrap items-center gap-1.5">
          {PARAM_CONFIG.map(p => {
            const checked = activeParams[p.key];
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => toggleParam(p.key)}
                className={`text-[11px] px-2 py-0.5 rounded-full border transition flex items-center gap-1.5 ${
                  checked
                    ? "bg-gray-800 text-white font-medium border-gray-600 shadow-2xs"
                    : "bg-gray-900 text-gray-500 border-gray-800 hover:text-gray-300"
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ backgroundColor: checked ? p.color : "#4b5563" }}
                />
                {p.key.toUpperCase()}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Chart Area */}
      <div className="h-72 w-full min-w-0">
        {loading && !chartData.length ? (
          <div className="h-full flex items-center justify-center text-gray-500 text-xs">
            Loading AC Voltage & Current telemetry...
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center text-rose-400 text-xs">
            {error}
          </div>
        ) : !chartData.length ? (
          <div className="h-full flex items-center justify-center text-gray-500 text-xs">
            No AC telemetry data available for this range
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
              {/* Left Axis: Voltage (V) */}
              <YAxis
                yAxisId="voltage"
                stroke="#ef4444"
                fontSize={11}
                tickLine={false}
                domain={['auto', 'auto']}
                unit=" V"
                width={50}
              />
              {/* Right Axis: Current (A) */}
              <YAxis
                yAxisId="current"
                orientation="right"
                stroke="#60a5fa"
                fontSize={11}
                tickLine={false}
                domain={[0, 'auto']}
                unit=" A"
                width={45}
              />
              <Tooltip
                content={({ active, payload, label }: any) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl min-w-44">
                      <p className="text-gray-300 font-medium mb-1.5 border-b border-gray-800 pb-1">{label}</p>
                      {payload.map((p: any) => (
                        <div key={p.dataKey} className="flex items-center justify-between gap-4 py-0.5">
                          <span style={{ color: p.color }} className="font-medium">
                            {p.name}:
                          </span>
                          <span className="font-bold text-gray-100">
                            {p.value != null ? `${Number(p.value).toFixed(p.dataKey.startsWith("u") ? 1 : 2)} ${p.dataKey.startsWith("u") ? "V" : "A"}` : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                formatter={(val: string) => <span className="text-gray-300">{val}</span>}
              />

              {/* 3 Voltage Lines (Solid) */}
              {activeParams.u_ac1 && (
                <Line
                  yAxisId="voltage"
                  type="monotone"
                  dataKey="u_ac1"
                  name="AC Voltage L1"
                  stroke="#ef4444"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}
              {activeParams.u_ac2 && (
                <Line
                  yAxisId="voltage"
                  type="monotone"
                  dataKey="u_ac2"
                  name="AC Voltage L2"
                  stroke="#eab308"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}
              {activeParams.u_ac3 && (
                <Line
                  yAxisId="voltage"
                  type="monotone"
                  dataKey="u_ac3"
                  name="AC Voltage L3"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}

              {/* 3 Current Lines (Dashed) */}
              {activeParams.i_ac1 && (
                <Line
                  yAxisId="current"
                  type="monotone"
                  dataKey="i_ac1"
                  name="AC Current L1"
                  stroke="#f87171"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                />
              )}
              {activeParams.i_ac2 && (
                <Line
                  yAxisId="current"
                  type="monotone"
                  dataKey="i_ac2"
                  name="AC Current L2"
                  stroke="#facc15"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                />
              )}
              {activeParams.i_ac3 && (
                <Line
                  yAxisId="current"
                  type="monotone"
                  dataKey="i_ac3"
                  name="AC Current L3"
                  stroke="#60a5fa"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                />
              )}

              {chartData.length > 50 && (
                <Brush dataKey="label" height={18} stroke="#4b5563" fill="#1f2937" travellerWidth={6} />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <p className="text-[10px] text-gray-500 text-right">
        Exact SolisCloud AC Voltage L1/L2/L3 (left axis, Volts) & AC Current L1/L2/L3 (right axis, Amperes) for {inverterLabel}.
      </p>
    </div>
  );
}
