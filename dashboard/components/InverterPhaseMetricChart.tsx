"use client";

import { fetchChartData } from "@/lib/readChartResponse";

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
import { Activity, RefreshCw, Cpu, Gauge } from "lucide-react";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import { AcParamsPoint } from "./InverterAcParamsChart";

interface InverterPhaseMetricChartProps {
  type: "voltage" | "current";
  availableInverters?: { sn: string; label: string }[];
  plantName?: string;
  defaultInverterSn?: string;
  sharedInverters?: string[];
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

export default function InverterPhaseMetricChart({
  type,
  availableInverters = [
    { sn: "1053050258180057", label: "Menu Karachi INV1 (Master)" },
    { sn: "1053050258140015", label: "Menu Karachi INV2 (Slave)" },
  ],
  plantName = "Menu Karachi Office",
  sharedInverters,
  defaultInverterSn = "1053050258180057",
  globalDateFrom,
  globalDateTo,
  globalGranularity,
  hideFilters = false,
}: InverterPhaseMetricChartProps) {
  const isVoltage = type === "voltage";
  const unit = isVoltage ? "V" : "A";
  const title = isVoltage ? "Inverter AC Voltage (L1 / L2 / L3)" : "Inverter AC Current (L1 / L2 / L3)";
  const iconColor = isVoltage ? "text-amber-600" : "text-sky-600";
  const Icon = isVoltage ? Gauge : Activity;

  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" });
  const today = dayFormat.format(new Date());
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [granularity, setGranularity] = useState<"5min" | "hourly" | "daily">("5min");
  const [selectedInverter, setSelectedInverter] = useState(defaultInverterSn);

  useEffect(() => {
    setSelectedInverter(defaultInverterSn);
  }, [defaultInverterSn]);

  useEffect(() => {
    if (globalDateFrom) setDateFrom(globalDateFrom);
  }, [globalDateFrom]);

  useEffect(() => {
    if (globalDateTo) setDateTo(globalDateTo);
  }, [globalDateTo]);

  useEffect(() => {
    if (globalGranularity) setGranularity(globalGranularity);
  }, [globalGranularity]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawData, setRawData] = useState<AcParamsPoint[]>([]);
  const request = useRef(0);

  // Active Phase lines
  const [activePhases, setActivePhases] = useState<Record<string, boolean>>({
    l1: true,
    l2: true,
    l3: true,
  });

  const togglePhase = (phase: string) => {
    setActivePhases(prev => prev[phase] && Object.values(prev).filter(Boolean).length === 1
      ? prev : { ...prev, [phase]: !prev[phase] });
  };

  const requestScope = (sharedInverters?.includes(selectedInverter) ? [...sharedInverters].sort() : [selectedInverter]).join(",");
  const fetchData = useCallback(async (background = false, force = false) => {
    const id = ++request.current;
    if (!requestScope) {
      setRawData([]);
      setLoading(false);
      setError(null);
      return;
    }
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({
        source: "ac-parameters",
        dateFrom,
        dateTo,
        granularity,
      });
      for (const sn of requestScope.split(",")) params.append("sn", sn);
      const json = await fetchChartData(`/api/bms/temperature-history?${params.toString()}`, force ? 0 : 90_000);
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
  }, [dateFrom, dateTo, granularity, requestScope, type]);

  useEffect(() => {
    fetchData();
    return () => { request.current++; };
  }, [fetchData]);

  useBackgroundRefresh(async () => { if (!loading) await fetchData(true); }, 120_000);

  const chartData = useMemo(() => {
    return rawData
      .filter(d => d.device_id === selectedInverter)
      .map(d => ({
        bucket: d.bucket,
        label: formatBucket(d.bucket, granularity),
        l1: isVoltage ? d.u_ac1 : d.i_ac1,
        l2: isVoltage ? d.u_ac2 : d.i_ac2,
        l3: isVoltage ? d.u_ac3 : d.i_ac3,
      }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket));
  }, [rawData, selectedInverter, granularity, isVoltage]);

  const inverterObj = availableInverters.find(i => i.sn === selectedInverter);
  const inverterLabel = inverterObj ? inverterObj.label : selectedInverter;

  return (
    <div className="w-full min-w-0 bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Icon className={`shrink-0 ${iconColor}`} size={18} />
          <h3 className="text-slate-800 font-semibold text-sm">{title}</h3>
          <span className="text-slate-500 text-xs">— {inverterLabel}</span>
        </div>
        <button
          onClick={() => fetchData(false, true)}
          disabled={loading}
          className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 transition"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Controls row */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        {!hideFilters && (
        <div className="flex flex-wrap gap-2 items-center">
          {/* Inverter Selector */}
          <div className="flex items-center gap-1">
            <Cpu size={14} className="text-slate-500" />
            <select
              aria-label="Select Inverter"
              value={selectedInverter}
              onChange={(e) => setSelectedInverter(e.target.value)}
              className="text-xs bg-white text-slate-700 border border-slate-300 rounded px-2 py-1 focus:outline-hidden focus:border-amber-500 font-medium"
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
            <label className="text-xs text-slate-600">From</label>
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              max={dateTo}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs bg-white text-slate-700 border border-slate-300 rounded px-2 py-1 focus:outline-hidden"
            />
          </div>
          <div className="flex items-center gap-1">
            <label className="text-xs text-slate-600">To</label>
            <input
              type="date"
              aria-label="To date"
              value={dateTo}
              min={dateFrom}
              max={today}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-xs bg-white text-slate-700 border border-slate-300 rounded px-2 py-1 focus:outline-hidden"
            />
          </div>

          {/* Granularity */}
          <select
            aria-label="Granularity"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as any)}
            className="text-xs bg-white text-slate-700 border border-slate-300 rounded px-2 py-1 focus:outline-hidden"
          >
            <option value="5min">5 min</option>
            <option value="hourly">Hourly</option>
            <option value="daily">Daily</option>
          </select>
        </div>
        )}

        {/* Phase Filter Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => togglePhase("l1")}
            className={`text-xs px-2.5 py-1 rounded-md border transition flex items-center gap-1.5 ${
              activePhases.l1
                ? "bg-red-50 text-red-700 font-medium border-red-200 shadow-2xs"
                : "bg-white text-slate-500 border-slate-200 hover:text-slate-700"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#ef4444] inline-block" />
            Phase A (L1)
          </button>
          <button
            type="button"
            onClick={() => togglePhase("l2")}
            className={`text-xs px-2.5 py-1 rounded-md border transition flex items-center gap-1.5 ${
              activePhases.l2
                ? "bg-amber-50 text-amber-700 font-medium border-amber-200 shadow-2xs"
                : "bg-white text-slate-500 border-slate-200 hover:text-slate-700"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#eab308] inline-block" />
            Phase B (L2)
          </button>
          <button
            type="button"
            onClick={() => togglePhase("l3")}
            className={`text-xs px-2.5 py-1 rounded-md border transition flex items-center gap-1.5 ${
              activePhases.l3
                ? "bg-blue-50 text-blue-700 font-medium border-blue-200 shadow-2xs"
                : "bg-white text-slate-500 border-slate-200 hover:text-slate-700"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#3b82f6] inline-block" />
            Phase C (L3)
          </button>
        </div>
      </div>

      {/* Main Chart Area */}
      <div className="h-72 w-full min-w-0">
        {loading && !chartData.length ? (
          <div className="h-full flex items-center justify-center text-slate-500 text-xs">
            Loading AC {type} telemetry...
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center text-rose-600 text-xs">
            {error}
          </div>
        ) : !chartData.some(row => (activePhases.l1 && row.l1 != null) ||
          (activePhases.l2 && row.l2 != null) || (activePhases.l3 && row.l3 != null)) ? (
          <div className="flex h-full items-center justify-center px-3 text-center text-xs text-slate-500">
            {requestScope ? "No readings for the selected phases and dates." : "No inverter is available for this selection."}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={chartData} margin={{ top: 10, right: 25, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                stroke={isVoltage ? "#b45309" : "#0284c7"}
                fontSize={11}
                tickLine={false}
                domain={isVoltage ? ['auto', 'auto'] : [0, 'auto']}
                unit={` ${unit}`}
                width={50}
              />
              <Tooltip
                content={({ active, payload, label }: any) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs shadow-xl min-w-44">
                      <p className="text-slate-700 font-medium mb-1.5 border-b border-slate-100 pb-1">{label}</p>
                      {payload.map((p: any) => (
                        <div key={p.dataKey} className="flex items-center justify-between gap-4 py-0.5">
                          <span style={{ color: p.color }} className="font-medium">
                            {p.name}:
                          </span>
                          <span className="font-bold text-slate-900">
                            {p.value != null ? `${Number(p.value).toFixed(isVoltage ? 1 : 2)} ${unit}` : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                formatter={(val: string) => <span className="text-slate-700">{val}</span>}
              />

              {activePhases.l1 && (
                <Line
                  type="monotone"
                  dataKey="l1"
                  name={isVoltage ? "AC Voltage L1" : "AC Current L1"}
                  stroke="#ef4444"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}
              {activePhases.l2 && (
                <Line
                  type="monotone"
                  dataKey="l2"
                  name={isVoltage ? "AC Voltage L2" : "AC Current L2"}
                  stroke="#eab308"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}
              {activePhases.l3 && (
                <Line
                  type="monotone"
                  dataKey="l3"
                  name={isVoltage ? "AC Voltage L3" : "AC Current L3"}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              )}

              {chartData.length > 50 && (
                <Brush dataKey="label" height={18} stroke="#cbd5e1" fill="#f1f5f9" travellerWidth={6} />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <p className="text-[10px] text-slate-500 text-right">
        Exact SolisCloud AC {isVoltage ? "Voltage in Volts (V)" : "Current in Amperes (A)"} per phase for {inverterLabel}.
      </p>
    </div>
  );
}
