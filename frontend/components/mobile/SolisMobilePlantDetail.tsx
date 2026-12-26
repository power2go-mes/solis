"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import * as echarts from "echarts";
import { fetchDashboardData } from "@/lib/fetchDashboardData";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import { useLivePlantCurve } from "@/lib/useLivePlantCurve";
import {
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Clock,
  Box,


  Sun,
  Home,
  BatteryCharging,
  Zap,
  ArrowDownLeft,
  ArrowUpRight,
  SlidersHorizontal,
  MoreHorizontal,
} from "lucide-react";

import SolisMobileCommercialPowerFlow from "./SolisMobileCommercialPowerFlow";
import SolisMobileEnergyBreakdown from "./SolisMobileEnergyBreakdown";
import SolisMobileDevicesView from "./SolisMobileDevicesView";
import SolisMobileAlarmsView from "./SolisMobileAlarmsView";
import SolisPlantInfoTab from "../SolisPlantInfoTab";
import SolisDevicesTab from "../SolisDevicesTab";
import SolisAlarmsTab from "../SolisAlarmsTab";
import { PlantInfo, TelemetryLatest, EnergyBreakdownResult, DailyEnergyRecord } from "@backend/contracts/types";
import type { ChartSeriesData } from "@backend/lib/db";

interface SolisMobilePlantDetailProps {
  selectedPlantId: string;
  plantsList: PlantInfo[];
  initialTab?: string;
  onSelectPlant: (plantId: string) => void;
  onBack: () => void;
  onOpenDevice?: React.ComponentProps<typeof SolisMobileDevicesView>["onOpenDevice"];
}

// Plant metadata mapping matching exact mobile screenshots
interface MobilePlantMeta {
  displayId: string;
  name: string;
  address: string;
  capacityKwp: number;
  temp: string;
  defaultYieldKwh: number;
  defaultConsumptionKwh: number;
  defaultDischargeKwh: number;
  defaultChargeKwh: number;
  defaultImportKwh: number;
  defaultExportKwh: number;
  toConsumptionKwh: number;
  toConsumptionPercent: number;
  toGridKwh: number;
  toGridPercent: number;
}

const MOBILE_METAS: Record<string, MobilePlantMeta> = {
  "1298491919450021639": {
    displayId: "1298491919450021639", name: "Adnan home", address: "Pakistan",
    capacityKwp: 46.2, temp: "—", defaultYieldKwh: 0, defaultConsumptionKwh: 0,
    defaultDischargeKwh: 0, defaultChargeKwh: 0, defaultImportKwh: 0, defaultExportKwh: 0,
    toConsumptionKwh: 0, toConsumptionPercent: 0, toGridKwh: 0, toGridPercent: 0,
  },
  // P2G 50KW (Exact mobile reference plant from screenshots!)
  "1298491919450740581": {
    displayId: "3212F1",
    name: "P2G 50KW",
    address: "Ahbab Street, Korangi Industrial Area, Karachi",
    capacityKwp: 32.0,
    temp: "21/29℃",
    defaultYieldKwh: 105.0,
    defaultConsumptionKwh: 77.5,
    defaultDischargeKwh: 14.6,
    defaultChargeKwh: 36.2,
    defaultImportKwh: 17.5,
    defaultExportKwh: 17.1,
    toConsumptionKwh: 87.9,
    toConsumptionPercent: 84,
    toGridKwh: 17.1,
    toGridPercent: 16,
  },
  // 36 Chenab
  "1298491919450873747": {
    displayId: "34200F",
    name: "36 Chenab",
    address: "Plot 36, Green Forts 2, Lahore",
    capacityKwp: 25.155,
    temp: "14/26℃",
    defaultYieldKwh: 89.7,
    defaultConsumptionKwh: 27.3,
    defaultDischargeKwh: 2.4,
    defaultChargeKwh: 17.8,
    defaultImportKwh: 6.7,
    defaultExportKwh: 58.2,
    toConsumptionKwh: 27.3,
    toConsumptionPercent: 32,
    toGridKwh: 58.2,
    toGridPercent: 68,
  },
  // OPL Residence
  "1298491919450958553": {
    displayId: "34202A",
    name: "OPL Residence",
    address: "5.6 KM, Sindh Coastal Highway, Gharo",
    capacityKwp: 55.5,
    temp: "20/31℃",
    defaultYieldKwh: 201.4,
    defaultConsumptionKwh: 64.2,
    defaultDischargeKwh: 12.0,
    defaultChargeKwh: 45.0,
    defaultImportKwh: 8.5,
    defaultExportKwh: 142.0,
    toConsumptionKwh: 59.4,
    toConsumptionPercent: 30,
    toGridKwh: 142.0,
    toGridPercent: 70,
  },
  // Menu Karachi Office
  "1298491919450797504": {
    displayId: "341FFB",
    name: "Menu Karachi Office",
    address: "Menu karachi DC office, Karachi",
    capacityKwp: 80.0,
    temp: "21/32℃",
    defaultYieldKwh: 169.8,
    defaultConsumptionKwh: 153.4,
    defaultDischargeKwh: 27.8,
    defaultChargeKwh: 109.0,
    defaultImportKwh: 68.4,
    defaultExportKwh: 0.1,
    toConsumptionKwh: 169.7,
    toConsumptionPercent: 99,
    toGridKwh: 0.1,
    toGridPercent: 1,
  },
  // Towfiq chinoy
  "1298491919451014032": {
    displayId: "3649E0",
    name: "Towfiq chinoy",
    address: "Karachi, Sindh, Pakistan",
    capacityKwp: 29.67,
    temp: "21/32℃",
    defaultYieldKwh: 45.2,
    defaultConsumptionKwh: 18.4,
    defaultDischargeKwh: 6.2,
    defaultChargeKwh: 14.5,
    defaultImportKwh: 5.2,
    defaultExportKwh: 12.0,
    toConsumptionKwh: 33.2,
    toConsumptionPercent: 73,
    toGridKwh: 12.0,
    toGridPercent: 27,
  },
  // P2G 20kw
  "1298491919450851319": {
    displayId: "3212E5",
    name: "P2G 20kw",
    address: "Ahbab Street, Korangi Industrial Area, Karachi",
    capacityKwp: 18.0,
    temp: "21/29℃",
    defaultYieldKwh: 0.0,
    defaultConsumptionKwh: 0.0,
    defaultDischargeKwh: 0.0,
    defaultChargeKwh: 0.0,
    defaultImportKwh: 0.0,
    defaultExportKwh: 0.0,
    toConsumptionKwh: 0.0,
    toConsumptionPercent: 0,
    toGridKwh: 0.0,
    toGridPercent: 0,
  },
  // P2G 15KW
  "1298491919450734544": {
    displayId: "3212D8",
    name: "P2G 15KW",
    address: "1D-203, Ahbab Street, Korangi, Karachi",
    capacityKwp: 20.0,
    temp: "21/29℃",
    defaultYieldKwh: 0.0,
    defaultConsumptionKwh: 0.0,
    defaultDischargeKwh: 0.0,
    defaultChargeKwh: 0.0,
    defaultImportKwh: 0.0,
    defaultExportKwh: 0.0,
    toConsumptionKwh: 0.0,
    toConsumptionPercent: 0,
    toGridKwh: 0.0,
    toGridPercent: 0,
  },
};

