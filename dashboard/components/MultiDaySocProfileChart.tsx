"use client";

import { readChartResponse } from "@/lib/readChartResponse";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Brush,
} from "recharts";
import { BatteryCharging, RefreshCw } from "lucide-react";

interface MultiDaySocPoint {
  bucket: string;
  avg_soc: number;
  charge_kw: number;
  discharge_kw: number;
  sample_count: number;
}

interface MultiDaySocProfileChartProps {
  plantName: string;
  stationId?: string;
  inverterSn?: string;
  batterySn?: string;
  dateFrom: string;
  dateTo: string;
  granularity: "5min" | "hourly" | "daily";
}

function formatBucket(bucket: string, granularity: string) {
  const d = new Date(bucket);
  if (granularity === "daily") {
    return d.toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" });
  }
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MultiDaySocProfileChart({
  plantName,
  stationId,
  inverterSn,
  batterySn,
  dateFrom,
  dateTo,
  granularity,
}: MultiDaySocProfileChartProps) {
  const [data, setData] = useState<MultiDaySocPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSoc, setShowSoc] = useState(true);
  const [showCharge, setShowCharge] = useState(true);
  const [showDischarge, setShowDischarge] = useState(true);
  const requestRef = useRef(0);

  const fetchData = useCallback(async () => {
    const id = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        source: "soc-profile",
        dateFrom,
        dateTo,
        granularity,
      });
      if (stationId) params.append("stationId", stationId);
      if (inverterSn) params.set("inverterSn", inverterSn);
      if (batterySn) params.set("batterySn", batterySn);

      const res = await fetch(`/api/bms/temperature-history?${params.toString()}`, { cache: "no-store" });
      const json = await readChartResponse(res);
      if (!json.success) throw new Error(json.error || "Failed to load multi-day SOC profile");
      if (id === requestRef.current) {
        setError(null);
        setData(json.data || []);
      }
    } catch (e: any) {
      if (id === requestRef.current) setError(e.message);
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [stationId, inverterSn, batterySn, dateFrom, dateTo, granularity]);

  useEffect(() => {
    fetchData();
    return () => {
      requestRef.current++;
    };
  }, [fetchData]);

  const chartData = useMemo(() => {
    return data.map((pt) => ({
      ...pt,
      label: formatBucket(pt.bucket, granularity),
    }));
  }, [data, granularity]);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <BatteryCharging className="w-4 h-4 text-[#f37021]" />
            Multi-Day Battery Charge/Discharge Profile &amp; SOC %
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {plantName} · {dateFrom} to {dateTo} ({granularity})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setShowSoc((v) => !v)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                showSoc ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              SOC
            </button>
            <button
              type="button"
              onClick={() => setShowCharge((v) => !v)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                showCharge ? "bg-emerald-600 text-white" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Charge
            </button>
            <button
              type="button"
              onClick={() => setShowDischarge((v) => !v)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                showDischarge ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Discharge
            </button>
          </div>

          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 transition"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      <div className="h-80 w-full min-w-0">
        {loading && !chartData.length ? (
          <div className="h-full flex items-center justify-center text-slate-400 text-xs">
            Loading multi-day SOC &amp; power profile...
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center text-rose-500 text-xs">{error}</div>
        ) : !chartData.length ? (
          <div className="h-full flex items-center justify-center text-slate-400 text-xs">
            No multi-day SOC / Charge / Discharge data available for this range.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} interval="preserveStartEnd" />
              <YAxis yAxisId="power" stroke="#64748b" fontSize={11} tickLine={false} unit=" kW" width={55} />
              <YAxis
                yAxisId="soc"
                orientation="right"
                stroke="#f37021"
                fontSize={11}
                tickLine={false}
                domain={[0, 100]}
                unit="%"
                width={45}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#ffffff",
                  borderColor: "#e2e8f0",
                  borderRadius: "0.75rem",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
              {showCharge && (
                <Bar yAxisId="power" dataKey="charge_kw" name="Charge (kW)" fill="#16a34a" radius={[3, 3, 0, 0]} />
              )}
              {showDischarge && (
                <Bar yAxisId="power" dataKey="discharge_kw" name="Discharge (kW)" fill="#2563eb" radius={[3, 3, 0, 0]} />
              )}
              {showSoc && (
                <Line
                  yAxisId="soc"
                  type="monotone"
                  dataKey="avg_soc"
                  name="SOC (%)"
                  stroke="#f37021"
                  strokeWidth={2.5}
                  dot={false}
                  connectNulls
                />
              )}
              {chartData.length > 50 && (
                <Brush dataKey="label" height={18} stroke="#cbd5e1" fill="#f8fafc" travellerWidth={6} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
