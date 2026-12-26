"use client";

import React, { useEffect, useState } from "react";
import { Settings, Download, Calendar, ShieldCheck, CheckCircle2, AlertCircle, FileText, Loader2, Building2, ThermometerSun, Activity, FileSpreadsheet, BatteryCharging, BellRing, Save, Mail, Smartphone } from "lucide-react";
import { exportToExcel } from "@/lib/excelExport";
import { exportPlantReportToPdf } from "@/lib/pdfReportExport";

interface PlantOption {
  id: string;
  name: string;
  capacityKwp: number;
  location: string;
}

type AlarmConfig = {
  enabled: boolean;
  generationThresholdKwh: string;
  chargeThresholdKwh: string;
  dischargeThresholdKwh: string;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  alarmTypes: string[];
};

const ALARM_TYPES = [
  { id: "low_generation", label: "Low daily generation" },
  { id: "low_charge", label: "Low daily battery charge" },
  { id: "low_discharge", label: "Low daily battery discharge" },
];

const AUTHORIZED_PLANTS: PlantOption[] = [
  { id: "1298491919450797504", name: "Menu Karachi Office", capacityKwp: 80.0, location: "Karachi, Pakistan" },
  { id: "1298491919450873747", name: "36 Chenab", capacityKwp: 25.155, location: "Lahore, Pakistan" },
  { id: "1298491919451014032", name: "Towfiq chinoy", capacityKwp: 29.67, location: "Karachi, Pakistan" },
  { id: "1298491919450958553", name: "OPL Residence", capacityKwp: 55.5, location: "Gharo, Pakistan" },
  { id: "1298491919450740581", name: "P2G 50KW", capacityKwp: 32.0, location: "Karachi, Pakistan" },
  { id: "1298491919450840394", name: "P2G 1ST 6kw", capacityKwp: 20.0, location: "Karachi, Pakistan" },
  { id: "1298491919450851319", name: "P2G 20kw", capacityKwp: 18.0, location: "Karachi, Pakistan" },
  { id: "1298491919450734544", name: "P2G 15KW", capacityKwp: 20.0, location: "Karachi, Pakistan" },
  { id: "1298491919451011621", name: "Najeeb omar", capacityKwp: 12.0, location: "Karachi, Pakistan" },
  { id: "1298491919450021639", name: "Adnan home", capacityKwp: 46.2, location: "Pakistan" },
];

