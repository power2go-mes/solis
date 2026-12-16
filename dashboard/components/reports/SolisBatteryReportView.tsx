"use client";
import { fetchDashboardData } from "@/lib/fetchDashboardData";

import React, { useState, useMemo, useRef, useEffect } from "react";
import * as echarts from "echarts";
import {
  Download,
  Calendar,
  BatteryCharging,
  Zap,
  Gauge,
  Heart,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  CheckCircle,
  Building2,
  Cpu,
} from "lucide-react";
import { exportToExcel } from "@/lib/excelExport";
import { exportBatteryReportToPdf } from "@/lib/pdfReportExport";
import BmsTempHistoryChart from "@/components/BmsTempHistoryChart";
import BmsCollectorHealth from "@/components/BmsCollectorHealth";
import InverterPhaseMetricChart from "@/components/InverterPhaseMetricChart";
import InverterAcComparisonChart from "@/components/InverterAcComparisonChart";
import MultiDaySocProfileChart from "@/components/MultiDaySocProfileChart";

// Plant → Inverter mapping (Authoritative)
const PLANT_INVERTER_MAP: Record<string, { sn: string; label: string }[]> = {
  "1298491919450797504": [
    { sn: "1053050258180057", label: "Menu Karachi INV1" },
    { sn: "1053050258140015", label: "Menu Karachi INV2" },
  ],
  "1298491919450958553": [{ sn: "1053050258110159", label: "OPL Residence INV" }],
  "1298491919450873747": [{ sn: "1053010259280019", label: "36 Chenab INV" }],
  "1298491919451014032": [{ sn: "1053050258180112", label: "Towfiq chinoy INV" }],
  "1298491919450740581": [{ sn: "1053050255210107", label: "P2G 50KW INV" }],
  "1298491919450840394": [{ sn: "1031731257050184", label: "P2G 1ST 6kw INV" }],
  "1298491919450851319": [{ sn: "1033161256090193", label: "P2G 20kw INV" }],
  "1298491919450734544": [{ sn: "1033320253150969", label: "P2G 15KW INV" }],
  "1298491919451011621": [{ sn: "1033310268130488", label: "Najeeb omar INV" }],
};

const ALL_INVERTERS = Object.values(PLANT_INVERTER_MAP).flat();

function packColor(index: number) {
  const palette = ["#15803d", "#2563eb", "#ea580c"];
  return palette[index] ?? `hsl(${(index * 137 + 212) % 360}, 68%, 40%)`;
}

const INVERTER_LABELS: Record<string, string> = Object.fromEntries(
  ALL_INVERTERS.map(({ sn, label }) => [sn, label])
);
const MENU_KARACHI_AC_INVERTERS = ["1053050258180057", "1053050258140015"];

interface BatteryReportRecord {
  sn: string;
  inverterSn?: string;
  stationId?: string;
  plantName: string;
  nominalCapacity: string;
  dailyChargeKwh: number | null;
  dailyDischargeKwh: number | null;
  socPct: number | null;
  packVoltageV: number | null;
  cellDeltaMv: number | null;
  cycles: number | null;
  sohPct: number | null;
  tempC?: number | null;
  minTempC?: number;
  maxTempC?: number;
  minTempLoc?: string;
  maxTempLoc?: string;
  minCellV?: number;
  maxCellV?: number;
  minCellLoc?: string;
  maxCellLoc?: string;
}

type PreviewReport = "Battery" | "Plant" | "Inverter";
type DateSelectionMode = "range" | "single";

interface SolisBatteryReportViewProps {
  renderPreviewReport?: (report: Exclude<PreviewReport, "Battery">, station: string, date: string) => React.ReactNode;
  initialPlant?: string;
  initialStationId?: string;
  initialDate?: string;
  onSelectBattery?: (sn: string) => void;
  onSeeAllAlarms?: (stationId?: string, plantName?: string) => void;
}

