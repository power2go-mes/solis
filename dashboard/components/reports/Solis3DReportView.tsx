"use client";

import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import "echarts-gl";

const MENU_KARACHI = "1298491919450797504";

export default function Solis3DReportView() {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartV2Ref = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);
  const chartV2Instance = useRef<echarts.ECharts | null>(null);
  const [points, setPoints] = useState<any[]>([]);
  const [days, setDays] = useState(30);
  const [autoRotate, setAutoRotate] = useState(false);
  const [visibleMetrics, setVisibleMetrics] = useState(new Set(["PV", "Import", "Export", "Charge", "Discharge", "Consumption"]));
  const [highlightMetric, setHighlightMetric] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [plants, setPlants] = useState<{ id: string; name: string }[]>([{ id: MENU_KARACHI, name: "Menu Karachi Office" }]);
  const [plantId, setPlantId] = useState(MENU_KARACHI);
  const [showAnomalies, setShowAnomalies] = useState(true);
  const numeric = (value: unknown) => {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  };

  useEffect(() => {
    fetch("/api/plants").then(response => response.json()).then(data => {
      const list = Array.isArray(data?.plants) ? data.plants : Array.isArray(data) ? data : [];
      const normalized = list.map((plant: { id?: string | number; stationId?: string | number; name?: string }) => ({ id: String(plant.id ?? plant.stationId ?? ""), name: plant.name || "Unnamed plant" })).filter((plant: { id: string }) => plant.id);
      if (normalized.length) {
        setPlants(normalized);
        const opl = normalized.find((plant: { id: string; name: string }) => /opl\s*residence/i.test(plant.name));
        if (opl) setPlantId(opl.id);
      }
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError(false);
    const end = new Date();
    const dates = Array.from({ length: days }, (_, index) => {
      const date = new Date(end);
      date.setDate(end.getDate() - (days - 1 - index));
      return date.toISOString().slice(0, 10);
    });
    Promise.all(dates.map(async date => {
      const response = await fetch(`/api/telemetry/curve?stationId=${encodeURIComponent(plantId)}&range=day&date=${date}&_=${Date.now()}`, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("Telemetry request failed");
      const data = await response.json();
      return (data?.chartData?.timeLabels || []).map((label: string, index: number) => {
        const gridValue = Number(data.chartData.gridData?.[index] ?? 0);
        const batteryValue = Number(data.chartData.batteryData?.[index] ?? 0);
        return {
          label, day: date,
          pv: numeric(data.chartData.pvData?.[index]),
          grid: gridValue,
          battery: batteryValue,
          load: numeric(data.chartData.loadData?.[index]),
          import: numeric(data.chartData.importData?.[index] ?? data.chartData.import?.[index] ?? Math.max(gridValue, 0)),
          export: (() => { const value = Number(data.chartData.exportData?.[index] ?? data.chartData.export?.[index] ?? -Math.max(-gridValue, 0)); return value > 0 ? -value : value; })(),
          charge: numeric(data.chartData.chargeData?.[index] ?? data.chartData.charge?.[index] ?? Math.max(batteryValue, 0)),
          discharge: (() => { const value = Number(data.chartData.dischargeData?.[index] ?? data.chartData.discharge?.[index] ?? -Math.max(-batteryValue, 0)); return value > 0 ? -value : value; })(),
          consumption: numeric(data.chartData.consumptionData?.[index] ?? data.chartData.consumption?.[index] ?? data.chartData.loadData?.[index]),
        };
      });
    })).then(results => { setPoints(results.flat()); setLoading(false); }).catch(error => { if (error.name !== "AbortError") { setPoints([]); setLoadError(true); setLoading(false); } });
    return () => controller.abort();
  }, [days, plantId]);

  useEffect(() => {
    if (!chartRef.current || !chartV2Ref.current || !points.length) return;
    const chart = echarts.init(chartRef.current);
    const chartV2 = echarts.init(chartV2Ref.current);
    chartInstance.current = chart;
    chartV2Instance.current = chartV2;
    const metrics = [["PV", "pv", "#facc15"], ["Import", "import", "#38bdf8"], ["Export", "export", "#2563eb"], ["Charge", "charge", "#10b981"], ["Discharge", "discharge", "#34d399"], ["Consumption", "consumption", "#8b5cf6"]] as const;
    const rawTimes = [...new Set(points.map(point => point.label))];
    const timeStep = Math.max(Math.ceil(rawTimes.length / 96), 1);
    const times = rawTimes.filter((_, index) => index % timeStep === 0 || index === rawTimes.length - 1);
    const renderedPoints = points.filter(point => times.includes(point.label));
    const daysAxis = [...new Set(points.map(point => point.day))];
    const formattedDays = daysAxis.map(day => day.split("-").slice(1).join("/"));
    const dateTickStep = Math.max(Math.ceil(formattedDays.length / 6), 1);
    const spacedDays = formattedDays.map((day, index) => index % dateTickStep === 0 || index === formattedDays.length - 1 ? day : "");
    const pointIndex = new Map(points.map(point => [`${point.day}|${point.label}`, point]));
    const gridValues = (day: string, key: string) => times.map(time => Number(pointIndex.get(`${day}|${time}`)?.[key] ?? 0));
    const baseOption = {
      animation: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      tooltip: { trigger: "item", formatter: (params: any) => `${params.seriesName}<br/>${params.value?.[2] ?? 0} kW` },
      legend: { show: false },
      xAxis3D: { type: "category", name: "Time", nameGap: 72, data: times, axisLabel: { margin: 18 } },
      yAxis3D: { type: "category", name: "Day", nameGap: 78, data: spacedDays, axisLabel: { margin: 18 } },
      zAxis3D: { type: "value", name: "kW", nameGap: 72, axisLabel: { margin: 18 } },
      grid3D: {
        top: 45, bottom: 20, left: 0, right: 0,
        boxWidth: 280, boxDepth: 150, boxHeight: 150,
        viewControl: { projection: "perspective", autoRotate: false, zoomSensitivity: 2.4, rotateSensitivity: 1.2, alpha: 22, beta: 35, distance: 300, minDistance: 90, maxDistance: 900 },
        light: { main: { intensity: 1.2, shadow: true }, ambient: { intensity: 0.45 } },
      },
      series: metrics.filter(metric => visibleMetrics.has(metric[0])).map((metric) => ({
        name: metric[0], type: "line3D", data: renderedPoints.map(point => [times.indexOf(point.label), daysAxis.indexOf(point.day), Number(point[metric[1]] ?? 0)]),
        lineStyle: { color: metric[2], width: 5 },
      })),
    };
    chart.setOption(baseOption);
    const selectedSeries = metrics.filter((metric) => visibleMetrics.has(metric[0])).map((metric) => ({
      name: metric[0],
      type: "surface",
      data: daysAxis.flatMap((day, dayIndex) => gridValues(day, metric[1]).map((value, timeIndex) => [timeIndex, dayIndex, value])),
      shading: "lambert",
      itemStyle: { color: metric[2], opacity: highlightMetric && highlightMetric !== metric[0] ? 0.16 : 0.78 },
      wireframe: { show: true, lineStyle: { color: "rgba(15,23,42,.28)", width: 1, opacity: 0.5 } },
    }));
    const selectedValues = points.flatMap(point => metrics.filter(metric => visibleMetrics.has(metric[0])).map(metric => Number(point[metric[1]] ?? 0)));
    const maxValue = Math.max(...selectedValues, 0);
    const maxAbsValue = Math.max(...selectedValues.map(value => Math.abs(value)), 1);
    const peakIndex = selectedValues.indexOf(maxValue);
    const peakPoint = points[peakIndex];
    const minValue = Math.min(...selectedValues, 0);
    const zeroPlane = { name: "Zero power", type: "surface", data: [[0, 0, 0], [Math.max(times.length - 1, 1), 0, 0], [0, Math.max(daysAxis.length - 1, 1), 0], [Math.max(times.length - 1, 1), Math.max(daysAxis.length - 1, 1), 0]], shading: "color", itemStyle: { color: "#94a3b8", opacity: 0.12 }, wireframe: { show: false } };
    const anomalyPoints = renderedPoints.filter(point => Number(point.pv ?? 0) < 5 && Number(point.load ?? 0) > 10).map(point => [times.indexOf(point.label), daysAxis.indexOf(point.day), Number(point.pv ?? 0)]);
    const pointTooltip = (params: any) => { const value = params?.value || []; const point = points.find(item => times[value[0]] === item.label && daysAxis[value[1]] === item.day); if (!point) return ""; return `<div style="padding:10px 12px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;color:#0f172a"><strong>${point.day} · ${point.label}</strong><br/>PV: ${point.pv ?? "—"} kW<br/>Import: ${point.import ?? "—"} kW<br/>Export: ${point.export ?? "—"} kW<br/>Charge: ${point.charge ?? "—"} kW<br/>Discharge: ${point.discharge ?? "—"} kW<br/>Consumption: ${point.consumption ?? "—"} kW</div>`; };
    chartV2.setOption({ ...baseOption, backgroundColor: "#ffffff", legend: { show: false }, tooltip: { trigger: "item", formatter: pointTooltip }, xAxis3D: { type: "value", name: "Time of Day", min: 0, max: Math.max(times.length - 1, 1), axisLine: { lineStyle: { color: "#94a3b8" } }, splitLine: { lineStyle: { color: "#e2e8f0" } }, axisLabel: { color: "#64748b", formatter: (value: number) => times[Math.round(value)] || "" } }, yAxis3D: { type: "category", name: "Date", data: daysAxis.map(day => day.replace(/^(\\d{4})-(\\d{2})-(\\d{2})$/, "$2/$3")), axisLine: { lineStyle: { color: "#94a3b8" } }, splitLine: { lineStyle: { color: "#e2e8f0" } }, axisLabel: { color: "#64748b" } }, zAxis3D: { ...baseOption.zAxis3D, name: "Power (kW)", min: Math.min(minValue, -maxAbsValue), max: Math.max(maxValue, maxAbsValue), axisLine: { lineStyle: { color: "#94a3b8" } }, axisLabel: { color: "#64748b" } }, grid3D: { ...baseOption.grid3D, boxWidth: 360, boxDepth: 190, boxHeight: 210, axisLine: { lineStyle: { color: "#94a3b8" } }, splitLine: { lineStyle: { color: "#e2e8f0" } }, viewControl: { ...baseOption.grid3D.viewControl, autoRotate, alpha: 24, beta: 35, distance: 300 }, light: { main: { intensity: 1.8, shadow: true }, ambient: { intensity: 0.65 } } }, series: [...selectedSeries, zeroPlane, ...(showAnomalies ? [{ name: "PV anomaly", type: "scatter3D", data: anomalyPoints, symbolSize: 5, itemStyle: { color: "#ef4444" } }] : [])] });
    chart.setOption({ xAxis3D: { nameGap: 72, axisLabel: { margin: 18 } }, yAxis3D: { type: "category", name: "Date", nameGap: 78, data: spacedDays, axisLabel: { margin: 18 } }, zAxis3D: { nameGap: 72, axisLabel: { margin: 18 } }, grid3D: { boxWidth: 300, boxDepth: 180, boxHeight: 170 } });
    chartV2.setOption({ xAxis3D: { nameGap: 72, axisLabel: { margin: 18 } }, yAxis3D: { type: "category", name: "Date", nameGap: 78, data: spacedDays, axisLabel: { margin: 18 } }, zAxis3D: { nameGap: 72, axisLabel: { margin: 18 } }, grid3D: { boxWidth: 420, boxDepth: 260, boxHeight: 260 } });
    const resize = () => chart.resize();
    window.addEventListener("resize", resize);
    return () => { window.removeEventListener("resize", resize); chart.dispose(); chartV2.dispose(); chartInstance.current = null; chartV2Instance.current = null; };
  }, [points, autoRotate, visibleMetrics, highlightMetric, showAnomalies]);

  const resetV2View = () => {
    const viewControl = { alpha: 22, beta: 35, distance: 300, autoRotate, minDistance: 90, maxDistance: 900, zoomSensitivity: 2.4 };
    chartInstance.current?.setOption({ grid3D: { viewControl } });
    chartV2Instance.current?.setOption({ grid3D: { viewControl } });
  };
  const exportV2 = () => {
    const chart = chartV2Instance.current;
    if (!chart) return;
    chart.resize();
    const renderedCanvas = chart.getRenderedCanvas({ pixelRatio: 2, backgroundColor: "#ffffff" });
    const url = renderedCanvas?.toDataURL("image/png") || chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff", excludeComponents: ["toolbox"] });
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = `p2g-3d-report-${days}-days.png`;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  const toggleFullScreen = () => setFullScreen(value => !value);

  const plantName = plants.find(plant => plant.id === plantId)?.name || "Selected plant";
  return <>
  <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-xs font-semibold text-slate-600">Plant
        <select value={plantId} onChange={event => setPlantId(event.target.value)} className="min-w-52 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">{plants.map(plant => <option key={plant.id} value={plant.id}>{plant.name}</option>)}</select>
      </label>
      <label className="grid gap-1 text-xs font-semibold text-slate-600">Days
        <select value={days} onChange={event => setDays(Number(event.target.value))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">{[1, 3, 7, 14, 30].map(value => <option key={value} value={value}>{value} day{value === 1 ? "" : "s"}</option>)}</select>
      </label>
      <div className="flex flex-wrap items-center gap-2 pb-0.5">{([['PV','#facc15'],['Import','#38bdf8'],['Export','#2563eb'],['Charge','#10b981'],['Discharge','#34d399'],['Consumption','#8b5cf6']] as const).map(([metric, color]) => <button key={metric} type="button" onMouseEnter={() => setHighlightMetric(metric)} onMouseLeave={() => setHighlightMetric(null)} onClick={() => setVisibleMetrics(current => { const next = new Set(current); next.has(metric) ? next.delete(metric) : next.add(metric); return next; })} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${visibleMetrics.has(metric) ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-400 line-through"}`}><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />{metric}</button>)}<button type="button" onClick={() => setShowAnomalies(value => !value)} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${showAnomalies ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 text-slate-500 line-through"}`}>Anomalies</button><button type="button" onClick={() => setAutoRotate(value => !value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">{autoRotate ? "Stop rotate" : "Auto rotate"}</button><button type="button" onClick={resetV2View} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">Reset view</button><button type="button" onClick={toggleFullScreen} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">{fullScreen ? "Exit full screen" : "Full screen"}</button><button type="button" onClick={exportV2} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">Export PNG</button></div>
      <span className="ml-auto pb-2 text-xs text-slate-500">{plantName} · {visibleMetrics.size} metrics visible</span>
    </div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="mb-1 text-xl font-bold text-slate-900">3D Graph · {plantName}</h1><p className="mb-4 text-sm text-slate-500">X: time · Y: days · Z: PV, Import, Export, Charge, Discharge, Consumption</p></div>
      <span className="text-xs font-medium text-slate-500">Shared controls above</span>
    </div>
    {loading ? <div className="flex h-[620px] items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">Loading telemetry surface…</div> : loadError ? <div className="flex h-[620px] items-center justify-center rounded-xl bg-rose-50 text-sm text-rose-700">Could not load telemetry. Change the range or refresh the page.</div> : <div ref={chartRef} className="h-[620px] w-full" aria-label="Menu Karachi Office energy graph" />}
  </section>
  <section className={`${fullScreen ? "fixed inset-3 z-50 overflow-auto" : ""} rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6`}>
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-bold text-slate-900">3D Graph · Version 2</h2><p className="text-xs text-slate-500">Interactive view · {plants.find(plant => plant.id === plantId)?.name || "Selected plant"}</p></div>
        <div className="flex flex-wrap items-center gap-2">
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 text-xs text-slate-500">
        <span className="rounded-lg bg-slate-50 px-2.5 py-1.5">{days} day{days === 1 ? "" : "s"} of data</span>
        <span className="rounded-lg bg-slate-50 px-2.5 py-1.5">{points.length.toLocaleString()} readings</span>
        <span className="rounded-lg bg-slate-50 px-2.5 py-1.5">{visibleMetrics.size} metrics visible</span>
      </div>
      {loading ? <div className="flex h-[620px] items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">Preparing visualization…</div> : !points.length ? <div className="flex h-[620px] items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">No telemetry available for this range.</div> : <div ref={chartV2Ref} className="h-[620px] w-full" aria-label="Interactive Menu Karachi Office 3D energy graph" />}
    </div>
  </section>
  </>;
}
