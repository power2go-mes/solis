"use client";

import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import { ChevronLeft, ChevronRight, Download, FileText, RefreshCw, Sun } from "lucide-react";
import { exportToExcel } from "@/lib/excelExport";

const periods = ["Day", "Month", "Year", "Custom"] as const;
type Period = (typeof periods)[number];
const reportTitle = "PV Generation & Ideal Yield Report";
const labels = ["Plant Name", "Import (kWh)", "Consumption (kWh)", "Discharge (kWh)", "Charge (kWh)", "Actual Gen (kWh)", "Generation at 4H (kWh)", "Efficiency (kWh)", "Installed Solar (KW)", "Export (kWh)"];
const excelHeaderRows = [["Plant Name", "Import", "Consumption", "Discharge", "Charge", "Actual Gen", "Generation", "Efficiency", "Installed Solar", "Export"], ["", "(kWh)", "(kWh)", "(kWh)", "(kWh)", "(kWh)", "at 4H (kWh)", "(kWh)", "(KW)", "(kWh)"]];
const pdfHeaders = ["Plant Name", "Import\n(kWh)", "Consumption\n(kWh)", "Discharge\n(kWh)", "Charge\n(kWh)", "Actual Gen\n(kWh)", "Generation\nat 4H (kWh)", "Efficiency\n(kWh)", "Installed Solar\n(kW)", "Export\n(kWh)"];
const iso = (date: Date) => date.toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

