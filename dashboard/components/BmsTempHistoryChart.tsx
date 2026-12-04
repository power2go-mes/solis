"use client";

import { readChartResponse } from "@/lib/readChartResponse";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import { fetchDashboardData } from "@/lib/fetchDashboardData";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
  Brush,
} from "recharts";
import { Thermometer, RefreshCw, AlertTriangle, Zap } from "lucide-react";

interface BmsTempPoint {
  battery_sn?: string;
  sample_count: number;
  bucket: string;
  inverter_sn: string;
  station_id?: string;
  min_temp_c: number | null;
  avg_temp_c: number | null;
  avg_load_kw?: number | null;
  estimated?: boolean;
  max_temp_c: number | null;
  min_temp_location?: string;
  max_temp_location?: string;
  soc_percent?: number;
  l1_kw?: number;
  l2_kw?: number;
  l3_kw?: number;
}

interface BmsTempHistoryChartProps {
  source: "cell" | "inverter" | "load" | "inverter-load" | "phase-load";
  batteries: { sn: string; inverterSn?: string }[];
  plantName?: string;
  inverterSn?: string;
  batterySn?: string;
  availableInverters?: { sn: string; label: string }[];
  loadPlants?: { id: string; name: string }[];
  globalDateFrom?: string;
  globalDateTo?: string;
  globalGranularity?: "5min" | "hourly" | "daily";
  hideFilters?: boolean;
}

const INVERTER_COLORS: Record<string, { min: string; avg: string; max: string }> = {
  default: { min: "#3b82f6", avg: "#f59e0b", max: "#ef4444" },
  alt1: { min: "#0d9488", avg: "#8b5cf6", max: "#f97316" },
  alt2: { min: "#06b6d4", avg: "#ec4899", max: "#84cc16" },
};

function getInverterColors(idx: number) {
  const keys = Object.keys(INVERTER_COLORS);
  return INVERTER_COLORS[keys[idx % keys.length]];
}

function formatBucket(bucket: string, granularity: string) {
  const d = new Date(bucket);
  if (granularity === "daily") return d.toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" });
  if (granularity === "hourly") return d.toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
  return d.toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
}

function cellLabel(location?: string | null) {
  const raw = location?.trim();
  if (!raw || /^0+(?:-0+)*$/.test(raw)) return "Cell unavailable";
  const match = /^(?:\d+-)*(\d+)$/.exec(raw);
  if (!match) return `Location ${raw}`;
  return raw.includes("-") ? `Cell ${match[1]} (${raw})` : `Cell ${raw}`;
}

const CustomTooltip = ({ active, payload, label, cell, unit }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="max-w-[min(16rem,75vw)] break-words bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl">
      <p className="text-gray-300 font-medium mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }} className="mb-0.5">
          {p.name}: <span className="font-bold">{p.value != null ? `${p.value.toFixed(unit === "kW" ? 2 : 1)} ${unit}` : "—"}</span>
          {cell && <span className="ml-2 text-gray-300">{cellLabel(p.payload?.[`location_${p.dataKey}`])}</span>}
        </p>
      ))}
    </div>
  );
};