export default function SolisSettingsPage() {
  const [selectedPlantId, setSelectedPlantId] = useState<string>("1298491919450797504");
  const [dateMode, setDateMode] = useState<"dayOne" | "custom">("dayOne");
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  });
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isExportingPlantExcel, setIsExportingPlantExcel] = useState<boolean>(false);
  const [isExportingTemp, setIsExportingTemp] = useState<boolean>(false);
  const [isExportingTempExcel, setIsExportingTempExcel] = useState<boolean>(false);
  const [isExportingBatteryTemp, setIsExportingBatteryTemp] = useState<boolean>(false);
  const [isExportingBatteryExcel, setIsExportingBatteryExcel] = useState<boolean>(false);
  const [isExportingForensic, setIsExportingForensic] = useState<boolean>(false);
  const [isExportingYesterdayBattery, setIsExportingYesterdayBattery] = useState<boolean>(false);
  const [isExportingYesterdayPlantExcel, setIsExportingYesterdayPlantExcel] = useState<boolean>(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [alarmConfigs, setAlarmConfigs] = useState<Record<string, AlarmConfig>>({});
  const [isLoadingAlarmSettings, setIsLoadingAlarmSettings] = useState(true);
  const [isSavingAlarmSettings, setIsSavingAlarmSettings] = useState(false);
  const [alarmSettingsStatus, setAlarmSettingsStatus] = useState<string | null>(null);

  const selectedPlant = AUTHORIZED_PLANTS.find((p) => p.id === selectedPlantId) || AUTHORIZED_PLANTS[0];
  const currentAlarmConfig = alarmConfigs[selectedPlantId] || { enabled: false, generationThresholdKwh: "", chargeThresholdKwh: "", dischargeThresholdKwh: "", emailEnabled: true, inAppEnabled: true, alarmTypes: [] };

  useEffect(() => {
    fetch("/api/noc/settings")
      .then((response) => response.json())
      .then((data) => {
        if (!data.success) throw new Error(data.error || "Unable to load alarm settings");
        const next: Record<string, AlarmConfig> = {};
        for (const row of data.settings || []) next[row.station_id] = { enabled: row.enabled, generationThresholdKwh: row.generation_threshold_kwh == null ? "" : String(row.generation_threshold_kwh), chargeThresholdKwh: row.charge_threshold_kwh == null ? "" : String(row.charge_threshold_kwh), dischargeThresholdKwh: row.discharge_threshold_kwh == null ? "" : String(row.discharge_threshold_kwh), emailEnabled: row.email_enabled, inAppEnabled: row.in_app_enabled, alarmTypes: Array.isArray(row.alarm_types) ? row.alarm_types : [] };
        setAlarmConfigs(next);
      })
      .catch((error) => setAlarmSettingsStatus(error instanceof Error ? error.message : "Unable to load alarm settings"))
      .finally(() => setIsLoadingAlarmSettings(false));
  }, []);

  const updateAlarmConfig = (patch: Partial<AlarmConfig>) => setAlarmConfigs((previous) => ({ ...previous, [selectedPlantId]: { ...currentAlarmConfig, ...patch } }));
  const saveAlarmConfig = async () => {
    setIsSavingAlarmSettings(true); setAlarmSettingsStatus(null);
    try {
      const response = await fetch("/api/noc/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stationId: selectedPlantId, ...currentAlarmConfig }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Unable to save alarm settings");
      setAlarmSettingsStatus("Alarm settings saved. Email recipient: mes@power2go.energy");
    } catch (error) { setAlarmSettingsStatus(error instanceof Error ? error.message : "Unable to save alarm settings"); }
    finally { setIsSavingAlarmSettings(false); }
  };

  const dateQuerySuffix =
    dateMode === "custom" && startDate && endDate
      ? `&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`
      : "";

  const handleExportYesterdayBatteryReport = async () => {
    setIsExportingYesterdayBattery(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      const yesterdayDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);

      const response = await fetch(`/api/reports?type=plant&period=day&date=${yesterdayDate}`);
      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to fetch yesterday's plant report`);
      }

      const data = await response.json();
      exportPlantReportToPdf({
        period: "Day",
        reportDate: yesterdayDate,
        selectedStationName: "All Plants",
        rows: data.rows || [],
      });

      setExportSuccess(`Successfully downloaded Yesterday's Plant Report (${yesterdayDate})!`);
    } catch (err: any) {
      console.error("Yesterday battery report export error:", err);
      setExportError(err.message || "Failed to download yesterday's battery report.");
    } finally {
      setIsExportingYesterdayBattery(false);
    }
  };

  const handleExportYesterdayPlantExcel = async () => {
    setIsExportingYesterdayPlantExcel(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      const yesterdayDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);
      const response = await fetch(`/api/reports?type=plant&period=day&date=${yesterdayDate}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to fetch yesterday's plant report`);
      }

      const data = await response.json();
      if (!data.success || !Array.isArray(data.rows)) {
        throw new Error(data.error || "Yesterday's plant report data is unavailable.");
      }

      const excelRows = data.rows.map((row: {
        id: string;
        name: string;
        capacityKwp: number;
        yieldKwh: number;
        chargeKwh: number;
        dischargeKwh: number;
        consumptionKwh: number;
        gridSoldKwh: number;
        gridPurchasedKwh: number;
        selfConsumptionPct: number;
        specificYieldH: number;
      }) => ({
        "Report Date": yesterdayDate,
        "Plant ID": row.id,
        "Plant Name": row.name,
        "Capacity (kWp)": row.capacityKwp,
        "Solar PV Yield (kWh)": row.yieldKwh,
        "Battery Charge (kWh)": row.chargeKwh,
        "Battery Discharge (kWh)": row.dischargeKwh,
        "Consumption (kWh)": row.consumptionKwh,
        "Grid Export (kWh)": row.gridSoldKwh,
        "Grid Purchased (kWh)": row.gridPurchasedKwh,
        "Self-Consumption (%)": `${row.selfConsumptionPct}%`,
        "Specific Yield (h)": row.specificYieldH,
      }));

      exportToExcel(
        [{ sheetName: "Yesterday Plant Report", data: excelRows }],
        `P2G_CLOUD_Plant_Report_Day_${yesterdayDate}`
      );
      setExportSuccess(`Successfully downloaded Yesterday's Plant Report Excel (${yesterdayDate})!`);
    } catch (err: unknown) {
      console.error("Yesterday plant Excel export error:", err);
      setExportError(err instanceof Error ? err.message : "Failed to download yesterday's plant Excel report.");
    } finally {
      setIsExportingYesterdayPlantExcel(false);
    }
  };

  const handleExportDayOneReport = async () => {
    setIsExporting(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-day-one?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export report`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `P2G_${selectedPlant.name.replace(/\s+/g, "_")}_DayOne_Report.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported compulsory Day-One report for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Export error:", err);
      setExportError(err.message || "Failed to download day-one report.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPlantHistoryExcel = async () => {
    setIsExportingPlantExcel(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(
        `/api/reports/export-plant-history-excel?plantId=${encodeURIComponent(selectedPlantId)}&plantName=${encodeURIComponent(selectedPlant.name)}${dateQuerySuffix}`
      );

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export Excel report`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `P2G_${selectedPlant.name.replace(/\s+/g, "_")}_DayOne_Energy_Report.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported Day-One Energy Excel (PV, Import, Export, Consumption, Charge, Discharge) for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Plant Excel export error:", err);
      setExportError(err.message || "Failed to download Day-One Energy Excel report.");
    } finally {
      setIsExportingPlantExcel(false);
    }
  };

  const handleExportTemperatureReport = async () => {
    setIsExportingTemp(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-temperature?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export temperature report`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedPlant.name.replace(/\s+/g, "_")}_Temperature_History_Report.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported full Temperature History & Graph for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Temperature export error:", err);
      setExportError(err.message || "Failed to download temperature report.");
    } finally {
      setIsExportingTemp(false);
    }
  };

  const handleExportTemperatureExcel = async () => {
    setIsExportingTempExcel(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-temperature-excel?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export temperature Excel`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedPlant.name.replace(/\s+/g, "_")}_Temperature_History_Report.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported Temperature Data Excel (.xlsx) for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Temperature Excel export error:", err);
      setExportError(err.message || "Failed to download temperature Excel file.");
    } finally {
      setIsExportingTempExcel(false);
    }
  };

  const handleExportBatteryTemperatureReport = async () => {
    setIsExportingBatteryTemp(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-battery-temperature?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export battery temperature report`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedPlant.name.replace(/\s+/g, "_")}_Battery_Temperature_Report.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported Battery Temperature Report (PDF) for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Battery temperature export error:", err);
      setExportError(err.message || "Failed to download battery temperature report.");
    } finally {
      setIsExportingBatteryTemp(false);
    }
  };

  const handleExportBatteryTemperatureExcel = async () => {
    setIsExportingBatteryExcel(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-battery-temperature-excel?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export battery temperature Excel`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedPlant.name.replace(/\s+/g, "_")}_Battery_Temperature_Report.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported Battery Temperature Matrix (Excel) for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Battery temperature Excel export error:", err);
      setExportError(err.message || "Failed to download battery temperature Excel file.");
    } finally {
      setIsExportingBatteryExcel(false);
    }
  };

  const handleExportForensicAuditReport = async () => {
    setIsExportingForensic(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const response = await fetch(`/api/reports/export-forensic-audit?plantId=${encodeURIComponent(selectedPlantId)}${dateQuerySuffix}`);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${response.status}: Failed to export forensic audit report`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedPlant.name.replace(/\s+/g, "_")}_Plant_Technical_And_Cell_Forensic_Audit.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      setExportSuccess(`Successfully exported Technical & Cell Forensic Audit for ${selectedPlant.name}!`);
    } catch (err: any) {
      console.error("Forensic audit export error:", err);
      setExportError(err.message || "Failed to download forensic audit report.");
    } finally {
      setIsExportingForensic(false);
    }
  };

  return (
    <div className="noc-screen p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-sm">
            <Settings className="w-5 h-5" />
          </div>
          <div className="min-w-0 pt-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-lg font-bold leading-tight text-slate-800 sm:text-xl">System Settings &amp; Fleet Administration</h1>
              <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500">P2G-NOC v2026.12.10.4</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">Configure P2G-Cloud parameters and export lifetime plant audits</p>
          </div>
        </div>
        <div className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
          <ShieldCheck className="w-4 h-4" />
          <span>Fleet Admin Authorized</span>
        </div>
      </div>

      {/* Alarm Configuration */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/50 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2 text-slate-800 font-semibold text-sm"><BellRing className="w-4 h-4 text-emerald-600" /><span>Plant Alarm Configuration</span></div>
          <span className="break-all text-[11px] font-medium text-slate-500">Email: mes@power2go.energy</span>
        </div>
        <div className="space-y-5 p-4 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Plant</label>
              <select value={selectedPlantId} onChange={(e) => setSelectedPlantId(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20">
                {AUTHORIZED_PLANTS.map((plant) => <option key={plant.id} value={plant.id}>{plant.name}</option>)}
              </select>
            </div>
            <div className="flex min-h-[3.25rem] items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">Alarm monitoring</div>
                <div className="text-[11px] text-slate-500">Enable or disable all alarms for this plant</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Alarm monitoring"
                aria-checked={currentAlarmConfig.enabled}
                onClick={() => updateAlarmConfig({ enabled: !currentAlarmConfig.enabled })}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 ${currentAlarmConfig.enabled ? "bg-emerald-600" : "bg-slate-300"}`}
              >
                <span className={`pointer-events-none absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${currentAlarmConfig.enabled ? "translate-x-5" : "translate-x-0"}`} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-3 rounded-xl border border-slate-200 p-3">
              <label className="block"><span className="block text-xs font-bold text-slate-700">PV generation below</span><span className="mt-1 flex items-center gap-2"><input type="number" min="0" step="0.1" placeholder="e.g. 200" value={currentAlarmConfig.generationThresholdKwh} onChange={(e) => updateAlarmConfig({ generationThresholdKwh: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" /><span className="text-xs text-slate-500">kWh</span></span></label>
              <label className="block"><span className="block text-xs font-bold text-slate-700">Battery charge below</span><span className="mt-1 flex items-center gap-2"><input type="number" min="0" step="0.1" placeholder="e.g. 20" value={currentAlarmConfig.chargeThresholdKwh} onChange={(e) => updateAlarmConfig({ chargeThresholdKwh: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" /><span className="text-xs text-slate-500">kWh</span></span></label>
              <label className="block"><span className="block text-xs font-bold text-slate-700">Battery discharge below</span><span className="mt-1 flex items-center gap-2"><input type="number" min="0" step="0.1" placeholder="e.g. 20" value={currentAlarmConfig.dischargeThresholdKwh} onChange={(e) => updateAlarmConfig({ dischargeThresholdKwh: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" /><span className="text-xs text-slate-500">kWh</span></span></label>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 text-xs font-bold text-slate-700">Delivery channels</div>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={currentAlarmConfig.emailEnabled} onChange={(e) => updateAlarmConfig({ emailEnabled: e.target.checked })} className="accent-emerald-600" /><Mail className="h-3.5 w-3.5 text-slate-400" />Email</label>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={currentAlarmConfig.inAppEnabled} onChange={(e) => updateAlarmConfig({ inAppEnabled: e.target.checked })} className="accent-emerald-600" /><Smartphone className="h-3.5 w-3.5 text-slate-400" />In-app</label>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 text-xs font-bold text-slate-700">Alarm types</div>
              {ALARM_TYPES.map((type) => <label key={type.id} className="flex min-h-8 cursor-pointer items-center gap-2 text-[11px] text-slate-600"><input type="checkbox" checked={currentAlarmConfig.alarmTypes.includes(type.id)} onChange={(e) => updateAlarmConfig({ alarmTypes: e.target.checked ? [...currentAlarmConfig.alarmTypes, type.id] : currentAlarmConfig.alarmTypes.filter((id) => id !== type.id) })} className="accent-emerald-600" />{type.label}</label>)}
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p aria-live="polite" className="text-[11px] text-slate-500">{isLoadingAlarmSettings ? "Loading saved settings…" : alarmSettingsStatus || "Settings apply to this plant only."}</p>
            <button type="button" onClick={saveAlarmConfig} disabled={isSavingAlarmSettings || isLoadingAlarmSettings} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"><Save className="h-3.5 w-3.5" />{isSavingAlarmSettings ? "Saving…" : "Save alarm settings"}</button>
          </div>
        </div>
      </section>

      {/* Main Export Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-800 font-semibold text-sm">
            <FileText className="w-4 h-4 text-emerald-600" />
            <span>Compulsory Plant Day-One Audit Export</span>
          </div>
          <span className="text-[11px] font-medium px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-md">
            Compulsory: Day One to Present
          </span>
        </div>

        <div className="p-6 space-y-6">
          <p className="text-xs text-slate-600 leading-relaxed">
            Select an authorized plant to generate and download a comprehensive, full-history PDF report.
            By engineering policy, this report is <strong>compulsorily exported from Day One</strong> (the first certified commissioning date) up to today without data truncation.
          </p>

          {/* Plant Selector */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Target Plant for Report Export
              </label>
              <div className="relative">
                <select
                  value={selectedPlantId}
                  onChange={(e) => setSelectedPlantId(e.target.value)}
                  className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all cursor-pointer"
                >
                  {AUTHORIZED_PLANTS.map((plant) => (
                    <option key={plant.id} value={plant.id}>
                      {plant.name} ({plant.capacityKwp} kWp • {plant.location})
                    </option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-slate-400">
                  <Building2 className="w-4 h-4" />
                </div>
              </div>
            </div>

            {/* Selected Plant Info Card */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-center text-xs space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Selected Plant:</span>
                <span className="font-bold text-slate-800">{selectedPlant.name}</span>
              </div>
              <div className="flex items-center justify-between text-slate-500">
                <span>Capacity / Location:</span>
                <span className="font-medium text-slate-700">{selectedPlant.capacityKwp} kWp • {selectedPlant.location}</span>
              </div>
              <div className="flex items-center justify-between text-slate-500">
                <span>Export Horizon:</span>
                <span className="font-semibold text-emerald-600 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {dateMode === "custom" ? `${startDate} → ${endDate}` : "Compulsory From Day One"}
                </span>
              </div>
            </div>
          </div>

          {/* Date Range Filter (Day One vs Custom Date) */}
          <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs font-bold text-slate-800">Report Date Range</div>
                <div className="text-[11px] text-slate-500">Applies to all PDF &amp; Excel exports below</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center bg-white p-1 rounded-lg border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setDateMode("dayOne")}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                    dateMode === "dayOne"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  From Day One
                </button>
                <button
                  type="button"
                  onClick={() => setDateMode("custom")}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                    dateMode === "custom"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Custom Date
                </button>
              </div>

              {dateMode === "custom" && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs">
                    <span className="text-slate-400 font-medium">From:</span>
                    <input
                      type="date"
                      aria-label="From Date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="bg-transparent outline-none text-slate-800 font-semibold cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs">
                    <span className="text-slate-400 font-medium">To:</span>
                    <input
                      type="date"
                      aria-label="To Date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="bg-transparent outline-none text-slate-800 font-semibold cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Status feedback alerts */}
          {exportSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-xs text-emerald-800 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>{exportSuccess}</span>
            </div>
          )}

          {exportError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-800 font-medium">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="pt-2 flex flex-col sm:flex-row flex-wrap items-center gap-3">
            <button
              onClick={handleExportDayOneReport}
              disabled={isExporting || isExportingTemp || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all ${
                isExporting
                  ? "bg-emerald-400 text-white cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white shadow-emerald-600/20"
              }`}
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Compiling Day-One Audit...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Export Report (From Day One)</span>
                </>
              )}
            </button>

            <button
              onClick={handleExportPlantHistoryExcel}
              disabled={isExporting || isExportingPlantExcel || isExportingTemp || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingPlantExcel
                  ? "bg-emerald-100 text-emerald-700 border-emerald-300 cursor-not-allowed"
                  : "bg-white hover:bg-emerald-50 active:scale-98 text-emerald-700 border-emerald-300 shadow-emerald-500/10"
              }`}
            >
              {isExportingPlantExcel ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>Generating Day-One Excel...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Export Day-One Energy Excel</span>
                </>
              )}
            </button>

            {/* Inverter Temperature Reports */}
            <button
              onClick={handleExportTemperatureReport}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingTemp
                  ? "bg-amber-100 text-amber-700 border-amber-300 cursor-not-allowed"
                  : "bg-white hover:bg-amber-50 active:scale-98 text-amber-700 border-amber-300 shadow-amber-500/10"
              }`}
            >
              {isExportingTemp ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                  <span>Generating Temp Audit & Chart...</span>
                </>
              ) : (
                <>
                  <ThermometerSun className="w-4 h-4 text-amber-600" />
                  <span>Inverter Temperature Report (PDF)</span>
                </>
              )}
            </button>

            <button
              onClick={handleExportTemperatureExcel}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingTempExcel
                  ? "bg-teal-100 text-teal-700 border-teal-300 cursor-not-allowed"
                  : "bg-white hover:bg-teal-50 active:scale-98 text-teal-700 border-teal-300 shadow-teal-500/10"
              }`}
            >
              {isExportingTempExcel ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                  <span>Exporting Excel...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4 text-teal-600" />
                  <span>Inverter Temperature Report (Excel)</span>
                </>
              )}
            </button>

            {/* Battery Temperature Reports */}
            <button
              onClick={handleExportBatteryTemperatureReport}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingBatteryTemp
                  ? "bg-purple-100 text-purple-700 border-purple-300 cursor-not-allowed"
                  : "bg-white hover:bg-purple-50 active:scale-98 text-purple-700 border-purple-300 shadow-purple-500/10"
              }`}
            >
              {isExportingBatteryTemp ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
                  <span>Compiling Battery Thermals...</span>
                </>
              ) : (
                <>
                  <BatteryCharging className="w-4 h-4 text-purple-600" />
                  <span>Battery Temperature Report (PDF)</span>
                </>
              )}
            </button>

            <button
              onClick={handleExportBatteryTemperatureExcel}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingBatteryExcel
                  ? "bg-violet-100 text-violet-700 border-violet-300 cursor-not-allowed"
                  : "bg-white hover:bg-violet-50 active:scale-98 text-violet-700 border-violet-300 shadow-violet-500/10"
              }`}
            >
              {isExportingBatteryExcel ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                  <span>Exporting Battery Excel...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4 text-violet-600" />
                  <span>Battery Temperature Report (Excel)</span>
                </>
              )}
            </button>

            {/* Full Technical & Forensic Audit */}
            <button
              onClick={handleExportForensicAuditReport}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingForensic
                  ? "bg-blue-100 text-blue-700 border-blue-300 cursor-not-allowed"
                  : "bg-white hover:bg-blue-50 active:scale-98 text-blue-700 border-blue-300 shadow-blue-500/10"
              }`}
            >
              {isExportingForensic ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>Compiling Technical & Cell Audit...</span>
                </>
              ) : (
                <>
                  <Activity className="w-4 h-4 text-blue-600" />
                  <span>Export Technical & Cell Forensic Audit</span>
                </>
              )}
            </button>

            {/* Yesterday's Battery Report (PDF) */}
            <button
              onClick={handleExportYesterdayBatteryReport}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic || isExportingYesterdayBattery || isExportingYesterdayPlantExcel}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingYesterdayBattery
                  ? "bg-emerald-100 text-emerald-700 border-emerald-300 cursor-not-allowed"
                  : "bg-white hover:bg-emerald-50 active:scale-98 text-emerald-700 border-emerald-300 shadow-emerald-500/10"
              }`}
            >
              {isExportingYesterdayBattery ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>Generating Yesterday&apos;s Report...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>Yesterday&apos;s Plant Report (PDF)</span>
                </>
              )}
            </button>

            <button
              onClick={handleExportYesterdayPlantExcel}
              disabled={isExporting || isExportingTemp || isExportingTempExcel || isExportingBatteryTemp || isExportingBatteryExcel || isExportingForensic || isExportingYesterdayBattery || isExportingYesterdayPlantExcel}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm border transition-all ${
                isExportingYesterdayPlantExcel
                  ? "bg-emerald-100 text-emerald-700 border-emerald-300 cursor-not-allowed"
                  : "bg-white hover:bg-emerald-50 active:scale-98 text-emerald-700 border-emerald-300 shadow-emerald-500/10"
              }`}
            >
              {isExportingYesterdayPlantExcel ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>Generating Yesterday&apos;s Excel...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Yesterday&apos;s Plant Report (Excel)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