interface PvPlantRow {
  id: string;
  name: string;
  capacityKwp: string | null;
  importKwh: string | null;
  consumptionKwh: string | null;
  dischargeKwh: string | null;
  chargeKwh: string | null;
  actualGenKwh: string | null;
  exportKwh: string | null;
  efficiencyPct: string | null;
  generation4hKwh: string | null;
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
  const [visiblePlantIds, setVisiblePlantIds] = useState<Set<string>>(new Set());
  const pvChartRef = useRef<HTMLDivElement>(null);
  const plantLegendClickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pvChartInstance = useRef<echarts.ECharts | null>(null);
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
    return {
      ...row,
      installed: capacity > 0 ? Math.round(capacity) : null,
      import: Math.round(Number(row.importKwh) || 0),
      consumption: Math.round(Number(row.consumptionKwh) || 0),
      discharge: Math.round(Number(row.dischargeKwh) || 0),
      charge: Math.round(Number(row.chargeKwh) || 0),
      actualGen: Math.round(Number(row.actualGenKwh) || 0),
      efficiency: row.efficiencyPct == null ? null : Math.round(Number(row.efficiencyPct)),
      generation4h: row.generation4hKwh == null ? null : Math.round(Number(row.generation4hKwh)),
      export: Math.round(Number(row.exportKwh) || 0),
    };
  }) ?? [];

  useEffect(() => {
    setVisiblePlantIds(new Set(rows.map(row => row.id)));
  }, [rows.map(row => row.id).join("|")]);

  const selection = custom ? from + " to " + to : period === "Year" ? date.slice(0, 4)
    : period === "Month" ? date.slice(0, 7) : date;
  const reportFilename = "pv-report-" + selection.replaceAll(" ", "-");
  const exportDisabled = !rows.length || loading || !valid;
  const pdfDate = /^\d{4}-\d{2}-\d{2}$/.test(selection)
    ? new Intl.DateTimeFormat("en-GB", {day: "2-digit", month: "long", year: "numeric", timeZone: "UTC"}).format(new Date(`${selection}T00:00:00Z`))
    : selection;

  useEffect(() => {
    if (!pvChartRef.current || !rows.length) return;
    const chart = echarts.getInstanceByDom(pvChartRef.current) || echarts.init(pvChartRef.current);
    pvChartInstance.current = chart;
    const series = [
      ["Import", "import", "#60cfee"], ["Consumption", "consumption", "#60cfee"],
      ["Discharge", "discharge", "#32d995"], ["Charge", "charge", "#159b6b"],
      ["Actual Gen", "actualGen", "#facc15"], ["Generation at 4H", "generation4h", "#7546d5"],
      ["Efficiency", "efficiency", "#14b8a6"], ["Installed Solar", "installed", "#64748b"],
      ["Export", "export", "#1d78d4"],
    ] as const;
    const visibleRows = rows.filter(row => visiblePlantIds.has(row.id));
    chart.setOption({
      animation: false,
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(250, 204, 21, 0.06)" } },
        backgroundColor: "transparent",
        borderWidth: 0,
        padding: 0,
        formatter: (params: unknown) => {
          type TooltipEntry = { axisValue?: string; color?: string; seriesName?: string; value?: string | number };
          const entries = (Array.isArray(params) ? params : [params]) as TooltipEntry[];
          if (!entries.length) return "";
          const title = entries[0]?.axisValue ?? "";
          const body = entries.map((entry) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:24px;margin-top:9px;white-space:nowrap">
              <span style="display:flex;align-items:center;gap:8px;color:#475569"><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${entry.color}"></i>${entry.seriesName}</span>
              <strong style="color:#334155;font-weight:700">${entry.value ?? 0} kWh</strong>
            </div>`).join("");
          return `<div style="min-width:190px;padding:13px 15px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;box-shadow:0 10px 24px rgba(15,23,42,.16);font-family:system-ui,sans-serif">
            <div style="padding-bottom:9px;border-bottom:1px solid #e5e7eb;color:#475569;font-size:14px;font-weight:600">${title}</div>${body}</div>`;
        },
      },
      legend: { type: "scroll", top: 2, left: 8, right: 8, itemWidth: 10, itemHeight: 10, itemGap: 14, icon: "circle", selectMode: "multiple", textStyle: { color: "#475569", fontSize: 12 } },
      grid: { top: 46, right: 8, bottom: 42, left: 42, containLabel: true },
      dataZoom: [{ type: "inside", xAxisIndex: 0, zoomOnMouseWheel: true, moveOnMouseMove: true, moveOnMouseWheel: true }],
      xAxis: { type: "category", data: visibleRows.map(row => row.name), axisTick: { show: false }, axisLabel: { color: "#94a3b8", fontSize: 10, interval: 0, rotate: 32, margin: 22, hideOverlap: false } },
      yAxis: { type: "value", axisLabel: { color: "#94a3b8" }, splitLine: { lineStyle: { type: "dashed", color: "#e5e7eb" } } },
      series: series.map(([name, key, color]) => ({ name, type: "bar", data: visibleRows.map(row => Number((row as any)[key] ?? 0)), itemStyle: { color, borderRadius: [3, 3, 0, 0] }, emphasis: { itemStyle: { shadowBlur: 8, shadowColor: "rgba(15,23,42,.18)" } }, barMaxWidth: 11, barGap: "8%", barCategoryGap: "26%" })),
    }, true);
    const resize = () => chart.resize();
    window.addEventListener("resize", resize);
    return () => { window.removeEventListener("resize", resize); chart.dispose(); pvChartInstance.current = null; };
  }, [rows, visiblePlantIds]);

  const exportReport = () => {
    exportToExcel([
      {sheetName: "PV Report", data: rows.map(row => ({
        [labels[0]]: row.name,
        [labels[1]]: row.import,
        [labels[2]]: row.consumption,
        [labels[3]]: row.discharge,
        [labels[4]]: row.charge,
        [labels[5]]: row.actualGen,
        [labels[6]]: row.generation4h ?? "Unavailable",
        [labels[7]]: row.efficiency ?? "Unavailable",
        [labels[8]]: row.installed ?? "Unavailable",
        [labels[9]]: row.export,
      }))},
    ], reportFilename, {centered: true, headerRows: excelHeaderRows});
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    setPdfError(false);
    try {
      const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", format: "a4" });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      doc.setProperties({ title: reportTitle });

      // 1. Clean Header
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text(`P2G NOC - ${period === "Day" ? "Daily" : period} PV Plant Report`, 12, 12);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(`Report Period: ${pdfDate}  |  Plants: ${rows.length}`, 12, 18.5);
      doc.text(`Generated: ${new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} PKT`, pageW - 12, 18.5, { align: "right" });
      doc.setDrawColor(226, 232, 240);
      doc.line(12, 22, pageW - 12, 22);

      // 2. Fleet KPI Summary Strip
      const sum = (fn: (r: typeof rows[number]) => number) => rows.reduce((acc, r) => acc + fn(r), 0);
      const totalGen = Math.round(sum(r => r.actualGen));
      const totalCons = Math.round(sum(r => r.consumption));
      const totalImp = Math.round(sum(r => r.import));
      const totalExp = Math.round(sum(r => r.export));
      const totalCap = Math.round(sum(r => r.installed ?? 0) * 10) / 10;

      const kpis = [
        { label: "Total Actual Gen", value: `${totalGen.toLocaleString()} kWh`, accent: [234, 179, 8] as const },
        { label: "Total Consumption", value: `${totalCons.toLocaleString()} kWh`, accent: [14, 165, 233] as const },
        { label: "Grid Import / Export", value: `${totalImp.toLocaleString()} / ${totalExp.toLocaleString()} kWh`, accent: [29, 120, 212] as const },
        { label: "Installed Solar", value: `${totalCap.toLocaleString()} kW`, accent: [16, 185, 129] as const },
      ];
      const gap = 4;
      const cardW = (pageW - 24 - gap * (kpis.length - 1)) / kpis.length;
      kpis.forEach((k, i) => {
        const x = 12 + i * (cardW + gap);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(x, 27, cardW, 17, 2, 2, "FD");
        doc.setFillColor(k.accent[0], k.accent[1], k.accent[2]);
        doc.rect(x, 27, 2, 17, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(k.label, x + 5, 33);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(k.value, x + 5, 40.5);
      });

      // 3. Embedded PV Fleet Chart (Page 1)
      const chartImg = pvChartInstance.current && !pvChartInstance.current.isDisposed()
        ? pvChartInstance.current.getDataURL({ pixelRatio: 2, backgroundColor: "#ffffff" })
        : "";
      if (chartImg) {
        const chartH = pageH - 64;
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(12, 47, pageW - 24, chartH + 4, 2, 2, "S");
        doc.addImage(chartImg, "PNG", 14, 49, pageW - 28, chartH);
      }

      // 4. Compact Data Table + Fleet Totals (Page 2)
      doc.addPage();
      const tableStartY = 16;
      const totalRow = [
        "Fleet Total",
        totalImp.toLocaleString(),
        totalCons.toLocaleString(),
        Math.round(sum(r => r.discharge)).toLocaleString(),
        Math.round(sum(r => r.charge)).toLocaleString(),
        totalGen.toLocaleString(),
        Math.round(sum(r => r.generation4h ?? 0)).toLocaleString(),
        "—",
        totalCap.toLocaleString(),
        totalExp.toLocaleString(),
      ];

      autoTable(doc, {
        startY: tableStartY,
        margin: { left: 12, right: 12, bottom: 14 },
        head: [pdfHeaders],
        body: [
          ...rows.map(row => [
            row.name,
            row.import,
            row.consumption,
            row.discharge,
            row.charge,
            row.actualGen,
            row.generation4h ?? "—",
            row.efficiency ?? "—",
            row.installed ?? "—",
            row.export,
          ]),
          totalRow,
        ],
        styles: { halign: "center", textColor: "#1e293b", fontSize: 8, cellPadding: 2.2, lineColor: [226, 232, 240], lineWidth: 0.2 },
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold", halign: "center", fontSize: 7.5 },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: { 0: { halign: "left", cellWidth: 46, fontStyle: "bold" } },
        didParseCell: (data) => {
          if (data.section === "body" && data.row.index === rows.length) {
            data.cell.styles.fillColor = [236, 253, 245];
            data.cell.styles.textColor = [6, 95, 70];
            data.cell.styles.fontStyle = "bold";
          }
        },
        rowPageBreak: "avoid",
      });

      const pageCount = doc.getNumberOfPages();
      for (let p = 1; p <= pageCount; p++) {
        doc.setPage(p);
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text(`P2G Cloud • PV Plant Performance Report`, 12, pageH - 6);
        doc.text(`Page ${p} of ${pageCount}`, pageW - 12, pageH - 6, { align: "right" });
      }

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

      {rows.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm sm:p-2">
            <div className="mb-0 flex w-full flex-nowrap items-center gap-x-4 overflow-x-auto whitespace-nowrap pb-0 text-xs font-medium text-slate-600 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {rows.map(row => {
                const visible = visiblePlantIds.has(row.id);
                return <button key={row.id} type="button" aria-pressed={visible}
                  onClick={() => {
                    if (plantLegendClickTimer.current) clearTimeout(plantLegendClickTimer.current);
                    plantLegendClickTimer.current = setTimeout(() => setVisiblePlantIds(current => {
                      const next = new Set(current);
                      if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
                      return next;
                    }), 220);
                  }}
                  onDoubleClick={() => {
                    if (plantLegendClickTimer.current) clearTimeout(plantLegendClickTimer.current);
                    setVisiblePlantIds(new Set([row.id]));
                  }}
                  className={`inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 transition ${visible ? "text-slate-700" : "text-slate-400 line-through"}`}>
                  <span className={`size-2.5 shrink-0 rounded-md ${visible ? "bg-emerald-500" : "bg-slate-300"}`} />
                  <span className="max-w-[12rem] truncate">{row.name}</span>
                </button>;
              })}
            </div>
            <div ref={pvChartRef} className="h-[460px] w-full sm:h-[540px]" aria-label="PV energy breakdown chart" />
        </section>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm" aria-busy={loading}>
        {!valid || loading || settled?.failed || !rows.length ? (
          <p role={settled?.failed ? "alert" : "status"} className="p-6 text-center text-sm text-slate-600">
            {!valid ? "Choose a valid From and To date." : loading ? "Loading PV report…" : settled?.failed ? "Could not load the PV report. Select Refresh to try again." : "No PV yield readings for this period."}
          </p>
        ) : (
          <table className="w-full min-w-[1000px] table-fixed border-collapse text-center text-[11px] tabular-nums sm:table-auto sm:text-sm">
            <colgroup>
              <col className="w-[18%] sm:w-auto" />
              {labels.slice(1).map(label => <col key={label} className="w-[9%] sm:w-auto" />)}
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                {excelHeaderRows[0].map((label, index) => <th key={label} scope="col" className={`px-1 py-1 text-[10px] leading-tight sm:px-4 sm:py-2 sm:text-xs ${index === 0 ? "text-left" : "text-center"}`}><span className="block">{label}</span><span className="block font-normal">{excelHeaderRows[1][index]}</span></th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(row => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-1 py-2 text-left font-semibold text-slate-900 [overflow-wrap:anywhere] sm:px-4 sm:py-3">{row.name}</td>
                    {[row.import, row.consumption, row.discharge, row.charge, row.actualGen, row.generation4h, row.efficiency, row.installed, row.export].map((value, index) => <td key={labels[index + 1]} className="px-1 py-2 [overflow-wrap:anywhere] sm:px-4 sm:py-3">{value ?? "Unavailable"}</td>)}
                  </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
