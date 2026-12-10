"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, RefreshCw, Sun } from "lucide-react";
import { exportToExcel } from "@/lib/excelExport";

const periods = ["Day", "Month", "Year", "Custom"] as const;
type Period = (typeof periods)[number];
const benchmarks = [3.5, 4, 4.5];
const reportTitle = "PV Generation & Ideal Yield Report";
const labels = ["Plant Name", "Installed Solar (kWp)", "Ideal Generation (3.5H | 4H | 4.5H) (kWh)", "Yield (kWh)", "Performance @4H (%)"];
const colors = ["text-amber-700", "text-emerald-700", "text-blue-700"];
const iso = (date: Date) => date.toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

interface PvPlantRow {
  id: string;
  name: string;
  capacityKwp: string | null;
  yieldKwh: string;
  recordedDays: number;
}

function shiftDate(date: string, period: Period, direction: number) {
  const [year, month, day] = date.split("-").map(Number);
  if (period === "Year") return iso(new Date(Date.UTC(year + direction, 0, 1)));
  if (period === "Month") return iso(new Date(Date.UTC(year, month - 1 + direction, 1)));
  return iso(new Date(Date.UTC(year, month - 1, day + direction)));
}

export default function SolisPvReportView() {
  const [period, setPeriod] = useState<Period>("Day");
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [refresh, setRefresh] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const currentDay = today();
  const periodDate = period === "Month" ? date.slice(0, 7) + "-01"
    : period === "Year" ? date.slice(0, 4) + "-01-01" : date;
  const custom = period === "Custom";
  const valid = !custom || Boolean(from && to && from <= to && to <= currentDay);
  const key = JSON.stringify([period, custom ? [from, to] : periodDate, refresh]);
  const [result, setResult] = useState<{ key: string; rows: PvPlantRow[]; failed: boolean }>();
  const settled = result?.key === key ? result : undefined;
  const loading = valid && !settled;
  const nextDate = shiftDate(date, period, 1);
  const rows = settled?.rows.map(row => {
    const capacity = Number(row.capacityKwp);
    const expected = capacity * row.recordedDays;
    return {
      ...row,
      installed: capacity > 0 ? Math.round(capacity) : null,
      ideal: expected > 0 ? benchmarks.map(hours => Math.round(expected * hours)) : [],
      yield: Math.round(Number(row.yieldKwh)),
      performance: expected > 0 ? Math.round(Number(row.yieldKwh) / (expected * 4) * 100) : null,
    };
  }) ?? [];

  const selection = custom ? from + " to " + to : period === "Year" ? date.slice(0, 4)
    : period === "Month" ? date.slice(0, 7) : date;
  const reportFilename = "pv-report-" + selection.replaceAll(" ", "-");
  const exportDisabled = !rows.length || loading || !valid;

  const exportReport = () => {
    exportToExcel([
      {sheetName: "PV Report", data: rows.map(row => ({
        [labels[0]]: row.name,
        [labels[1]]: row.installed ?? "Unavailable",
        [labels[2]]: row.ideal.length ? row.ideal.join(" | ") : "Unavailable",
        [labels[3]]: row.yield,
        [labels[4]]: row.performance ?? "Unavailable",
      }))},
      {sheetName: "Filters", data: [{Period: period, Selection: selection}]},
    ], reportFilename, {centered: true});
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    setPdfError(false);
    try {
      const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", format: "a4" });
      const reportGreen = "#107a43";
      doc.setProperties({ title: reportTitle });
      doc.setFillColor(reportGreen);
      doc.rect(0, 0, doc.internal.pageSize.getWidth(), 22, "F");
      doc.setTextColor("#ffffff");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.text(reportTitle, 14, 11);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text("P2G-CLOUD", 14, 17);
      doc.setTextColor("#334155");
      doc.text(`${period} | ${selection}`, 14, 30);

      autoTable(doc, {
        startY: 35,
        head: [labels],
        body: rows.map(row => [
          row.name,
          row.installed ?? "Unavailable",
          row.ideal.length ? row.ideal.join(" | ") : "Unavailable",
          row.yield,
          row.performance ?? "Unavailable",
        ]),
        styles: { halign: "center", textColor: "#1e293b" },
        headStyles: { fillColor: reportGreen, textColor: "#ffffff" },
        alternateRowStyles: { fillColor: "#f0fdf4" },
        columnStyles: { 0: { halign: "left", fontStyle: "bold" }, 3: { fontStyle: "bold" } },
        rowPageBreak: "avoid",
      });
      doc.save(reportFilename + ".pdf");
    } catch {
      setPdfError(true);
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const params = new URLSearchParams({type: "pv", period: period.toLowerCase()});
    if (custom) {
      params.set("dateFrom", from);
      params.set("dateTo", to);
    } else {
      params.set("date", periodDate);
    }
    fetch("/api/reports?" + params, {signal: controller.signal, cache: "no-store"})
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.rows)) throw new Error("PV report unavailable");
        if (!controller.signal.aborted) setResult({key, rows: data.rows, failed: false});
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({key, rows: [], failed: true});
      });
    return () => controller.abort();
  }, [key, period, periodDate, custom, from, to, valid]);

  return (
    <div className="noc-screen min-w-0 space-y-4 sm:space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
            <Sun className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{reportTitle}</h1>
            <p className="text-xs text-slate-600">Ideal generation uses the installed capacity and each plant’s recorded days in the selected period.</p>
          </div>
        </div>

        <div className="grid w-full min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div aria-label="PV report period" role="group" className="grid grid-cols-4 rounded-lg bg-slate-100 p-1">
            {periods.map(option => (
              <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)}
                className="min-h-9 rounded-md px-2 text-xs font-medium text-slate-700 aria-pressed:bg-white aria-pressed:text-amber-800 aria-pressed:shadow-sm sm:px-3">
                {option}
              </button>
            ))}
          </div>
            <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={loading || !valid} onClick={() => setRefresh(value => value + 1)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-50">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button type="button" disabled={exportDisabled} onClick={exportReport}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-emerald-700 disabled:opacity-50">
            <Download size={14} /> Export Report
          </button>
          <button type="button" disabled={exportDisabled || exportingPdf} onClick={exportPdf}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-emerald-700 disabled:opacity-50">
            <FileText size={14} /> {exportingPdf ? "Exporting PDF…" : "Export PDF"}
          </button>
            </div>
          </div>
          {pdfError && <p role="alert" className="text-xs text-red-700">Could not export the PDF. Try again.</p>}
          <div className="flex min-w-0 items-end">
          {!custom && (
            <div className="flex min-w-0 items-center rounded-lg bg-slate-100">
              <button type="button" aria-label={"Previous " + period.toLowerCase()}
                onClick={() => setDate(shiftDate(date, period, -1))} className="grid size-10 place-items-center">
                <ChevronLeft size={16} />
              </button>
              {period === "Year" ? (
                <span className="min-w-20 text-center text-sm tabular-nums">{date.slice(0, 4)}</span>
              ) : (
                <input aria-label={"Report " + period.toLowerCase()} type={period === "Month" ? "month" : "date"}
                  value={period === "Month" ? date.slice(0, 7) : date}
                  max={period === "Month" ? currentDay.slice(0, 7) : currentDay}
                  onChange={event => {
                    const value = event.target.value;
                    if (value) setDate(period === "Month" ? value + "-01" : value);
                  }}
                  className="min-w-0 bg-transparent px-1 text-sm tabular-nums" />
              )}
              <button type="button" aria-label={"Next " + period.toLowerCase()}
                disabled={nextDate > currentDay} onClick={() => setDate(nextDate)}
                className="grid size-10 place-items-center disabled:opacity-30">
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {custom && (
            <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
              <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
                From
                <input type="date" value={from} max={to || currentDay} onChange={event => setFrom(event.target.value)}
                  className="min-h-10 w-full min-w-0 rounded-lg border border-slate-200 px-2 sm:w-36" />
              </label>
              <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
                To
                <input type="date" value={to} min={from || undefined} max={currentDay} onChange={event => setTo(event.target.value)}
                  className="min-h-10 w-full min-w-0 rounded-lg border border-slate-200 px-2 sm:w-36" />
              </label>
            </div>
          )}
          </div>
        </div>
      </section>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-busy={loading}>
        {!valid || loading || settled?.failed || !rows.length ? (
          <p role={settled?.failed ? "alert" : "status"} className="p-6 text-center text-sm text-slate-600">
            {!valid ? "Choose a valid From and To date." : loading ? "Loading PV report…" : settled?.failed ? "Could not load the PV report. Select Refresh to try again." : "No PV yield readings for this period."}
          </p>
        ) : (
          <table className="w-full table-fixed border-collapse text-center text-[11px] tabular-nums sm:table-auto sm:text-sm">
            <colgroup>
              <col className="w-[24%] sm:w-auto" />
              <col className="w-[16%] sm:w-auto" />
              <col className="w-[29%] sm:w-auto" />
              <col className="w-[14%] sm:w-auto" />
              <col className="w-[17%] sm:w-auto" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                {labels.map((label, index) => <th key={label} scope="col" className={`px-1 py-2 text-[10px] leading-tight [overflow-wrap:anywhere] sm:px-4 sm:py-3 sm:text-xs ${index === 0 ? "text-left" : "text-center"}`}>{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(row => {
                const {performance} = row;
                return (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-1 py-2 text-left font-semibold text-slate-900 [overflow-wrap:anywhere] sm:px-4 sm:py-3">{row.name}</td>
                    <td className="px-1 py-2 [overflow-wrap:anywhere] sm:px-4 sm:py-3">{row.installed ?? "Unavailable"}</td>
                    <td className="px-1 py-2 font-medium [overflow-wrap:anywhere] sm:px-4 sm:py-3">
                      {row.ideal.length ? <span className="inline-flex flex-wrap justify-center gap-x-1">
                        {row.ideal.map((value, index) => <span className={colors[index]} key={benchmarks[index]}>
                          {index > 0 && <span className="mr-1 text-slate-400">|</span>}{value}
                        </span>)}
                      </span> : "Unavailable"}
                    </td>
                    <td className="px-1 py-2 font-semibold text-emerald-700 [overflow-wrap:anywhere] sm:px-4 sm:py-3">{row.yield}</td>
                    <td className="px-1 py-2 [overflow-wrap:anywhere] sm:px-4 sm:py-3">
                      {performance === null ? "Unavailable" : <span className={"rounded-md px-1 py-0.5 font-semibold sm:px-2 " +
                        (performance >= 80 ? "bg-emerald-50 text-emerald-700" : performance >= 50 ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700")}>{performance}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