export default function BmsTempHistoryChart({
  source,
  plantName,
  inverterSn,
  batterySn,
  batteries,
  availableInverters,
  loadPlants,
  globalDateFrom,
  globalDateTo,
  globalGranularity,
  hideFilters = false,
}: BmsTempHistoryChartProps) {
  const [data, setData] = useState<BmsTempPoint[]>([]);
  const cell = source === "cell";
  const load = source === "load";
  const inverterLoad = source === "inverter-load";
  const phaseLoad = source === "phase-load";
  const power = load || inverterLoad || phaseLoad;
  const unit = phaseLoad ? "kVA" : power ? "kW" : "°C";
  const HistoryIcon = power ? Zap : Thermometer;
  const title = load ? "Total Load History" : inverterLoad ? "Inverter Bypass Load History"
    : phaseLoad ? "Total Phase Load Division (L1 / L2 / L3)"
    : cell ? "Battery Cell Temperature History" : "Inverter Temperature History";
  const request = React.useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailableInverters, setUnavailableInverters] = useState<string[]>([]);

  // Filters
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" });
  const today = dayFormat.format(new Date());
  const sevenDaysAgo = dayFormat.format(new Date(Date.now() - 7 * 86400000));
  const [dateFrom, setDateFrom] = useState(power ? today : sevenDaysAgo);
  const [dateTo, setDateTo] = useState(today);
  const [granularity, setGranularity] = useState<"5min" | "hourly" | "daily">(power ? "5min" : "hourly");
  const [selectedInverter, setSelectedInverter] = useState<string>(inverterSn || "all");
  const [selectedBattery, setSelectedBattery] = useState("all");
  const pack = batterySn || (batteries.some(b => b.sn === selectedBattery) ? selectedBattery : "all");
  const [showMin, setShowMin] = useState(true);
  const [showMax, setShowMax] = useState(true);
  const plantIds = load ? (loadPlants ?? []).map(plant => plant.id).sort().join(",") : "";
  const inverterIds = load ? "" : (availableInverters ?? [])
    .filter(i => (!inverterSn || i.sn === inverterSn) && (selectedInverter === "all" || i.sn === selectedInverter))
    .map(i => i.sn).sort().join(",");
  const hasScope = Boolean(load ? plantIds : inverterIds);

  // Sync selectedInverter with inverterSn prop if changed externally
  useEffect(() => {
    setSelectedInverter(inverterSn || "all");
  }, [inverterSn, plantName]);

  useEffect(() => {
    if (globalDateFrom) setDateFrom(globalDateFrom);
  }, [globalDateFrom]);

  useEffect(() => {
    if (globalDateTo) setDateTo(globalDateTo);
  }, [globalDateTo]);

  useEffect(() => {
    if (globalGranularity) setGranularity(globalGranularity);
  }, [globalGranularity]);

  const fetchData = useCallback(async (background = false, force = false) => {
    const id = ++request.current;
    if (!background) {
      setLoading(true);
      setError(null);
      setUnavailableInverters([]);
    }
    try {
      const params = new URLSearchParams({
        granularity,
        dateFrom,
        dateTo,
      });
      params.set("source", source);
      const ids = load ? plantIds : inverterIds;
      if (!ids) {
        setData([]);
        return;
      }
      for (const id of ids.split(",")) params.append(load ? "stationId" : "sn", id);
      if (cell && pack !== "all") params.set("batterySn", pack);

      const ttl = dateTo === today ? 90_000 : 600_000;
      const res = await fetchDashboardData(`/api/bms/temperature-history?${params.toString()}`, force ? 0 : ttl);
      const json = await readChartResponse(res);
      if (!json.success) throw new Error(json.error || "API error");
      if (id === request.current) {
        setError(null);
        if (!background || (json.data && json.data.length > 0)) {
          setData(json.data || []);
          setUnavailableInverters(json.unavailableInverters ?? []);
        }
      }
    } catch (e: any) {
      if (!background && id === request.current) setError(e.message);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [source, cell, load, plantIds, inverterIds, pack, granularity, dateFrom, dateTo, today]);

  useEffect(() => {
    fetchData();
    return () => { request.current++; };
  }, [fetchData]);
  const refreshHistory = useCallback(async () => {
    if (hasScope && !loading && dateTo === today) await fetchData(true);
  }, [fetchData, hasScope, loading, dateTo, today]);
  useBackgroundRefresh(refreshHistory, 120_000);

  // Pivot: group by bucket, merge inverter series
  const chartData = useMemo(() => {
    const map = new Map<string, Record<string, any>>();
    data.forEach((pt) => {
      const key = new Date(pt.bucket).toISOString();
      if (!map.has(key)) map.set(key, { bucket: key, label: formatBucket(pt.bucket, granularity) });
      const entry = map.get(key)!;
      if (phaseLoad) {
        entry["l1"] = pt.l1_kw;
        entry["l2"] = pt.l2_kw;
        entry["l3"] = pt.l3_kw;
        entry["total"] = (pt as any).total_kw ?? Math.round(((pt.l1_kw || 0) + (pt.l2_kw || 0) + (pt.l3_kw || 0)) * 100) / 100;
      } else {
        const snShort = load && pt.estimated ? `${pt.station_id}:estimated`
          : load ? pt.station_id : cell ? pt.battery_sn : pt.inverter_sn;
        if (cell) {
          const minValid = pt.min_temp_c != null && pt.min_temp_c > -100 && cellLabel(pt.min_temp_location) !== "Cell unavailable";
          const maxValid = pt.max_temp_c != null && pt.max_temp_c > -100 && cellLabel(pt.max_temp_location) !== "Cell unavailable";
          if (minValid) {
            entry[`min_${snShort}`] = pt.min_temp_c;
            entry[`location_min_${snShort}`] = pt.min_temp_location;
          }
          if (maxValid) {
            entry[`max_${snShort}`] = pt.max_temp_c;
            entry[`location_max_${snShort}`] = pt.max_temp_location;
          }
        } else {
          entry[`min_${snShort}`] = pt.min_temp_c;
          entry[`avg_${snShort}`] = power ? pt.avg_load_kw : pt.avg_temp_c;
          entry[`max_${snShort}`] = pt.max_temp_c;
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
  }, [data, granularity, cell, load, power, phaseLoad]);

  // Unique inverter SNs in result (excluding batteries with only unavailable cell temps)
  const seriesIds = [...new Set(
    data
      .filter((d) => {
        if (!cell) return true;
        const minValid = d.min_temp_c != null && d.min_temp_c > -100 && cellLabel(d.min_temp_location) !== "Cell unavailable";
        const maxValid = d.max_temp_c != null && d.max_temp_c > -100 && cellLabel(d.max_temp_location) !== "Cell unavailable";
        return minValid || maxValid;
      })
      .map(d => load && d.estimated ? `${d.station_id}:estimated`
        : load ? d.station_id : cell ? d.battery_sn : d.inverter_sn)
  )].filter((id): id is string => !!id);
  const batteryLabel = (sn: string) => {
    const inv = batteries.find(b => b.sn === sn)?.inverterSn;
    return inv ? `${availableInverters?.find(i => i.sn === inv)?.label || inv} · ${sn.startsWith(inv) ? sn.slice(inv.length) : sn}` : sn;
  };

  const hasData = chartData.length > 0;
  const readingCount = data.reduce((total, point) => total + point.sample_count, 0);


  return (
    <div className="w-full min-w-0 bg-gray-900 rounded-xl border border-gray-700 p-3 sm:p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <HistoryIcon className="shrink-0 text-orange-400" size={18} />
          <h3 className="text-white font-semibold text-sm">{title}</h3>
          {plantName && <span className="text-gray-400 text-xs">— {plantName}</span>}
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

      {/* Filters row */}
      {!hideFilters && (
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex items-center gap-1">
          <label className="text-xs text-gray-400">From</label>
          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            max={dateTo}
            onChange={(e) => setDateFrom(e.target.value)}
            className="bg-gray-800 text-white text-xs rounded px-2 py-1 border border-gray-600 focus:outline-none focus:border-blue-500"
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
            className="bg-gray-800 text-white text-xs rounded px-2 py-1 border border-gray-600 focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          aria-label="Reading interval"
          value={granularity}
          onChange={(e) => setGranularity(e.target.value as any)}
          className="bg-gray-800 text-white text-xs rounded px-2 py-1 border border-gray-600 focus:outline-none focus:border-blue-500"
        >
          <option value="5min">5-minute</option>
          <option value="hourly">Hourly</option>
          <option value="daily">Daily</option>
        </select>
        {!load && !phaseLoad && <select
          aria-label={inverterLoad ? "Filter bypass load by inverter" : cell ? "Filter battery temperature by battery" : "Filter inverter temperature by inverter"}
          disabled={cell ? !!batterySn : !!inverterSn}
          value={cell ? pack : selectedInverter}
          onChange={e => cell ? setSelectedBattery(e.target.value) : setSelectedInverter(e.target.value)}
          className="min-w-0 max-w-full bg-gray-800 text-white text-xs rounded px-2 py-1 border border-gray-600"
        >
          <option value="all">{cell ? "All Batteries" : "All Inverters"}</option>
          {cell ? batteries.map(b => <option key={b.sn} value={b.sn}>{batteryLabel(b.sn)}</option>)
            : availableInverters?.map(i => <option key={i.sn} value={i.sn}>{i.label}</option>)}
        </select>}

        {/* Series toggles */}
        {cell && <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          {[
            { key: "showMin", label: "Min", color: "#3b82f6", state: showMin, toggle: () => setShowMin(v => !v) },
            { key: "showMax", label: "Max", color: "#ef4444", state: showMax, toggle: () => setShowMax(v => !v) },
          ].map((s) => (
            <button
              key={s.key}
              onClick={s.toggle}
              className={`flex items-center gap-1 text-xs px-2 py-1 rounded-full border transition ${s.state ? "border-current opacity-100" : "border-gray-600 opacity-40"
                }`}
              style={{ color: s.color, borderColor: s.state ? s.color : undefined }}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </button>
          ))}
        </div>}
      </div>
      )}

      {!loading && !error && hasData && <p className="text-xs text-gray-400">
        {readingCount} {readingCount === 1 ? "reading" : "readings"}
      </p>}
      {load && !loading && !error && chartData.length === 1 && (
        <p className="text-xs text-amber-300">
          Only one Total Load interval is available for these dates.
        </p>
      )}
      {!loading && unavailableInverters.length > 0 && (
        <p className="text-xs text-amber-300">
          SolisCloud had no bypass load readings for part of this selection for{" "}
          {unavailableInverters.map(sn => availableInverters?.find(i => i.sn === sn)?.label || sn).join(", ")}.
        </p>
      )}

      {/* Chart */}
      <div className="relative h-64 w-full min-w-0 sm:h-72 lg:h-80">
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900/70 rounded-lg z-10">
            <RefreshCw className="animate-spin text-blue-400" size={24} />
          </div>
        )}
        {error && !loading && (
          <div className="flex items-center justify-center h-full text-red-400 text-sm gap-2">
            <AlertTriangle size={16} /> {error}
          </div>
        )}
        {!error && !loading && !hasData && (
          <div className="flex flex-col items-center justify-center h-full text-center text-gray-500 text-sm gap-2">
            <HistoryIcon size={28} />
            <span>{load && !hasScope ? "Plant telemetry is unavailable for this selection." : "No readings for this selection."}</span>

          </div>
        )}
        {!error && hasData && (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={chartData} margin={{ top: 5, right: 16, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
              <XAxis
                dataKey="label"
                tick={{ fill: "#9ca3af", fontSize: 10 }}
                interval="preserveStartEnd"
                minTickGap={20}
                tickLine={false}
              />
              <YAxis
                width={52}
                tick={{ fill: "#9ca3af", fontSize: 10 }}
                tickFormatter={(v) => power ? String(v) : `${v}°`}
                domain={["auto", "auto"]}
                label={{ value: unit, position: "insideLeft", offset: 0, fill: "#9ca3af", fontSize: 10 }}
              />
              <Tooltip content={<CustomTooltip cell={cell} unit={unit} />} />
              <Legend
                formatter={(value) => <span style={{ color: "#d1d5db", fontSize: 11 }}>{value}</span>}
              />
              {phaseLoad ? (
                <>
                  <Line
                    key="l1"
                    type="monotone"
                    dataKey="l1"
                    name="Phase A (L1 Apparent Power kVA)"
                    stroke="#ef4444"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    key="l2"
                    type="monotone"
                    dataKey="l2"
                    name="Phase B (L2 Apparent Power kVA)"
                    stroke="#eab308"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    key="l3"
                    type="monotone"
                    dataKey="l3"
                    name="Phase C (L3 Apparent Power kVA)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    key="total"
                    type="monotone"
                    dataKey="total"
                    name="Total apparent power (kVA)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              ) : (
                seriesIds.map((sn, idx) => {
                  const colors = getInverterColors(idx);
                  const snShort = sn;
                  const estimated = load && sn.endsWith(":estimated");
                  const stationId = estimated ? sn.slice(0, -":estimated".length) : sn;
                  const label = load ? loadPlants?.find(plant => plant.id === stationId)?.name || stationId
                    : cell ? batteryLabel(sn) : availableInverters?.find(i => i.sn === sn)?.label || `Inv …${snShort}`;
                  return (
                    <React.Fragment key={sn}>
                      {cell && showMin && (
                        <Line
                          key={`min_${sn}`}
                          type="monotone"
                          dataKey={`min_${snShort}`}
                          name={`Min — ${label}`}
                          stroke={colors.min}
                          strokeWidth={1.5}
                          dot={false}
                          connectNulls
                        />
                      )}
                      {!cell && (
                        <Line
                          key={`avg_${sn}`}
                          type={power ? "linear" : "monotone"}
                          dataKey={`avg_${snShort}`}
                          name={estimated ? `Estimated Load — ${label}`
                            : load ? `Total Load — ${label}` : inverterLoad ? label : `Avg — ${label}`}
                          stroke={estimated ? "#fbbf24" : load && loadPlants?.length === 1 ? "#8b5cf6" : colors.avg}
                          strokeDasharray={estimated ? "5 4" : undefined}
                          strokeWidth={2}
                          dot={load && chartData.filter(point => point[`avg_${snShort}`] != null).length === 1}
                          connectNulls={!load}
                        />
                      )}
                      {cell && showMax && (
                        <Line
                          key={`max_${sn}`}
                          type="monotone"
                          dataKey={`max_${snShort}`}
                          name={`Max — ${label}`}
                          stroke={colors.max}
                          strokeWidth={1.5}
                          dot={false}
                          connectNulls
                        />
                      )}
                    </React.Fragment>
                  );
                })
              )}
              {chartData.length > 50 && <Brush dataKey="label" height={18} stroke="#4b5563" fill="#1f2937" travellerWidth={6} />}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Footer note */}
      <p className="text-[10px] text-gray-600 text-right">
        {phaseLoad ? "Apparent power (kVA) from voltage × current. The dashed line shows the sum of the three displayed phases."
          : load ? "Dashed values are estimates from inverter readings or archived plant curves."
          : inverterLoad ? "SolisCloud bypass load in kW. Five-minute intervals appear five minutes after they close. Inverters can report at different times."
            : cell ? "Lowest and highest cell sensor temperatures reported by the battery BMS."
              : "Inverter sensor temperature in °C. Each line shows one inverter’s average temperature for the selected interval."}
      </p>
    </div>
  );
}