function getPktDateStr(): string {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export default function SolisMobilePlantDetail({
  selectedPlantId,
  plantsList,
  initialTab = "Overview",
  onSelectPlant,
  onBack,
  onOpenDevice,
}: SolisMobilePlantDetailProps) {
  // Navigation tabs at bottom
  const [activeBottomNav, setActiveBottomNav] = useState<string>(initialTab);

  // Granularity selector: Day | Month | Year | Lifetime
  const [granularity, setGranularity] = useState<"Day" | "Month" | "Year">("Day");
  const [currentDate, setCurrentDate] = useState<string>(getPktDateStr);

  // Series visibility toggles for Chart Analysis
  const [visibleSeries, setVisibleSeries] = useState({
    pv: true,
    grid: true,
    battery: true,
    soc: true,
    load: true,


  });

  // Data states
  const [telemetry, setTelemetry] = useState<TelemetryLatest | null>(null);
  const [dayCurveData, setDayCurveData] = useState<ChartSeriesData | null>(null);
  const energyScope = JSON.stringify([selectedPlantId, currentDate]);
  const [dailyEnergy, setDailyEnergy] = useState<{scope: string; record: DailyEnergyRecord | null; failed: boolean} | null>(null);
  const energyRequest = useRef(0);
  const currentEnergy = dailyEnergy?.scope === energyScope ? dailyEnergy : null;
  const dayDailyEnergy = currentEnergy?.record ?? null;
  const pvKwh = Number(dayDailyEnergy?.solar_pv_kwh ?? 0);
  const exportedKwh = Math.max(0, Number(dayDailyEnergy?.grid_sold_kwh ?? 0));
  const reportedOnSite = Number(dayDailyEnergy?.self_consumption_kwh ?? 0);
  const remainingPvKwh = Math.max(0, pvKwh - exportedKwh);
  const canShowPvSplit = pvKwh > 0 && exportedKwh <= pvKwh && reportedOnSite <= remainingPvKwh + 0.000001;
  const estimatedOnSite = reportedOnSite === 0 && canShowPvSplit && pvKwh > exportedKwh;
  const onSiteKwh = estimatedOnSite ? remainingPvKwh : Math.min(remainingPvKwh, Math.max(0, reportedOnSite));
  const onSiteShare = canShowPvSplit ? 100 * onSiteKwh / pvKwh : 0;
  const exportShare = canShowPvSplit ? 100 * exportedKwh / pvKwh : 0;
  const [details, setDetails] = useState<{ stationId: string; data?: any; failed?: boolean } | null>(null);
  const detailsRequest = useRef(0);
  const scopedDetails = details?.stationId === selectedPlantId ? details : null;
  const plantDetailsData = scopedDetails?.data;

  // Chart ref
  const chartRef = useRef<HTMLDivElement>(null);

  const chartInstance = useRef<echarts.ECharts | null>(null);


  const meta =
    MOBILE_METAS[selectedPlantId] ||
    ({
      displayId: "3212F1",
      name: plantsList.find((p) => p.id === selectedPlantId)?.name || "P2G 50KW",
      address: "Karachi, Pakistan",
      capacityKwp: plantsList.find((p) => p.id === selectedPlantId)?.capacityKwp || 32.0,
      temp: "21/29℃",
      defaultYieldKwh: 105.0,
      defaultConsumptionKwh: 77.5,
      defaultDischargeKwh: 14.6,
      defaultChargeKwh: 36.2,
      defaultImportKwh: 17.5,
      defaultExportKwh: 17.1,
      toConsumptionKwh: 87.9,
      toConsumptionPercent: 84,
      toGridKwh: 17.1,
      toGridPercent: 16,
    } as MobilePlantMeta);

  // Fetch telemetry
  const loadTelemetry = useCallback(async () => {
    try {
      const res = await fetchDashboardData(`/api/telemetry/latest?stationId=${selectedPlantId}&fields=dashboard`, 10_000);
      const data = await res.json();
      if (data.success && data.telemetry) {
        setTelemetry(data.telemetry);
      }
    } catch (err) {
      console.error("Error loading mobile telemetry:", err);
    }
  }, [selectedPlantId]);

  // Fetch the selected chart range and daily energy totals for the KPI cards.
  const {remember: rememberDayCurve, refresh: refreshLiveDayCurve} = useLivePlantCurve(selectedPlantId, currentDate, setDayCurveData);
  const loadCurve = useCallback(async (force = false) => {
    const request = ++energyRequest.current;
    try {
      const ttl = force ? 0 : currentDate === getPktDateStr() ? 45_000 : 600_000;
      const [curveRes, dailyRes] = await Promise.all([
        granularity === "Day"
          ? fetchDashboardData(
              `/api/telemetry/curve?stationId=${selectedPlantId}&range=day&date=${currentDate}`,
              ttl
            )
          : Promise.resolve(null),
        fetchDashboardData(
          `/api/energy/daily?stationId=${selectedPlantId}&startDate=${currentDate}&endDate=${currentDate}`,
          ttl
        ),
      ]);

      const dailyData = dailyRes.ok ? await dailyRes.json() : null;
      if (request !== energyRequest.current) return;
      setDailyEnergy({scope: energyScope, record: dailyData?.records?.[0] ?? null, failed: !dailyData?.success});

      if (curveRes?.ok) {
        const data = await curveRes.json();
        if (data.success && data.chartData) {
          rememberDayCurve(data.chartData);
        }
      } else if (granularity !== "Day") {
        setDayCurveData(null);
      }
    } catch (err) {
      if (request === energyRequest.current) {
        setDailyEnergy(previous => previous?.scope === energyScope && previous.record ? previous : {scope: energyScope, record: null, failed: true});
      }
      console.error("Error loading mobile curves:", err);
    }
  }, [selectedPlantId, currentDate, energyScope, granularity, rememberDayCurve]);

  // Fetch plant details (inverters, batteries, alarms, plant info)
  const loadPlantDetails = useCallback(async (background = false) => {
    const requestId = ++detailsRequest.current;
    if (!background) setDetails(previous => previous?.stationId === selectedPlantId && previous.data ? previous : null);
    try {
      const res = await fetchDashboardData(`/api/plant/details?view=mobile&stationId=${encodeURIComponent(selectedPlantId)}`, 120_000);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error("Plant details unavailable");
      if (requestId === detailsRequest.current) setDetails({ stationId: selectedPlantId, data });
    } catch (err) {
      if (requestId === detailsRequest.current) {
        setDetails(previous => previous?.stationId === selectedPlantId && previous.data ? previous : { stationId: selectedPlantId, failed: true });
      }
      console.error("Error loading mobile plant details:", err);
    }
  }, [selectedPlantId]);

  const viewingOverview = activeBottomNav === "Overview";
  const needsPlantDetails = ["Device", "Alarm", "Info", "Settings"].includes(activeBottomNav);
  useEffect(() => {
    if (viewingOverview) loadTelemetry();
  }, [viewingOverview, loadTelemetry]);
  useEffect(() => {
    if (viewingOverview) loadCurve();
  }, [viewingOverview, loadCurve]);
  useEffect(() => {
    if (needsPlantDetails) loadPlantDetails();
  }, [needsPlantDetails, loadPlantDetails]);
  const refreshTelemetry = useCallback(async () => {
    if (viewingOverview) await loadTelemetry();
  }, [viewingOverview, loadTelemetry]);
  const refreshCurve = useCallback(async () => {
    if (viewingOverview && granularity === "Day" && currentDate === getPktDateStr()) await refreshLiveDayCurve(loadCurve);
  }, [viewingOverview, granularity, currentDate, loadCurve, refreshLiveDayCurve]);
  useBackgroundRefresh(refreshTelemetry, 15_000);
  useBackgroundRefresh(refreshCurve, 60_000);
  const refreshPlantDetails = useCallback(async () => {
    if (needsPlantDetails) await loadPlantDetails(true);
  }, [needsPlantDetails, loadPlantDetails]);
  useBackgroundRefresh(refreshPlantDetails, 180_000);

  // Date formatted for display: "19/11/2026"
  const [y, m, d] = currentDate.split("-");
  const displayDate = `${d}/${m}/${y}`;

  const handlePrevDate = () => {
    const [year, month, day] = currentDate.split("-").map(Number);
    const dateObj = new Date(Date.UTC(year, month - 1, day));
    dateObj.setUTCDate(dateObj.getUTCDate() - 1);
    setCurrentDate(dateObj.toISOString().slice(0, 10));
  };

  const handleNextDate = () => {
    const [year, month, day] = currentDate.split("-").map(Number);
    const dateObj = new Date(Date.UTC(year, month - 1, day));
    dateObj.setUTCDate(dateObj.getUTCDate() + 1);
    setCurrentDate(dateObj.toISOString().slice(0, 10));
  };

  // Live telemetry metrics
  const liveSolar = Number(telemetry?.solar_power_kw ?? 0);
  const weatherRaw = telemetry?.station_id === selectedPlantId ? telemetry.raw_data : undefined;
  const weatherCondition = typeof weatherRaw?.condTxtD === "string" && weatherRaw.condTxtD !== "—"
    ? weatherRaw.condTxtD.trim() : "";
  const weatherRange = typeof weatherRaw?.weather === "string"
    ? weatherRaw.weather.match(/(?:^|\s)(-?\d{1,2})\s+-\s+(-?\d{1,2})(?=\s|$)/) : null;
  const weatherText = [weatherRange ? `${weatherRange[1]}/${weatherRange[2]}°C` : "", weatherCondition]
    .filter(Boolean).join(" · ");
  const liveLoad = Number(telemetry?.load_power_kw ?? 0);
  const liveBatterySoc = Number(telemetry?.battery_soc && Number(telemetry.battery_soc) > 0 ? telemetry.battery_soc : ((telemetry as any)?.raw_data?.batteryPercent || 0));
  const liveBatteryKw = Number(telemetry?.battery_power_kw ?? 0);
  const liveBatteryState = telemetry?.battery_direction ?? "—";
  const rawPsum = (telemetry as any)?.raw_data?.psum !== undefined ? Number((telemetry as any).raw_data.psum) : 0;
  const liveGridKw = Number(telemetry?.grid_power_kw && Number(telemetry.grid_power_kw) !== 0 ? telemetry.grid_power_kw : rawPsum);
  const powerSeriesControls = [
    { key: "pv", label: "PV", color: "#eab308" },
    { key: "grid", label: "Grid", color: "#3b82f6" },
    { key: "battery", label: "Battery", color: "#22c55e" },
    { key: "load", label: "Total Load", color: "#8b5cf6" },

    { key: "soc", label: "SOC", color: "#10b981" },
  ] as const;

  // ECharts: Multi-series Chart Analysis
  useEffect(() => {
    if (!chartRef.current) return;

    let chart = echarts.getInstanceByDom(chartRef.current);
    if (!chart || chart.isDisposed()) {
      chart = echarts.init(chartRef.current);
    }
    chartInstance.current = chart;

    if (!dayCurveData) {
      chart.clear();
      return;
    }

    const timestamps = dayCurveData.timeLabels || (dayCurveData as any).timestamps || [];
    const clockLabels = timestamps.length > 0 && timestamps.every((label: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(label));
    const step = (dayCurveData.resolutionMinutes ?? 5) >= 60 ? 60 : 5;
    const slots = Array.from({ length: 1440 / step }, (_, index) => {
      const minute = index * step;
      return String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
    });
    const axis = clockLabels ? [...new Set<string>([...slots, ...timestamps])].sort() : timestamps;
    const readingIndex = new Map<string, number>(timestamps.map((label: string, index: number) => [label, index]));
    const align = (values: (number | null)[]) =>
      axis.map((label: string) => values[readingIndex.get(label) ?? -1] ?? null);
    const pvData = dayCurveData.pvData || (dayCurveData as any).solarKw || [];
    const gridData = dayCurveData.gridData || (dayCurveData as any).gridKw || [];
    const batData = dayCurveData.batteryData || (dayCurveData as any).batteryKw || [];
    const loadData = dayCurveData.loadData || (dayCurveData as any).loadKw || [];
    const socData = dayCurveData.socData || (dayCurveData as any).batterySoc || [];

    const isViewingToday = currentDate === getPktDateStr();
    const nowIndex = isViewingToday && dayCurveData.currentNowIndex !== undefined ? dayCurveData.currentNowIndex : -1;
    const nowTimeStr = nowIndex >= 0 ? timestamps[nowIndex] : "";

    const seriesList: any[] = [];

    if (visibleSeries.pv) {
      seriesList.push({
        name: "PV",
        type: "line",
        smooth: true,
        showSymbol: dayCurveData?.resolutionMinutes === 1440,
        data: align(pvData),
        lineStyle: { color: "#eab308", width: 2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: "rgba(234, 179, 8, 0.35)" },
            { offset: 1, color: "rgba(234, 179, 8, 0.02)" },
          ]),
        },
        markLine:
          nowIndex >= 0
            ? {
                symbol: "none",
                silent: true,
                lineStyle: { type: "dashed", color: "#f97316", width: 1.2 },
                label: { show: false },
                data: [{ xAxis: nowTimeStr }],
              }
            : undefined,
      });
    }

    if (visibleSeries.grid) {
      seriesList.push({
        name: "Grid",
        type: "line",
        smooth: true,
        showSymbol: dayCurveData?.resolutionMinutes === 1440,
        data: align(gridData),
        lineStyle: { color: "#3b82f6", width: 1.5 },
      });
    }

    if (visibleSeries.battery) {
      seriesList.push({
        name: "Battery",
        type: "line",
        smooth: true,
        showSymbol: dayCurveData?.resolutionMinutes === 1440,
        data: align(batData),
        lineStyle: { color: "#22c55e", width: 1.5 },
      });
    }

    if (visibleSeries.load) {
      seriesList.push({
        name: "Total Load",
        type: "line",
        smooth: true,
        showSymbol: dayCurveData?.resolutionMinutes === 1440,
        data: align(loadData),
        lineStyle: { color: "#8b5cf6", width: 1.8 },
      });
    }

    if (visibleSeries.soc) {
      seriesList.push({ name: "SOC", type: "line", yAxisIndex: 1, data: align(socData), showSymbol: dayCurveData.resolutionMinutes === 1440, lineStyle: { color: "#10b981", width: 2 } });
    }

    const option: echarts.EChartsOption = {
      animation: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      animationDuration: 400,
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "#e2e8f0",
        borderWidth: 1,
        textStyle: { color: "#1e293b", fontSize: 11 },
        position: function (point, params, dom, rect, size) {
          // Keep tooltip neatly in top area to prevent covering curve or overlapping bottom chart
          return [point[0] < size.viewSize[0] / 2 ? point[0] + 15 : point[0] - size.contentSize[0] - 15, 10];
        },
      },
      grid: {
        top: 26,
        right: 38,
        bottom: 30,
        left: 38,
        containLabel: true,
      },
      xAxis: {
        type: "category",
        data: axis,
        axisLine: { lineStyle: { color: "#e2e8f0" } },
        axisTick: { show: false },
        axisLabel: {
          color: "#94a3b8",
          fontSize: 9,
          interval: (_index: number, label: string) => !clockLabels || /^(00|03|06|09|12|15|18|21):00$/.test(label),
          formatter: (value: string) => {
            const [h] = value.split(":");
            const hour = parseInt(h, 10);
            return `${hour}:00`;
          },
        },
      },
      yAxis: [{
        type: "value",
        name: "kW",
        nameLocation: "end",
        nameTextStyle: { color: "#64748b", fontSize: 10, padding: [0, 6, 2, 0] },
        splitLine: { lineStyle: { type: "dashed", color: "#f1f5f9" } },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#94a3b8", fontSize: 9 },
      }, { type: "value", name: "%", min: 0, max: 100, splitLine: { show: false } }],
      series: seriesList,
    };

    chart.setOption(option, true);
    chart.resize();
  }, [dayCurveData, visibleSeries, granularity, currentDate]);

  // Resize handler
  useEffect(() => {
    const handleResize = () => {
      chartInstance.current?.resize();

    };
    window.addEventListener("resize", handleResize);
    const observer = new ResizeObserver(handleResize);
    if (chartRef.current) observer.observe(chartRef.current);

    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="noc-screen min-h-screen bg-[#f7f9fa] pb-32 text-slate-800 flex flex-col antialiased relative">
      {/* ======================================================== */}
      {/* 1. TOP MOBILE HEADER: < Back, Title, ID, More Menu        */}
      {/* ======================================================== */}
      <div className="sticky top-0 z-40 bg-[#f7f8fa]/95 backdrop-blur-md">
        <div className="flex justify-center bg-gradient-to-b from-[#e4e6e7] via-[#f7f8f9] to-[#f7f8f9] py-2"><Image src="/logo.png" alt="Power2Go" width={150} height={40} className="h-9 w-auto object-contain" /></div>
        <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-4 py-3">
        {/* Circle Back Button */}
        <button
          onClick={onBack}
          className="size-11 rounded-full border border-white bg-white/80 flex items-center justify-center text-slate-700 hover:bg-gray-50 active:scale-95 transition-all shadow-2xs"
          title="Back to Plant List"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {/* Center Title & ID */}
        <div className="flex flex-col items-center">
          <span className="text-base font-semibold text-slate-900 leading-tight text-center">{meta.name}</span>
          <span className="text-[10px] text-slate-400 font-mono mt-0.5">ID:{meta.displayId}</span>
        </div>

        <div className="flex justify-end">
          <button type="button" onClick={() => setActiveBottomNav("Settings")} aria-label="Open plant settings"
            className="flex size-11 items-center justify-center rounded-full border border-white bg-white/80 text-slate-700 shadow-sm">
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. SUB-HEADER: Weather & Top Quick Icons (Overview only) */}
      {/* ======================================================== */}
      {activeBottomNav === "Overview" && (
        <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between text-xs">
          {/* Weather & Online Pill */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 font-semibold text-slate-700">
              <Sun className="h-3.5 w-3.5 text-amber-400 fill-amber-300" />
              <span className="text-[11px] font-semibold text-slate-700" title={weatherRaw?.weatherUpdateDateStr}>{weatherText || "—"}</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-[10px] font-semibold text-emerald-600">
              Online
            </span>
          </div>
        </div>
      )}



      {activeBottomNav === "Overview" && (
        <div className="noc-panel-enter px-3 space-y-3.5 mt-1">
        {/* ======================================================== */}
        {/* 3. 3D VILLA HOUSE ISOMETRIC POWER FLOW & ANIMATIONS       */}
        {/* ======================================================== */}
        {(() => {
          const pvPoints = dayCurveData?.pvData || [];
          const yieldVal = dayDailyEnergy
            ? Number(dayDailyEnergy.solar_pv_kwh || 0)
            : pvPoints.length > 0
            ? Number(pvPoints.reduce((acc: number, v: number | null, idx: number) => acc + (Number(v) || 0) * ((dayCurveData?.sampleCounts?.[idx] ?? 1) / 12), 0).toFixed(2))
            : 0;
          const chargeVal = dayDailyEnergy
            ? Number(dayDailyEnergy.battery_charge_kwh || 0)
            : 0;
          const dischargeVal = dayDailyEnergy
            ? Number(dayDailyEnergy.battery_discharge_kwh || 0)
            : 0;

          return (
            <SolisMobileCommercialPowerFlow
              solarKw={liveSolar}
              loadKw={liveLoad}
              batterySoc={liveBatterySoc}
              batteryKw={liveBatteryKw}
              batteryState={liveBatteryState}
              gridKw={liveGridKw}
              dailyYieldKwh={yieldVal}
              dailyChargeKwh={chargeVal}
              dailyDischargeKwh={dischargeVal}
            />
          );
        })()}

        {/* ======================================================== */}
        {/* 4. BATTERY CARD WITH 10 SEGMENTS                         */}
        {/* ======================================================== */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <button type="button" onClick={() => setActiveBottomNav("Device")}
              className="flex min-h-10 w-full items-center justify-between text-base font-semibold text-slate-900">
              <span>Battery</span>
              <ChevronRight className="size-5 text-slate-500" />
            </button>
          </div>

          {/* 10 Glowing Rounded Green Segments */}
          <div className="flex items-center gap-1.5">
            {Array.from({ length: 10 }).map((_, idx) => {
              const filled = (idx + 1) * 10 <= liveBatterySoc;
              return (
                <div
                  key={idx}
                  className={`h-4 w-2 rounded-full transition-all ${
                    filled
                      ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                      : "bg-gray-100"
                  }`}
                />
              );
            })}
            <span className="ml-auto text-sm font-medium tabular-nums text-slate-800">{liveBatterySoc}%</span>
          </div>
        </div>

        {/* ======================================================== */}
        {/* 5. OPERATING DATA: DATE PICKER & 6 KPI CARDS             */}
        {/* ======================================================== */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs p-3.5">
          {/* Header Date Navigator & Granularity Dropdown */}
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f0f2f4] px-2">
            <div className="flex items-center gap-1 text-sm font-medium text-slate-800">
              <button
                onClick={handlePrevDate}
                aria-label="Previous day"
                className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-white"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <time dateTime={currentDate}>{displayDate}</time>
              <button
                onClick={handleNextDate}
                aria-label="Next day"
                disabled={currentDate >= getPktDateStr()}
                className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-white disabled:opacity-35"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <span className="px-2 text-sm font-medium text-slate-700">Day</span>
          </div>

          {/* Dynamic Daily Energy Metrics */}
          {(() => {
            const pvPoints = dayCurveData?.pvData || [];
            const loadPoints = dayCurveData?.loadData || [];
            const dayYieldKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.solar_pv_kwh || 0)
              : pvPoints.length > 0
              ? pvPoints.reduce((acc: number, v: number | null, idx: number) => acc + (Number(v) || 0) * ((dayCurveData?.sampleCounts?.[idx] ?? 1) / 12), 0)
              : "—";

            const dayConsumptionKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.house_load_kwh || 0)
              : loadPoints.length > 0
              ? loadPoints.reduce((acc: number, v: number | null, idx: number) => acc + (Number(v) || 0) * ((dayCurveData?.sampleCounts?.[idx] ?? 1) / 12), 0)
              : "—";

            const dayDischargeKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.battery_discharge_kwh || 0)
              : "—";

            const dayChargeKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.battery_charge_kwh || 0)
              : "—";

            const dayImportKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.grid_purchased_kwh || 0)
              : "—";

            const dayExportKwh = dayDailyEnergy
              ? Number(dayDailyEnergy.grid_sold_kwh || 0)
              : "—";

            return (
              <div className="grid grid-cols-2 gap-2.5">
                {/* Card 1: Yield */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Yield</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayYieldKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center text-[#10b981]">
                    <Sun className="w-3.5 h-3.5 fill-orange-400" />
                  </div>
                </div>

                {/* Card 2: Consumption */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Consumption</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayConsumptionKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-gray-100 flex items-center justify-center text-slate-700">
                    <Home className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Card 3: Discharge */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Discharge</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayDischargeKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center text-emerald-600">
                    <Zap className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Card 4: Charge */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Charge</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayChargeKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center text-emerald-600">
                    <BatteryCharging className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Card 5: Import */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Import</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayImportKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center text-[#10b981]">
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Card 6: Export */}
                <div className="min-h-20 bg-[#f0f2f4] rounded-xl p-3 flex items-start justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 font-medium">Export</span>
                    <div className="text-base font-semibold tabular-nums text-slate-900 mt-0.5">
                      {dayExportKwh}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">kWh</span>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center text-emerald-600">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* ======================================================== */}
        {/* 6. CHART ANALYSIS (MULTI-SERIES CURVE WITH SWITCHES)      */}
        {/* ======================================================== */}
        <div className={granularity === "Day" ? "bg-white rounded-2xl border border-gray-100 shadow-2xs p-3.5" : "space-y-2"}>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-base font-semibold text-slate-900">Chart Analysis</span>
            <div className="flex items-center gap-1.5 text-slate-400">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Chart time range">
                {(["Day", "Month", "Year"] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => setGranularity(range)}
                    aria-pressed={granularity === range}
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${granularity === range ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
                  >
                    {range === "Day" ? "Daily" : range === "Month" ? "Monthly" : "Yearly"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={granularity === "Day" ? "space-y-3" : "hidden"}>
            {(dayCurveData?.resolutionMinutes ?? 5) > 5 && (
              <p className="text-xs text-slate-500">
                {dayCurveData?.resolutionMinutes === 1440 ? "Daily average" : "Hourly averages"}
              </p>
            )}
              <div>
                <div ref={chartRef} className="h-[clamp(240px,62vw,340px)] w-full" />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-slate-500">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {powerSeriesControls.map((series) => (
                      <button key={series.key} type="button" aria-pressed={visibleSeries[series.key]} onClick={() => setVisibleSeries((state) => ({ ...state, [series.key]: !state[series.key] }))} className={`flex items-center gap-1.5 ${visibleSeries[series.key] ? "text-slate-700" : "text-slate-400 line-through"}`}>
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: series.color, opacity: visibleSeries[series.key] ? 1 : 0.35 }} />{series.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

          </div>

          {granularity !== "Day" && (
            <SolisMobileEnergyBreakdown
              key={granularity}
              stationId={selectedPlantId}
              period={granularity === "Month" ? "month" : "year"}
            />
          )}
        </div>

        <section aria-label="PV Analysis" className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">PV Analysis</h2>
            <button type="button" onClick={() => loadCurve(true)} aria-label="Refresh PV Analysis"
              className="flex size-9 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-600">
              <RotateCw className="size-4" />
            </button>
          </div>
          {!canShowPvSplit ? (
            <p role="status" className="py-4 text-xs text-slate-600">
              {!currentEnergy ? "Loading PV energy…" : currentEnergy.failed ? "PV energy could not be loaded. Try refreshing."
                : !dayDailyEnergy ? "No PV energy readings for this date."
                : pvKwh === 0 && exportedKwh === 0 ? "No solar generation recorded for this date."
                : "The recorded energy totals do not support a PV split for this date."}
            </p>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3">
              <svg viewBox="0 0 200 120" className="mx-auto h-auto w-full max-w-48" aria-hidden="true">
                <path d="M 20 105 A 80 80 0 0 1 180 105" fill="none" stroke="#e2e8f0" strokeWidth="14" strokeLinecap="round" />
                {onSiteShare > 0 && <path d="M 20 105 A 80 80 0 0 1 180 105" pathLength="100"
                  fill="none" stroke="#8b5cf6" strokeWidth="14" strokeDasharray={onSiteShare + " 100"} />}
                {exportShare > 0 && <path d="M 180 105 A 80 80 0 0 0 20 105" pathLength="100"
                  fill="none" stroke="#38bdf8" strokeWidth="14" strokeDasharray={exportShare + " 100"} />}
                <text x="100" y="99" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{pvKwh.toFixed(2)} kWh</text>
                <text x="100" y="114" textAnchor="middle" fill="#64748b" fontSize="9">Generated</text>
              </svg>
              <dl className="grid gap-4 text-xs">
                <div><dt className="text-slate-600">{estimatedOnSite ? "Retained on site (estimated)" : "To Consumption"}</dt>
                  <dd className="mt-1 font-semibold text-violet-700">{onSiteKwh.toFixed(2)} kWh · {onSiteShare.toFixed(1)}%</dd></div>
                <div><dt className="text-slate-600">To Grid</dt>
                  <dd className="mt-1 font-semibold text-sky-700">{exportedKwh.toFixed(2)} kWh · {exportShare.toFixed(1)}%</dd></div>
                {pvKwh - onSiteKwh - exportedKwh > 0.01 && <div><dt className="text-slate-600">Unallocated generation</dt>
                  <dd className="mt-1 font-semibold text-slate-700">{(pvKwh - onSiteKwh - exportedKwh).toFixed(2)} kWh</dd></div>}
              </dl>
            </div>
          )}
        </section>
      </div>
    )}

      {/* Device Tab View (Exact 2-Col Solis Mobile Parity) */}
      {needsPlantDetails && !plantDetailsData && (
        <div role="status" className="mx-3 mt-3 rounded-2xl bg-white p-4 text-sm">
          {scopedDetails?.failed ? (
            <button type="button" onClick={() => loadPlantDetails()}>Could not load {meta.name} details. Retry</button>
          ) : "Loading plant details…"}
        </div>
      )}
      {activeBottomNav === "Device" && plantDetailsData && (
        <div className="noc-panel-enter px-3 pb-24 mt-3">
          <SolisMobileDevicesView
            stationId={selectedPlantId}
            key={selectedPlantId}
            devices={plantDetailsData?.devices}
            plantName={meta.name}
            plantId={meta.displayId}
            onOpenDevice={onOpenDevice}
          />
        </div>
      )}

      {/* Alarm Tab View (Exact Solis Mobile Card Parity) */}
      {activeBottomNav === "Alarm" && plantDetailsData && (
        <div className="noc-panel-enter px-3 pb-24 mt-3">
          <SolisMobileAlarmsView
            key={selectedPlantId}
            alarmsData={plantDetailsData?.alarms}
            plantName={meta.name}
          />
        </div>
      )}

      {/* Info / Settings Tab View */}
      {(activeBottomNav === "Info" || activeBottomNav === "Settings") && plantDetailsData && (
        <div className="noc-panel-enter px-3 pb-24 mt-3">
          <section className="rounded-2xl bg-white p-4">
            <h2 className="mb-4 text-base font-semibold">Plant settings</h2>
            <dl className="grid gap-3 text-sm">
              <div><dt>Plant</dt><dd>{plantDetailsData.plantInfo?.name || meta.name}</dd></div>
              <div><dt>Plant ID</dt><dd>{meta.displayId}</dd></div>
              <div><dt>Address</dt><dd>{plantDetailsData.plantInfo?.address || "Unavailable"}</dd></div>
              <div><dt>Installed solar</dt><dd>{plantDetailsData.plantInfo?.capacityKwp == null ? "Unavailable" : `${plantDetailsData.plantInfo.capacityKwp} kWp`}</dd></div>
            </dl>
          </section>
        </div>
      )}

      {/* Floating Bottom Navigation for Plant Detail (Overview, Device, Alarm, Settings) */}
      {typeof document !== "undefined" && createPortal(
      <nav aria-label="Plant detail navigation" className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-50 flex justify-center pointer-events-none md:hidden">
        <div className="bg-white/95 backdrop-blur-md border border-gray-200/90 rounded-full px-2 py-2 shadow-[0_8px_30px_rgba(0,0,0,0.12)] flex items-center justify-between gap-0.5 w-[calc(100vw-24px)] max-w-[420px] overflow-hidden text-sm font-semibold pointer-events-auto">
          {/* Overview */}
          <button
            onClick={() => setActiveBottomNav("Overview")}
            className={`flex-1 px-2.5 py-2 rounded-full transition-all shrink-0 text-center ${
              activeBottomNav === "Overview"
                ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white font-bold shadow-md shadow-emerald-500/25"
                : "text-slate-600 hover:text-slate-900 active:scale-95"
            }`}
          >
            Overview
          </button>

          {/* Device */}
          <button
            onClick={() => setActiveBottomNav("Device")}
            className={`flex-1 px-2.5 py-2 rounded-full transition-all shrink-0 text-center ${
              activeBottomNav === "Device"
                ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white font-bold shadow-md shadow-emerald-500/25"
                : "text-slate-600 hover:text-slate-900 active:scale-95"
            }`}
          >
            Device
          </button>

          {/* Alarm with red notification dot */}
          <button
            onClick={() => setActiveBottomNav("Alarm")}
            className={`flex-1 px-2.5 py-2 rounded-full transition-all flex items-center justify-center gap-1 shrink-0 text-center ${
              activeBottomNav === "Alarm"
                ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white font-bold shadow-md shadow-emerald-500/25"
                : "text-slate-600 hover:text-slate-900 active:scale-95"
            }`}
          >
            <span>Alarm</span>
            {plantDetailsData?.alarms?.records?.some((alarm: {stateStr: string}) => /active/i.test(alarm.stateStr)) &&
              <span className="size-1.5 rounded-full bg-red-500" />}
          </button>

          {/* Settings / Info */}
          <button
            onClick={() => setActiveBottomNav("Settings")}
            className={`flex-1 px-2.5 py-2 rounded-full transition-all shrink-0 text-center ${
              activeBottomNav === "Settings" || activeBottomNav === "Info"
                ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white font-bold shadow-md shadow-emerald-500/25"
                : "text-slate-600 hover:text-slate-900 active:scale-95"
            }`}
          >
            Settings
          </button>
        </div>
      </nav>,
      document.body
      )}
    </div>
  );
}
