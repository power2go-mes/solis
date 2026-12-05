"use client";

import React, { useEffect, useState } from "react";
import { Sun, RefreshCw } from "lucide-react";

interface PvPlantRow {
  id: string;
  name: string;
  capacityKwp: number;
  dailyYieldKwh: number;
}

export default function SolisPvReportView() {
  const [rows, setRows] = useState<PvPlantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportDate, setReportDate] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date())
  );

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports?type=plant&period=day&date=${encodeURIComponent(reportDate)}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.rows)) {
        setRows(
          json.rows.map((r: any) => ({
            id: String(r.id || r.station_id || r.name),
            name: String(r.name || r.stationName || "Unknown"),
            capacityKwp: Number(r.capacityKwp || r.installed_capacity_kw || 0),
            dailyYieldKwh: Number(r.yieldKwh ?? r.dailyYieldKwh ?? r.yield_kwh ?? 0),
          }))
        );
      }
    } catch (err) {
      console.error("Failed to load PV report:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [reportDate]);

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Sun className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">PV Generation & Ideal Yield Report</h1>
            <p className="text-xs text-slate-500">
              Deployed Solar vs. Ideal Generation (3.5h / 4.0h / 4.5h) and Actual PV Efficiency
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
          />
          <button
            onClick={loadData}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="responsive-data-table w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4">Plant Name</th>
                <th className="py-3.5 px-4">Deployed Solar (x)</th>
                <th className="py-3.5 px-4">Ideal Generation (3.5h | 4h | 4.5h)</th>
                <th className="py-3.5 px-4">Actual PV (Today)</th>
                <th className="py-3.5 px-4">Efficiency (Actual / 3.5x)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400 text-xs">
                    Loading PV report data...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400 text-xs">
                    No plant data available for {reportDate}.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const x = row.capacityKwp;
                  const ideal35 = x * 3.5;
                  const ideal40 = x * 4.0;
                  const ideal45 = x * 4.5;
                  const effPct = ideal35 > 0 ? (row.dailyYieldKwh / ideal35) * 100 : 0;

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                      <td data-label="Plant" className="py-3.5 px-4 font-semibold text-slate-900">{row.name}</td>
                      <td data-label="Deployed solar" className="py-3.5 px-4 font-mono text-slate-700">{x.toFixed(2)} kWp</td>
                      <td data-label="Ideal generation" className="py-3.5 px-4 font-mono text-xs text-slate-700">
                        <span className="text-amber-700 font-semibold">{ideal35.toFixed(1)}</span>
                        <span className="text-slate-300 mx-1.5">|</span>
                        <span className="text-emerald-700 font-semibold">{ideal40.toFixed(1)}</span>
                        <span className="text-slate-300 mx-1.5">|</span>
                        <span className="text-blue-700 font-semibold">{ideal45.toFixed(1)}</span>
                        <span className="text-slate-400 ml-1">kWh</span>
                      </td>
                      <td data-label="Actual PV today" className="py-3.5 px-4 font-mono font-bold text-emerald-700">
                        {row.dailyYieldKwh.toFixed(2)} kWh
                      </td>
                      <td data-label="Efficiency" className="py-3.5 px-4 font-mono font-bold">
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs ${
                            effPct >= 80
                              ? "bg-emerald-50 text-emerald-700"
                              : effPct >= 50
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {effPct.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
