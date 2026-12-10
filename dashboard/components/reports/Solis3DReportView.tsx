"use client";

import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import "echarts-gl";

const MENU_KARACHI = "1298491919450797504";

export default function Solis3DReportView() {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);
  const [points, setPoints] = useState<any[]>([]);
  const [days, setDays] = useState(3);

  useEffect(() => {
    const end = new Date();
    const dates = Array.from({ length: days }, (_, index) => {
      const date = new Date(end);
      date.setDate(end.getDate() - (days - 1 - index));
      return date.toISOString().slice(0, 10);
    });
    Promise.all(dates.map(async date => {
      const response = await fetch(`/api/telemetry/curve?stationId=${MENU_KARACHI}&range=day&date=${date}`);
      const data = await response.json();
      return (data?.chartData?.timeLabels || []).map((label: string, index: number) => ({
        label, day: date,
        pv: data.chartData.pvData?.[index] ?? 0,
        grid: data.chartData.gridData?.[index] ?? 0,
        battery: data.chartData.batteryData?.[index] ?? 0,
        load: data.chartData.loadData?.[index] ?? 0,
      }));
    })).then(results => setPoints(results.flat())).catch(() => setPoints([]));
  }, [days]);

  useEffect(() => {
    if (!chartRef.current || !points.length) return;
    const chart = echarts.init(chartRef.current);
    chartInstance.current = chart;
    const metrics = [["PV", "pv", "#facc15"], ["Grid", "grid", "#38bdf8"], ["Battery", "battery", "#16a34a"], ["Total Load", "load", "#a855f7"]] as const;
    const times = [...new Set(points.map(point => point.label))];
    const daysAxis = [...new Set(points.map(point => point.day))];
    chart.setOption({
      animation: true,
      tooltip: { trigger: "axis" },
      legend: { top: 0, left: 0, data: metrics.map(metric => metric[0]) },
      xAxis3D: { type: "category", name: "Time", data: times },
      yAxis3D: { type: "category", name: "Day", data: daysAxis },
      zAxis3D: { type: "value", name: "kW" },
      grid3D: {
        top: 45, bottom: 20, left: 0, right: 0,
        boxWidth: 240, boxDepth: 100, boxHeight: 130,
        viewControl: { projection: "perspective", autoRotate: false, zoomSensitivity: 1.2, rotateSensitivity: 1.2 },
        light: { main: { intensity: 1.2, shadow: true }, ambient: { intensity: 0.45 } },
      },
      series: metrics.map((metric) => ({
        name: metric[0], type: "line3D", data: points.map(point => [times.indexOf(point.label), daysAxis.indexOf(point.day), Number(point[metric[1]] ?? 0)]),
        lineStyle: { color: metric[2], width: 5 },
      })),
    });
    const resize = () => chart.resize();
    window.addEventListener("resize", resize);
    return () => { window.removeEventListener("resize", resize); chart.dispose(); };
  }, [points]);

  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="mb-1 text-xl font-bold text-slate-900">3D Graph · Menu Karachi Office</h1><p className="mb-4 text-sm text-slate-500">X: time · Y: days · Z: PV, Grid, Battery, Total Load</p></div>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">Days
        <select value={days} onChange={event => setDays(Number(event.target.value))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          {[1, 3, 7, 14, 30].map(value => <option key={value} value={value}>{value} day{value === 1 ? "" : "s"}</option>)}
        </select>
      </label>
    </div>
    <div ref={chartRef} className="h-[620px] w-full" aria-label="Menu Karachi Office energy graph" />
  </section>;
}