function HistoryPanel({ label, children }: { label: string; children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  return <div>{visible ? children : (
    <button type="button" onClick={() => setVisible(true)}
      className="min-h-11 w-full rounded-xl border border-slate-200 bg-white p-3 text-left text-sm font-semibold text-slate-700">
      Load {label}
    </button>
  )}</div>;
}

export default function SolisBatteryReportView({ onSelectBattery, onSeeAllAlarms, initialPlant = "All", initialStationId, initialDate, renderPreviewReport }: SolisBatteryReportViewProps) {
  const [selectedPlant, setSelectedPlant] = useState<string>(renderPreviewReport ? "" : initialPlant);
  const [previewReport, setPreviewReport] = useState<PreviewReport>("Battery");
  const showBattery = !renderPreviewReport || (selectedPlant !== "" && previewReport === "Battery");
  const [selectedInverter, setSelectedInverter] = useState<string>("All");
  const [selectedSn, setSelectedSn] = useState<string>("All");
  const [plantDirectory, setPlantDirectory] = useState<{id: string; name: string; batteryInstalled?: boolean}[]>([]);
  const [globalFrom, setGlobalFrom] = useState(() => {
    return initialDate || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  });
  const [globalTo, setGlobalTo] = useState(() => {
    return initialDate || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  });
  const [dateSelectionMode, setDateSelectionMode] = useState<DateSelectionMode>("range");
  const [globalGranularity, setGlobalGranularity] = useState<"5min" | "hourly" | "daily">("5min");
  const isSingleDay = globalFrom === globalTo;

  useEffect(() => {
    if (!isSingleDay && globalGranularity !== "daily") {
      setGlobalGranularity("daily");
    } else if (isSingleDay && globalGranularity === "daily") {
      setGlobalGranularity("5min");
    }
  }, [isSingleDay, globalGranularity]);
  const [batteryRows, setBatteryRows] = useState<BatteryReportRecord[]>([]);
  const [curveData, setCurveData] = useState<any[]>([]);
  const comparing = isSingleDay && selectedSn === "All" && (selectedPlant !== "All" || selectedInverter !== "All");
  const selectedPlantInfo = plantDirectory.find(plant => plant.name === selectedPlant);
  const station = selectedPlantInfo?.id || (selectedPlant === initialPlant ? initialStationId : undefined) || batteryRows.find(row => row.plantName === selectedPlant)?.stationId || "";
  const batterylessPlant = selectedPlantInfo?.batteryInstalled === false && !batteryRows.some(row => row.stationId === selectedPlantInfo.id);
  const scope = new URLSearchParams();
  if (comparing && station) scope.set("compareStation", station);
  if (comparing && selectedInverter !== "All") scope.set("compareInverter", selectedInverter);
  const scopeQuery = scope.toString();
  const scopeKey = JSON.stringify([globalFrom, globalTo, globalGranularity, scopeQuery]);
  const [comparison, setComparison] = useState<{key: string; points: {
    inverter_sn: string; battery_sn: string; slot: number; power_kw: number | string | null; soc_pct: number | string | null
  }[]} | null>(null);
  const [metrics, setMetrics] = useState({ SOC: true, Charge: false, Discharge: false });
  const [loading, setLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const requestScope = JSON.stringify([selectedPlant, selectedInverter, selectedSn, scopeKey]);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const reportPending = showBattery && loadedScope !== requestScope && !reportError;

  // Selected Battery Alarms & Alerts
  const [batteryAlarms, setBatteryAlarms] = useState<any[]>([]);
  const [loadingAlarms, setLoadingAlarms] = useState(false);

  // Fetch real data on period, sn, or date change with 2-minute auto-refresh
  useEffect(() => {
    if (!showBattery) return;
    let active = true;
    let fetching = false;
    const fetchData = (showLoading = true) => {
      if (fetching || (!showLoading && document.hidden)) return;
      fetching = true;
      if (showLoading) {
        setLoading(true);
        setReportError(null);
      }
      const snParam = selectedSn !== "All" ? `&deviceSn=${encodeURIComponent(selectedSn)}` : "";
      const stationParam = selectedPlant !== "All" && station ? `&stationId=${encodeURIComponent(station)}` : "";
      const inverterParam = selectedInverter !== "All" ? `&inverterSn=${encodeURIComponent(selectedInverter)}` : "";

      fetchDashboardData(`/api/reports?type=battery&period=day&date=${globalTo}&dateFrom=${globalFrom}&dateTo=${globalTo}&granularity=${globalGranularity}${snParam}${stationParam}${inverterParam}${scopeQuery ? `&${scopeQuery}` : ""}`, 60_000)
        .then((res) => res.json())
        .then((data) => {
          if (!active) return;
          if (!data.success) throw new Error(data.error || "Battery report could not be loaded.");
          setLoadedScope(requestScope);
          setComparison(Array.isArray(data.comparison) ? {key: scopeKey, points: data.comparison} : null);
          if (data.success && Array.isArray(data.rows)) {
            setBatteryRows(
              data.rows.map((r: any) => ({
                sn: r.sn,
                inverterSn: r.inverterSn || "",
                stationId: r.stationId || "",
                plantName: r.plantName || "Unknown",
                nominalCapacity: r.nominalCapacity || "—",
                dailyChargeKwh: r.dailyChargeKwh,
                dailyDischargeKwh: r.dailyDischargeKwh,
                socPct: r.socPct,
                packVoltageV: r.packVoltageV,
                cellDeltaMv: r.cellDeltaMv,
                cycles: r.cycles,
                sohPct: r.sohPct,
                tempC: r.tempC,
                minTempC: r.minTempC,
                maxTempC: r.maxTempC,
                minTempLoc: r.minTempLoc,
                maxTempLoc: r.maxTempLoc,
                minCellV: r.minCellV,
                maxCellV: r.maxCellV,
                minCellLoc: r.minCellLoc,
                maxCellLoc: r.maxCellLoc,
              }))
            );
          } else {
            setBatteryRows([]);
          }
          if (data.success && Array.isArray(data.curve)) {
            setCurveData(data.curve);
          } else {
            setCurveData([]);
          }
        })
        .catch((err) => {
          if (!active || !showLoading) return;
          setReportError(err.message);
          setComparison(null);
          setBatteryRows([]);
          setCurveData([]);
        })
        .finally(() => {
          fetching = false;
          if (active && showLoading) setLoading(false);
        });
    };

    fetchData(true);
    // Auto-refresh every 2 minutes (120,000 ms)
    const refreshWhenVisible = () => { if (!document.hidden) fetchData(false); };
    const interval = setInterval(refreshWhenVisible, 120000);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [globalFrom, globalTo, globalGranularity, selectedSn, scopeQuery, scopeKey, showBattery, requestScope]);

  // Keep alarms refreshed independently from the battery report and its loading state.
  useEffect(() => {
    if (!showBattery) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (selectedSn !== "All") {
      params.set("batterySn", selectedSn);
    } else if (selectedInverter !== "All") {
      params.set("inverterSn", selectedInverter);
    } else if (selectedPlant !== "All") {
      if (station) params.set("stationId", station);
    }

    let running = false;
    const refresh = async (initial = false) => {
      if (running || (!initial && document.hidden)) return;
      running = true;
      if (initial) setLoadingAlarms(true);
      try {
        if (selectedPlant !== "All" && !params.size) {
          setBatteryAlarms([]);
          return;
        }
        params.set("days", "14");
        const response = await fetch(`/api/bms/alarms?${params}`, {signal: controller.signal, cache: "no-store"});
        const data = await response.json();
        if (!controller.signal.aborted && data.success) setBatteryAlarms(data.alarms || []);
      } catch (error) {
        if (!controller.signal.aborted) console.error("Error loading battery alarms:", error);
      } finally {
        running = false;
        if (initial && !controller.signal.aborted) setLoadingAlarms(false);
      }
    };
    refresh(true);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [selectedSn, selectedInverter, selectedPlant, station, showBattery]);


  // Distinct plants list
  const uniquePlants = useMemo(() => {
    const set = new Set<string>();
    batteryRows.forEach((r) => {
      if (r.plantName) set.add(r.plantName);
    });
    plantDirectory.forEach((p) => {
      if (p.name) set.add(p.name);
    });
    return Array.from(set).sort();
  }, [batteryRows, plantDirectory]);
  useEffect(() => {
    const controller = new AbortController();
    fetchDashboardData("/api/plants?directory=1", 300_000)
      .then(res => res.json())
      .then(result => {
        if (!controller.signal.aborted && result.success && Array.isArray(result.plants)) setPlantDirectory(result.plants);
      })
      .catch(error => {
        if (!controller.signal.aborted) console.error("Error loading plant directory:", error);
      });
    return () => controller.abort();
  }, []);

  const loadPlants = useMemo(() => {
    const plants = new Map<string, string>();
    for (const row of batteryRows) {
      if (row.stationId && (selectedPlant === "All" || row.plantName === selectedPlant)) {
        plants.set(row.stationId, row.plantName);
      }
    }
    for (const plant of plantDirectory) {
      if (selectedPlant === "All" || plant.id === station) plants.set(plant.id, plant.name);
    }
    return Array.from(plants, ([id, name]) => ({id, name}));
  }, [batteryRows, plantDirectory, selectedPlant, station]);

  // Distinct inverters list (filtered by selectedPlant if not "All")
  const availableInverters = useMemo(() => {
    const invertersMap = new Map<string, { sn: string; label: string; plantName: string }>();
    batteryRows.forEach((r) => {
      if (!r.inverterSn) return;
      if (selectedPlant !== "All" && (station ? r.stationId !== station : r.plantName !== selectedPlant)) return;
      const label = INVERTER_LABELS[r.inverterSn] || r.inverterSn;
      invertersMap.set(r.inverterSn, { sn: r.inverterSn, label, plantName: r.plantName });
    });
    if (selectedPlantInfo?.id === "1298491919450021639") {
      invertersMap.set("1053050256160016", {sn: "1053050256160016", label: "Adnan home INV1", plantName: selectedPlantInfo.name});
    }
    return Array.from(invertersMap.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [batteryRows, selectedPlant, selectedPlantInfo, station]);

  // Available battery packs (filtered by plant & inverter)
  const availableBatteryPacks = useMemo(() => {
    return batteryRows.filter((r) => {
      const matchPlant = selectedPlant === "All" || (station ? r.stationId === station : r.plantName === selectedPlant);
      const matchInv = selectedInverter === "All" || r.inverterSn === selectedInverter;
      return matchPlant && matchInv;
    });
  }, [batteryRows, selectedPlant, selectedInverter, station]);

  // Final filtered records for KPIs and table
  const filteredRecords = useMemo(() => {
    return batteryRows.filter((r) => {
      const matchPlant = selectedPlant === "All" || (station ? r.stationId === station : r.plantName === selectedPlant);
      const matchInv = selectedInverter === "All" || r.inverterSn === selectedInverter;
      const matchSn = selectedSn === "All" || r.sn === selectedSn;
      return matchPlant && matchInv && matchSn;
    });
  }, [selectedPlant, selectedInverter, selectedSn, batteryRows, station]);
  const phaseInverter = selectedInverter !== "All" ? selectedInverter
    : selectedSn !== "All" ? filteredRecords[0]?.inverterSn
    : availableInverters[0]?.sn;

  // Compute KPIs
  const kpiData = useMemo(() => {
    const measured = filteredRecords.filter(row => row.dailyChargeKwh != null && row.dailyDischargeKwh != null);
    const totalCharge = measured.reduce((acc, b) => acc + (b.dailyChargeKwh ?? 0), 0);
    const totalDischarge = measured.reduce((acc, b) => acc + (b.dailyDischargeKwh ?? 0), 0);
    const average = (field: "socPct" | "sohPct") => {
      const values = filteredRecords.flatMap(row => row[field] == null ? [] : [row[field]]);
      return values.length ? `${Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)}%` : "—";
    };
    const coverage = !filteredRecords.length ? "No battery pack readings for this selection"
      : !measured.length ? "Insufficient readings to estimate battery energy"
      : `BMS estimate · ${measured.length}/${filteredRecords.length} packs with data`;

    return {
      dailyCharge: measured.length ? totalCharge.toFixed(2) : "—",
      dailyDischarge: measured.length ? totalDischarge.toFixed(2) : "—",
      efficiency: totalCharge > 0 ? `${(totalDischarge / totalCharge * 100).toFixed(2)}%` : "—",
      socSoh: `${average("socPct")} / ${average("sohPct")}`,
      chargeSubtitle: coverage,
      dischargeSubtitle: coverage,
      efficiencySubtitle: "Discharge ÷ charge over selected period",
      socSohSubtitle: "Latest available reading in range",
    };
  }, [filteredRecords]);

  // ECharts Dual Axis: Battery Power Bar (Charge/Discharge) + SOC Line Curve
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!chartRef.current) return;
    let chart = echarts.getInstanceByDom(chartRef.current);
    if (!chart || chart.isDisposed()) {
      chart = echarts.init(chartRef.current);
    }
    chartInstance.current = chart;

    const timeLabels = curveData.map(c => c.time_label);
    const powerData = curveData.map(c => c.power_kw == null ? null : Number(c.power_kw));
    const socData = curveData.map(c => c.soc_pct == null ? null : Number(c.soc_pct));

    const isMobile = typeof window !== "undefined" && window.innerWidth < 768;

    const option: echarts.EChartsOption = {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(255, 255, 255, 0.98)",
        borderColor: "#f1f5f9",
        borderWidth: 1,
        textStyle: { color: "#1e293b", fontSize: 12 },
        formatter: (params: any) => {
          if (!Array.isArray(params) || !params.length) return "";
          let res = `<div class="font-bold text-slate-800 mb-1">${params[0].axisValue}</div>`;
          params.forEach((item) => {
            if (item.value == null || item.value === "-") return;
            if (item.seriesName.includes("Battery Power")) {
              const val = Number(item.value);
              const label = val >= 0 ? `Charge: +${val.toFixed(2)} kW` : `Discharge: ${val.toFixed(2)} kW`;
              res += `<div class="flex items-center gap-1.5 text-xs"><span style="color:${val >= 0 ? '#10b981' : '#0284c7'}">●</span> ${label}</div>`;
            } else if (item.seriesName.includes("State of Charge")) {
              res += `<div class="flex items-center gap-1.5 text-xs"><span style="color:#f37021">●</span> SOC: ${item.value}%</div>`;
            }
          });
          return res;
        },
      },
      legend: {
        bottom: 0,
        itemWidth: 14,
        itemHeight: 10,
        textStyle: { color: "#64748b", fontSize: isMobile ? 9 : 12 },
        itemGap: isMobile ? 6 : 10,
        data: [
          {
            name: "Battery Power (Charge + / Discharge - kW)",
            icon: "rect",
            itemStyle: { color: "#0284c7" },
          },
          {
            name: "State of Charge (SOC %)",
            icon: "circle",
            itemStyle: { color: "#f37021" },
          },
        ],
      },
      grid: {
        top: 30,
        left: isMobile ? "2%" : "3%",
        right: isMobile ? "2%" : "3%",
        bottom: isMobile ? 60 : 50,
        containLabel: true,
      },
      xAxis: {
        type: "category",
        data: timeLabels,
        boundaryGap: true,
        axisLine: { lineStyle: { color: "#f1f5f9" } },
        axisTick: { alignWithLabel: true },
        axisLabel: {
          color: "#94a3b8",
          fontSize: isMobile ? 9 : 10,
          hideOverlap: true,
          interval: (index: number, value: string) => {
            if (!value) return false;
            return value.endsWith(":00") && (parseInt(value.slice(0, 2), 10) % (isMobile ? 4 : 2) === 0);
          },
        },
      },
      dataZoom: [{ type: "inside", xAxisIndex: 0, zoomOnMouseWheel: true, moveOnMouseMove: true, moveOnMouseWheel: true }],
      yAxis: [
        {
          type: "value",
          name: "kW",
          axisLine: { show: false },
          splitLine: { lineStyle: { color: "#f8fafc", type: "solid" } },
          axisLabel: {
            color: "#94a3b8",
            fontSize: isMobile ? 9 : 10,
            formatter: "{value}",
          },
        },
        {
          type: "value",
          name: "%",
          min: 0,
          max: 100,
          axisLine: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: "#94a3b8",
            fontSize: isMobile ? 9 : 10,
            formatter: "{value}%",
          },
        },
      ],
      series: [
        {
          name: "Battery Power (Charge + / Discharge - kW)",
          type: "bar",
          yAxisIndex: 0,
          data: powerData,
          itemStyle: {
            color: (params: any) => (params.value >= 0 ? "#10b981" : "#0284c7"),
            borderRadius: [2, 2, 0, 0],
          },
          barMaxWidth: 10,
        },
        {
          name: "State of Charge (SOC %)",
          type: "line",
          yAxisIndex: 1,
          data: socData,
          smooth: true,
          connectNulls: true,
          showSymbol: false,
          lineStyle: { color: "#f37021", width: 2.5 },
          itemStyle: { color: "#f37021" },
        },
      ],
    };

    if (comparing) {
      const points = comparison?.key === scopeKey ? comparison.points : [];
      const count = points.reduce((n, p) => Math.max(n, p.slot + 1), 0);
      const slots = Array.from({ length: count }, (_, i) => i);
      const minutes = globalGranularity === "hourly" ? 60 : 5;
      const labels = slots.map(i => [Math.floor(i * minutes / 60), i * minutes % 60].map(v => String(v).padStart(2, "0")).join(":"));
      const samples = new Map(points.map(p => [JSON.stringify([p.inverter_sn, p.battery_sn, p.slot]), p]));
      const series: echarts.LineSeriesOption[] = [];
      filteredRecords.forEach((pack, index) => {
        const color = packColor(index);
        const values = slots.map(i => samples.get(JSON.stringify([pack.inverterSn, pack.sn, i])));
        const inverter = pack.inverterSn || "";
        const label = `${INVERTER_LABELS[inverter] || inverter} · ${pack.sn.replace(inverter, "") || pack.sn}`;
        for (const metric of ["SOC", "Charge", "Discharge"] as const) {
          if (!metrics[metric]) continue;
          const data = values.map(p => {
            if (metric === "SOC") return p?.soc_pct == null ? null : Number(p.soc_pct);
            if (p?.power_kw == null) return null;
            const kw = Number(p.power_kw);
            return metric === "Charge" ? Math.max(kw, 0) : Math.min(kw, 0);
          });
          series.push({
            name: `${label} · ${metric}`, type: "line", yAxisIndex: metric === "SOC" ? 1 : 0,
            showSymbol: true,
            symbolSize: (_value, params) => {
              const i = params.dataIndex;
              return data[i] != null && data[i - 1] == null && data[i + 1] == null ? 5 : 0;
            },
            connectNulls: true, itemStyle: {color},
            lineStyle: {color, width: 2.5, type: "solid"},
            emphasis: {focus: "series"},
            tooltip: {valueFormatter: value => value == null ? "—" : `${value} ${metric === "SOC" ? "%" : "kW"}`},
            data,
          });
        }
      });
      option.xAxis = {...option.xAxis, data: labels} as echarts.XAXisComponentOption;
      // Draw coincident traces as nested solid strokes on the same coordinates.
      const coincident = new Map<string, echarts.LineSeriesOption[]>();
      for (const trace of series) {
        const key = JSON.stringify([trace.yAxisIndex, trace.data]);
        const group = coincident.get(key);
        if (group) group.push(trace);
        else coincident.set(key, [trace]);
      }
      for (const group of coincident.values()) {
        if (group.length < 2) continue;
        group.forEach((trace, i) => {
          trace.lineStyle = {...trace.lineStyle, width: 2.5 + 3 * (group.length - 1 - i)};
          trace.z = 3 + i;
        });
      }
      option.series = series;
      if (Array.isArray(option.yAxis)) {
        option.yAxis[0].show = metrics.Charge || metrics.Discharge;
        option.yAxis[1].show = metrics.SOC;
      }
      option.legend = {show: false};
      option.grid = {...option.grid, bottom: 12};
      option.tooltip = {
        trigger: "axis", confine: true, renderMode: "richText",
        formatter: (items: any) => {
          if (!Array.isArray(items) || !items.length) return "";
          const rows = items.filter(item => item.value != null && item.value !== "-");
          return [items[0].axisValue, ...(!rows.length ? ["No recorded reading"] : rows.map(item =>
            `${item.marker} ${item.seriesName}: ${item.value} ${item.seriesName.endsWith("SOC") ? "%" : "kW"}`))].join("\n");
        },
      };
    }
    chart.setOption(option, {notMerge: true});

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(chartRef.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [curveData, comparing, comparison, scopeKey, metrics, filteredRecords, globalGranularity, showBattery, reportPending]);

  // Export Entire Fleet
  const handleExportExcel = () => {
    exportToExcel(
      [
        {
          sheetName: "Battery Storage",
          data: filteredRecords.map((r) => ({
            "Plant Name": r.plantName,
            "Connected Inverter": INVERTER_LABELS[r.inverterSn || ""] || r.inverterSn || "N/A",
            "Battery Pack SN": r.sn,
            "Nominal Capacity": r.nominalCapacity,
            "From (PKT)": globalFrom,
            "To (PKT)": globalTo,
            "Estimated Charge (kWh)": r.dailyChargeKwh,
            "Estimated Discharge (kWh)": r.dailyDischargeKwh,
            "SOC (%)": r.socPct,
            "Pack Voltage (V)": r.packVoltageV,
            "Cell Delta (mV)": r.cellDeltaMv,
            Cycles: r.cycles,
            "SOH (%)": r.sohPct,
          })),
        },
      ],
      `Battery_Report_${globalFrom}_${globalTo}`
    );
  };

  // Export Specific Single Battery Pack
  const handleExportSinglePack = (packSn: string) => {
    const link = document.createElement("a");
    link.href = `/api/reports/export-battery-pack-excel?batterySn=${encodeURIComponent(packSn)}&dateFrom=${globalFrom}&dateTo=${globalTo}`;
    link.download = `${packSn}_${globalFrom}_${globalTo}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export to Professional PDF
  const handleExportPdf = () => {
    const chartInstance = chartRef.current
      ? echarts.getInstanceByDom(chartRef.current)
      : null;
    const chartBase64 = chartInstance
      ? chartInstance.getDataURL({ pixelRatio: 2, backgroundColor: "#ffffff" })
      : undefined;

    exportBatteryReportToPdf({
      period: isSingleDay ? "Day" : "Range",
      reportDate: isSingleDay ? globalTo : `${globalFrom} to ${globalTo}`,
      selectedSn,
      rows: filteredRecords.map((r) => ({
        sn: r.sn,
        plantName: r.plantName,
        nominalCapacity: r.nominalCapacity,
        dailyChargeKwh: r.dailyChargeKwh,
        dailyDischargeKwh: r.dailyDischargeKwh,
        dailyCycles: r.cycles,
        currentSocPct: r.socPct,
        healthSohPct: r.sohPct,
        temperatureC: r.tempC ?? null,
        batteryStatus: "—",
      })),
      chartDataUrl: chartBase64,
    });
  };

  return (
    <div className="noc-screen space-y-6 max-w-[1600px] mx-auto animate-in fade-in duration-300">
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#f37021]">
            <BatteryCharging className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#1e293b] tracking-tight">
              Battery Storage &amp; Health Report
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Estimated battery energy, BMS telemetry, pack health, cell voltage, and alarms.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        {showBattery && <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={handleExportExcel}
            disabled={loading || filteredRecords.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-700 hover:bg-emerald-50 active:scale-95 transition-all shadow-2xs"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Export Fleet Excel</span>
          </button>

          <button
            onClick={handleExportPdf}
            disabled={loading || filteredRecords.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#f37021] text-white rounded-lg text-xs font-semibold hover:bg-[#e05e10] active:scale-95 transition-all shadow-2xs"
          >
            <FileText className="w-4 h-4" />
            <span>Export PDF</span>
          </button>

          {/* BMS Collector Health Badge */}
          <BmsCollectorHealth
            compact={true}
            inverterLabels={INVERTER_LABELS}
            refreshIntervalSeconds={60}
          />
        </div>}
      </div>

      {/* Global Report Filters Bar (Sticky flush under navbar on scroll) */}
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 items-center gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-3 shadow-sm sm:flex sm:flex-wrap sm:gap-3 sm:px-4 lg:sticky lg:top-0 lg:z-30">
        {/* Plant Filter */}
        <div className="flex min-w-0 items-center gap-1.5">
          <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            aria-label="Global Plant Filter"
            value={selectedPlant}
            onChange={(e) => {
              setSelectedPlant(e.target.value);
              setSelectedInverter("All");
              setSelectedSn("All");
            }}
            className="min-w-0 flex-1 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500 font-medium"
          >
            {renderPreviewReport && <option value="">Select a plant to view its report</option>}
            <option value="All">{renderPreviewReport ? "Entire Fleet" : `All Plants (${uniquePlants.length})`}</option>
            {uniquePlants.map((plant) => (
              <option key={plant} value={plant}>
                {plant}
              </option>
            ))}
          </select>
        </div>

        {/* Inverter Filter */}
        <div className="flex min-w-0 items-center gap-1.5 min-[400px]:col-span-2 sm:w-auto">
          <Cpu className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            aria-label="Global Inverter Filter"
            value={selectedInverter}
            onChange={(e) => {
              setSelectedInverter(e.target.value);
              setSelectedSn("All");
            }}
            className="min-w-0 flex-1 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500 font-medium"
          >
            <option value="All">All Inverters ({availableInverters.length})</option>
            {availableInverters.map((inv) => (
              <option key={inv.sn} value={inv.sn}>
                {inv.label} ({inv.sn})
              </option>
            ))}
          </select>
        </div>

        {/* Battery Pack Filter */}
        <div className="flex min-w-0 items-center gap-1.5">
          <BatteryCharging className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            aria-label="Global Battery Filter"
            value={selectedSn}
            onChange={(e) => setSelectedSn(e.target.value)}
            className="min-w-0 flex-1 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500 font-medium"
          >
            <option value="All">All Batteries ({availableBatteryPacks.length})</option>
            {availableBatteryPacks.map((b) => (
              <option key={b.sn} value={b.sn}>
                {b.sn}
              </option>
            ))}
          </select>
        </div>

        {/* From Date */}
        <div className="flex min-w-0 items-center gap-1.5">
          <label className="text-xs font-medium text-slate-500">{dateSelectionMode === "single" ? "Date" : "From"}</label>
          <input
            type="date"
            aria-label={dateSelectionMode === "single" ? "Global Date" : "Global From Date"}
            value={globalFrom}
            max={dateSelectionMode === "single" ? undefined : globalTo}
            onChange={(e) => {
              setGlobalFrom(e.target.value);
              if (dateSelectionMode === "single") setGlobalTo(e.target.value);
            }}
            className="min-w-0 flex-1 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500"
          />
        </div>

        {/* To Date */}
        {dateSelectionMode === "range" && (
          <div className="flex min-w-0 items-center gap-1.5">
            <label className="text-xs font-medium text-slate-500">To</label>
            <input
              type="date"
              aria-label="Global To Date"
              value={globalTo}
              min={globalFrom}
              onChange={(e) => setGlobalTo(e.target.value)}
              className="min-w-0 flex-1 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500"
            />
          </div>
        )}

        {/* Date selection mode */}
        <div className="flex items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5" role="group" aria-label="Date selection mode">
          {(["range", "single"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={dateSelectionMode === mode}
              onClick={() => {
                setDateSelectionMode(mode);
                if (mode === "single") setGlobalTo(globalFrom);
              }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                dateSelectionMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {mode === "range" ? "Range" : "Single date"}
            </button>
          ))}
        </div>

        {/* Granularity */}
        <select
          aria-label="Global Granularity"
          value={globalGranularity}
          onChange={(e) => setGlobalGranularity(e.target.value as "5min" | "hourly" | "daily")}
          className="min-w-0 text-xs bg-gray-50 text-slate-800 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:border-amber-500 font-medium"
        >
          {isSingleDay ? (
            <>
              <option value="5min">5 min</option>
              <option value="hourly">Hourly</option>
            </>
          ) : (
            <option value="daily">Daily</option>
          )}
        </select>
      </div>

      {renderPreviewReport && selectedPlant !== "" && (
        <nav aria-label="Report type" className="flex flex-wrap gap-2">
          {(["Battery", "Plant", "Inverter"] as const).map(report => (
            <button key={report} type="button" aria-pressed={previewReport === report}
              onClick={() => setPreviewReport(report)}
              className="min-h-11 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold aria-pressed:bg-emerald-700 aria-pressed:text-white">
              {report}
            </button>
          ))}
        </nav>
      )}
      {renderPreviewReport && selectedPlant !== "" && previewReport !== "Battery" &&
        renderPreviewReport(previewReport, station, globalTo)}
      {showBattery && <>
      {reportError && <p role="alert" className="text-sm text-red-700">{reportError}</p>}
      {reportPending ? <p role="status" className="rounded-xl bg-white p-4 text-sm text-slate-600">Loading battery readings…</p> : !reportError && <>
      {/* 2. Top Summary KPI Cards */}
      <div className="noc-motion-list grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Fleet Daily Charge */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-400">
              Estimated Charge
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-3xl font-extrabold text-[#0f172a] font-sans">
                {kpiData.dailyCharge}
              </span>
              <span className="text-xs font-medium text-slate-400">kWh</span>
            </div>
            <span className="text-xs font-medium text-emerald-600 mt-1.5 inline-block">
              {kpiData.chargeSubtitle}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-500 flex items-center justify-center">
            <BatteryCharging className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 2: Fleet Daily Discharge */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-400">
              Estimated Discharge
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-3xl font-extrabold text-[#0f172a] font-sans">
                {kpiData.dailyDischarge}
              </span>
              <span className="text-xs font-medium text-slate-400">kWh</span>
            </div>
            <span className="text-xs font-medium text-slate-400 mt-1.5 inline-block">
              {kpiData.dischargeSubtitle}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-500 flex items-center justify-center">
            <Zap className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 3: Round-Trip Efficiency */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-400">Discharge-to-Charge Ratio</span>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-3xl font-extrabold text-[#0f172a] font-sans">
                {kpiData.efficiency}
              </span>
            </div>
            <span className="text-xs font-medium text-emerald-600 mt-1.5 inline-block">
              {kpiData.efficiencySubtitle}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-500 flex items-center justify-center">
            <Gauge className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 4: Fleet Avg SOC / SOH */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-400">Fleet Avg SOC / SOH</span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl font-extrabold text-[#0f172a] font-sans">
                {kpiData.socSoh}
              </span>
            </div>
            <span className="text-xs font-medium text-emerald-600 mt-1.5 inline-block">
              {kpiData.socSohSubtitle}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-400 flex items-center justify-center">
            <Heart className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* 3. Single-Day Battery Profile vs Multi-Day SOC/Charge/Discharge Profile */}
      {batterylessPlant ? (
        <p className="rounded-xl border border-gray-100 bg-white p-4 text-sm text-slate-600">
          No battery packs are installed at {selectedPlant}.
        </p>
      ) : globalFrom === globalTo ? (
      <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-2xs space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800 tracking-tight flex items-center gap-2">
              <BatteryCharging className="w-4 h-4 text-orange-500" />
              Battery Charge/Discharge Profile &amp; SOC %
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {selectedSn === "All"
                ? comparing ? `Battery comparison (${filteredRecords.length} packs)` : `Fleet Aggregate Scope (${filteredRecords.length} packs)`
                : `Active Pack: ${selectedSn} — ${filteredRecords[0]?.plantName || ""} (${INVERTER_LABELS[filteredRecords[0]?.inverterSn || ""] || filteredRecords[0]?.inverterSn || ""})`}
            </p>
          </div>

          {/* Three-Tier Cascading Filter aligned neatly */}
          <div className="flex flex-wrap items-center gap-2">
            {/* 1. First by Plant */}
            <div className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 px-3 py-1.5 rounded-xl transition-colors">
              <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="relative flex items-center">
                <select
                  aria-label="Filter Plant"
                  value={selectedPlant}
                  onChange={(e) => {
                    setSelectedPlant(e.target.value);
                    setSelectedInverter("All");
                    setSelectedSn("All");
                  }}
                  className="appearance-none bg-transparent pr-5 text-xs font-bold text-slate-700 hover:text-slate-900 focus:outline-none cursor-pointer"
                >
                  <option value="All">All Plants ({uniquePlants.length})</option>
                  {uniquePlants.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* 2. Second by Connected Inverter */}
            <div className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 px-3 py-1.5 rounded-xl transition-colors">
              <Cpu className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="relative flex items-center">
                <select
                  aria-label="Filter Inverter"
                  value={selectedInverter}
                  onChange={(e) => {
                    setSelectedInverter(e.target.value);
                    setSelectedSn("All");
                  }}
                  className="appearance-none bg-transparent pr-5 text-xs font-bold text-slate-700 hover:text-slate-900 focus:outline-none cursor-pointer"
                >
                  <option value="All">All Inverters ({availableInverters.length})</option>
                  {availableInverters.map((inv) => (
                    <option key={inv.sn} value={inv.sn}>
                      {inv.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* 3. Third by Specific Battery Pack */}
            <div className="flex items-center gap-2 bg-orange-50 hover:bg-orange-100/70 border border-orange-200 px-3 py-1.5 rounded-xl transition-colors">
              <BatteryCharging className="w-4 h-4 text-orange-600 shrink-0" />
              <div className="relative flex items-center">
                <select
                  aria-label="Filter Battery Pack"
                  value={selectedSn}
                  onChange={(e) => setSelectedSn(e.target.value)}
                  className="appearance-none bg-transparent pr-5 text-xs font-bold text-orange-800 hover:text-orange-950 focus:outline-none cursor-pointer"
                >
                  <option value="All">All Packs ({availableBatteryPacks.length})</option>
                  {availableBatteryPacks.map((b) => (
                    <option key={b.sn} value={b.sn}>
                      {b.sn.slice(-5)} ({INVERTER_LABELS[b.inverterSn || ""] || b.plantName})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-orange-500 pointer-events-none" />
              </div>
            </div>

            {/* Direct Export Pack Log Button */}
            {selectedSn !== "All" && (
              <button
                onClick={() => handleExportSinglePack(selectedSn)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 active:scale-95 transition-all shadow-2xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Pack Log</span>
              </button>
            )}
          </div>
        </div>

        {/* EChart Canvas */}
        {comparing && <p className="text-xs text-slate-500">Lines connect recorded readings. Missing intervals have no measured value.</p>}
        {comparing && <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Comparison metrics">
          {(["SOC", "Charge", "Discharge"] as const).map(metric =>
            <button type="button" key={metric} aria-pressed={metrics[metric]}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${metrics[metric] ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-white"}`}
              onClick={() => setMetrics(prev =>
                prev[metric] && Object.values(prev).filter(Boolean).length === 1
                  ? prev : {...prev, [metric]: !prev[metric]}
              )}>
              {metric}
            </button>)}
        </div>}
        {comparing && <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          {filteredRecords.map((pack, index) => <span key={pack.sn} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-5 rounded-full" style={{backgroundColor: packColor(index)}} />
            {INVERTER_LABELS[pack.inverterSn || ""] || pack.inverterSn} · {pack.sn.replace(pack.inverterSn || "", "") || pack.sn}
          </span>)}
        </div>}
        <div ref={chartRef} className="h-72 w-full min-w-0 sm:h-80" />
      </div>
      ) : (
          <MultiDaySocProfileChart
          plantName={selectedPlant === "All" ? "All Plants" : selectedPlant}
          stationId={selectedPlant !== "All" ? station : undefined}
          inverterSn={selectedInverter !== "All" ? selectedInverter : undefined}
          batterySn={selectedSn !== "All" ? selectedSn : undefined}
          dateFrom={globalFrom}
          dateTo={globalTo}
          granularity={globalGranularity}
        />
      )}

      {/* 4. Alarms & Alerts Box (Synced with Page Filter) */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs overflow-hidden transition-all">
        <div className="p-4 border-b border-gray-100 bg-amber-50/40 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800">
                Alarms &amp; Operational Alerts:{" "}
                <span className="font-mono text-orange-600">
                  {selectedSn !== "All"
                    ? selectedSn
                    : selectedInverter !== "All"
                    ? INVERTER_LABELS[selectedInverter] || selectedInverter
                    : selectedPlant !== "All"
                    ? selectedPlant
                    : "Entire Fleet"}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Hardware fault protections, under-voltage trips, and BMS communication logs for selected scope.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 bg-white border border-amber-200 rounded-full text-amber-800">
              {batteryAlarms.length} Alarms Logged
            </span>
            {onSeeAllAlarms && (
              <button
                type="button"
                onClick={() => onSeeAllAlarms(station || undefined, selectedPlant !== "All" ? selectedPlant : undefined)}
                className="text-xs font-semibold px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-full transition-colors"
              >
                See More
              </button>
            )}
          </div>
        </div>

        <div className="p-4">
          {loadingAlarms ? (
            <div className="py-6 text-center text-xs text-slate-400">Loading alarms &amp; alerts...</div>
          ) : batteryAlarms.length === 0 ? (
            <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-100 rounded-xl text-emerald-800 text-xs">
              <CheckCircle className="w-4 h-4 text-emerald-600" />
              <span className="font-semibold">Normal Operation:</span> Zero active or historic alarms flagged for this selection.
            </div>
          ) : (
            <div className="space-y-2.5">
              {batteryAlarms.slice(0, 5).map((a) => (
                <div
                  key={a.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs gap-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold uppercase text-[10px] ${
                        a.level === "Critical"
                          ? "bg-red-100 text-red-700 border border-red-200"
                          : "bg-amber-100 text-amber-700 border border-amber-200"
                      }`}
                    >
                      Code {a.alarmCode}
                    </span>
                    <span className="font-bold text-slate-800">{a.alarmMsg}</span>
                    <span className="text-slate-400">({a.state})</span>
                  </div>

                  <div className="flex items-center gap-3 text-slate-500">
                    <span>Trigger: {a.beginTime}</span>
                    {a.duration && <span className="text-slate-400">| Duration: {a.duration}</span>}
                    {a.advice && <span className="text-slate-600 font-medium bg-white px-2 py-0.5 rounded border border-gray-200">Advice: {a.advice}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 5. Temperature, load, and 3-phase load (L1, L2, L3) history */}
      {(["cell", "inverter", "load", "inverter-load"] as const).map(source => (
        <HistoryPanel key={source} label={{cell: "Battery Cell Temperature History", inverter: "Inverter Temperature History", load: "Total Load History", "inverter-load": "Inverter Bypass Load History"}[source]}>
        <BmsTempHistoryChart
          source={source}
          plantName={selectedPlant === "All" ? "All Plants" : selectedPlant}
          inverterSn={selectedSn !== "All" ? filteredRecords[0]?.inverterSn : selectedInverter !== "All" ? selectedInverter : undefined}
          batterySn={selectedSn !== "All" ? selectedSn : undefined}
          batteries={availableBatteryPacks}
          availableInverters={availableInverters}
          loadPlants={source === "load" ? loadPlants : undefined}
          globalDateFrom={globalFrom}
          globalDateTo={globalTo}
          globalGranularity={globalGranularity}
          hideFilters={true}
        />
        </HistoryPanel>
      ))}

      {/* 5b. Inverter AC Voltage Chart (L1 / L2 / L3) */}
      <HistoryPanel label="Inverter AC Voltage History"><InverterPhaseMetricChart
        type="voltage"
        sharedInverters={selectedPlant === "Menu Karachi Office" ? MENU_KARACHI_AC_INVERTERS : undefined}
        availableInverters={availableInverters.length ? availableInverters : undefined}
        plantName={selectedPlant}
        defaultInverterSn={phaseInverter ?? ""}
        globalDateFrom={globalFrom}
        globalDateTo={globalTo}
        globalGranularity={globalGranularity}
        hideFilters={true}
      /></HistoryPanel>

      {/* 5c. Inverter AC Current Chart (L1 / L2 / L3) */}
      <HistoryPanel label="Inverter AC Current History"><InverterPhaseMetricChart
        type="current"
        sharedInverters={selectedPlant === "Menu Karachi Office" ? MENU_KARACHI_AC_INVERTERS : undefined}
        availableInverters={availableInverters.length ? availableInverters : undefined}
        plantName={selectedPlant}
        defaultInverterSn={phaseInverter ?? ""}
        globalDateFrom={globalFrom}
        globalDateTo={globalTo}
        globalGranularity={globalGranularity}
        hideFilters={true}
      /></HistoryPanel>

      {/* 5d. Dual Inverter 6-Parameter Comparison Chart (only for Menu Karachi Office) */}
      {selectedPlant === "Menu Karachi Office" && (
        <HistoryPanel label="Inverter AC Comparison"><InverterAcComparisonChart
          plantName="Menu Karachi Office"
          inverter1={{ sn: "1053050258180057", label: "Menu Karachi INV1 (Master)" }}
          inverter2={{ sn: "1053050258140015", label: "Menu Karachi INV2 (Slave)" }}
          globalDateFrom={globalFrom}
          globalDateTo={globalTo}
          globalGranularity={globalGranularity}
          hideFilters={true}
        /></HistoryPanel>
      )}

      {/* 6. Battery Technical Specification Table */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 p-4">
          <div>
            <h3 className="text-sm font-bold text-slate-800">
              Battery Technical Specification Table
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Identified first by Plant Name, then by Connected Inverter, then by Battery Pack Rack.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-bold px-2.5 py-1 bg-slate-100 rounded-full">
            Total {filteredRecords.length} Battery Units
          </span>
        </div>

        <div className="lg:overflow-x-auto">
          <table className="battery-spec-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50 text-slate-400 font-medium">
                <th className="py-3 px-4">Plant Name</th>
                <th className="py-3 px-3">Connected Inverter</th>
                <th className="py-3 px-3">Battery Pack SN</th>
                <th className="py-3 px-3">Nominal Capacity</th>
                <th className="py-3 px-3">Estimated Charge</th>
                <th className="py-3 px-3">Estimated Discharge</th>
                <th className="py-3 px-3">SOC</th>
                <th className="py-3 px-3">Pack Voltage</th>
                <th className="py-3 px-3">Min / Max Cell V</th>
                <th className="py-3 px-3">Cell Delta</th>
                <th className="py-3 px-3">Min / Max Cell Temp</th>
                <th className="py-3 px-3">Cycles</th>
                <th className="py-3 px-3">SOH</th>
                <th className="py-3 px-4 text-center">Export / View</th>
              </tr>
            </thead>
            <tbody className="noc-motion-list divide-y divide-gray-100">
              {filteredRecords.map((row) => (
                <tr key={row.sn} className="hover:bg-slate-50/60 transition-colors">
                  <td data-label="Plant Name" className="py-3.5 px-4 font-bold text-slate-800">
                    {row.plantName}
                  </td>
                  <td data-label="Connected Inverter" className="py-3.5 px-3 font-semibold text-slate-600">
                    {INVERTER_LABELS[row.inverterSn || ""] || row.inverterSn || "N/A"}
                  </td>
                  <td data-label="Battery Pack SN" className="py-3.5 px-3 font-mono font-medium text-[#f37021]">
                    {row.sn}
                  </td>
                  <td data-label="Nominal Capacity" className="py-3.5 px-3 font-medium text-slate-600">
                    {row.nominalCapacity}
                  </td>
                  <td data-label="Estimated Charge" className="py-3.5 px-3 font-semibold text-emerald-600">
                    {row.dailyChargeKwh == null ? "—" : `${row.dailyChargeKwh.toFixed(2)} kWh`}
                  </td>
                  <td data-label="Estimated Discharge" className="py-3.5 px-3 font-semibold text-blue-600">
                    {row.dailyDischargeKwh == null ? "—" : `${row.dailyDischargeKwh.toFixed(2)} kWh`}
                  </td>
                  <td data-label="SOC" className="py-3.5 px-3 font-bold text-slate-900">
                    {row.socPct == null ? "—" : `${row.socPct}%`}
                  </td>
                  <td data-label="Pack Voltage" className="py-3.5 px-3 text-slate-600 font-medium">
                    {row.packVoltageV == null ? "—" : `${row.packVoltageV} V`}
                  </td>
                  <td data-label="Min / Max Cell V" className="py-3.5 px-3 text-slate-600">
                    {row.minCellV != null && row.maxCellV != null ? (
                      <>
                        <span className="font-mono text-blue-600">{row.minCellV}V</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="font-mono text-red-500">{row.maxCellV}V</span>
                        {(row.minCellLoc || row.maxCellLoc) && (
                          <div className="text-[10px] text-slate-400">{row.minCellLoc || "--"} ↔ {row.maxCellLoc || "--"}</div>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">--</span>
                    )}
                  </td>
                  <td data-label="Cell Delta" className="py-3.5 px-3 text-slate-600 font-medium">
                    {row.cellDeltaMv != null ? `${row.cellDeltaMv} mV` : "--"}
                  </td>
                  <td data-label="Min / Max Cell Temp" className="py-3.5 px-3 text-slate-600">
                    {row.minTempC != null && row.maxTempC != null ? (
                      <>
                        <span className="font-mono text-blue-600">{row.minTempC}°C</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="font-mono text-orange-500">{row.maxTempC}°C</span>
                        {(row.minTempLoc || row.maxTempLoc) && (
                          <div className="text-[10px] text-slate-400">{row.minTempLoc || "--"} ↔ {row.maxTempLoc || "--"}</div>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">--</span>
                    )}
                  </td>
                  <td data-label="Cycles" className="py-3.5 px-3 text-slate-600">
                    {row.cycles ?? "—"}
                  </td>
                  <td data-label="SOH" className="py-3.5 px-3 font-semibold text-emerald-600">
                    {row.sohPct == null ? "—" : `${row.sohPct}%`}
                  </td>
                  <td data-label="Export / View" className="py-3.5 px-4 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        title="Export 24h Excel for this pack"
                        onClick={() => handleExportSinglePack(row.sn)}
                        className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-md text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 active:scale-95 transition-all shadow-2xs flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export</span>
                      </button>
                      <button
                        onClick={() => {
                          setSelectedPlant(row.plantName);
                          setSelectedInverter(row.inverterSn || "All");
                          setSelectedSn(row.sn);
                          if (onSelectBattery) onSelectBattery(row.sn);
                        }}
                        className="px-2.5 py-1 bg-white border border-gray-200 rounded-md text-[11px] font-semibold text-slate-700 hover:text-[#f37021] hover:border-orange-300 active:scale-95 transition-all shadow-2xs"
                      >
                        Filter Pack
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>}</>}
    </div>
  );
}
