"use client";

import SolisRecordedDeviceDetails from "./SolisRecordedDeviceDetails";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import Image from "next/image";
import {
  RotateCcw,
  Search,
  Filter,
  ChevronDown,
  ArrowUpDown,
  Download,
  ExternalLink,
} from "lucide-react";

export interface DeviceInverterItem {
  status: "Online" | "Offline" | "Warning" | "Alarm";
  name: string;
  sn: string;
  ratedPowerKw: number;
  powerKw: number;
  dailyYieldKwh: number;
  totalYieldMwh: number;
  plantName: string;
  plantId: string;
  warrantyExpiry: string;
  updateTime: string;
  commissioningDate: string;
}

export interface DeviceBatteryItem {
  status: "Online" | "Offline";
  name: string;
  sn: string;
  model: string;
  capacityKwh: number;
  socPercent: number;
  powerKw: number;
  voltageV: number;
  temperatureC: number;
  plantName: string;
  plantId: string;
  warrantyExpiry: string;
}

export interface DeviceDataloggerItem {
  status: "Online" | "Offline";
  name: string;
  sn: string;
  model: string;
  signalStrength: string;
  plantName: string;
  plantId: string;
  updateTime: string;
}

export interface DeviceMeterItem {
  status: "Online" | "Offline";
  name: string;
  sn: string;
  model: string;
  dailyImportKwh: number;
  dailyExportKwh: number;
  powerKw: number;
  voltageV: number;
  currentA: number;
  plantName: string;
  plantId: string;
  updateTime: string;
}

interface SolisDeviceOverviewPageProps {
  onSelectPlant?: (plantId: string) => void;
  onSelectPlantByName?: (plantName: string) => void;
  onSelectInverter?: (sn: string) => void;
  onSelectBattery?: (sn: string) => void;
  onSelectMeter?: (sn: string) => void;
  initialTab?: DeviceCategoryTab;
  initialSn?: string;
  initialDetailMode?: "inverter" | "battery" | "meter" | "datalogger" | null;
  onBackFromPlantDevice?: () => void;
  sourcePlant?: { id: string; name: string };
  plants?: readonly { id: string; name: string }[];
}

type DeviceCategoryTab =
  | "Inverter"
  | "Battery"
  | "Datalogger"
  | "EPM"
  | "Grid Cabinet"
  | "Weather Station"
  | "Meter";

function relativeUpdateTime(value: string) {
  const match = value.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})/);
  if (!match) return value || "—";
  const updated = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]), Number(match[4]), Number(match[5]));
  const minutes = Math.max(1, Math.round((Date.now() - updated.getTime()) / 60000));
  return minutes < 60 ? `${minutes} mins ago` : `${Math.round(minutes / 60)} hrs ago`;
}

// Exact inverters from SolisCloud reference UI (media_1795195322999_3fbd10a1.jpg)
const INITIAL_INVERTERS: DeviceInverterItem[] = [
  {
    status: "Online", name: "Inverter", sn: "1053050256160016", ratedPowerKw: 50,
    powerKw: 0, dailyYieldKwh: 0, totalYieldMwh: 0, plantName: "Adnan home",
    plantId: "1298491919450021639", warrantyExpiry: "—", updateTime: "—", commissioningDate: "—",
  },
  {
    status: "Online",
    name: "Inverter",
    sn: "1053050259280019",
    ratedPowerKw: 30,
    powerKw: 0,
    dailyYieldKwh: 97.6,
    totalYieldMwh: 3.839,
    plantName: "36 Chenab",
    plantId: "1298491919450873747",
    warrantyExpiry: "01/09/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "01/09/2023 12:00:00",
  },
  {
    status: "Online",
    name: "OPL Residence",
    sn: "1053050258110159",
    ratedPowerKw: 50,
    powerKw: 0,
    dailyYieldKwh: 235.4,
    totalYieldMwh: 7.542,
    plantName: "OPL Residence",
    plantId: "1298491919450958553",
    warrantyExpiry: "09/09/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "09/09/2023 12:00:00",
  },
  {
    status: "Online",
    name: "Inverter",
    sn: "1053050258180057",
    ratedPowerKw: 50,
    powerKw: 0,
    dailyYieldKwh: 242.3,
    totalYieldMwh: 25.492,
    plantName: "Menu Karachi Office",
    plantId: "1298491919450797504",
    warrantyExpiry: "15/06/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "15/06/2023 12:00:00",
  },
  {
    status: "Online",
    name: "Inverter",
    sn: "1053050258180112",
    ratedPowerKw: 50,
    powerKw: 0,
    dailyYieldKwh: 81.1,
    totalYieldMwh: 0.081,
    plantName: "Towfiq chinoy",
    plantId: "1298491919451014032",
    warrantyExpiry: "10/08/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "10/08/2023 12:00:00",
  },
  {
    status: "Online",
    name: "Inverter",
    sn: "1053050258140015",
    ratedPowerKw: 50,
    powerKw: 0,
    dailyYieldKwh: 106.6,
    totalYieldMwh: 4.674,
    plantName: "Menu Karachi Office",
    plantId: "1298491919450797504",
    warrantyExpiry: "10/08/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "10/08/2023 12:00:00",
  },
  {
    status: "Online",
    name: "Inverter",
    sn: "1031731257050184",
    ratedPowerKw: 6,
    powerKw: 0,
    dailyYieldKwh: 0,
    totalYieldMwh: 0,
    plantName: "P2G 1ST 6KW",
    plantId: "1298491919451014035",
    warrantyExpiry: "04/12/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "04/12/2023 12:00:00",
  },
  {
    status: "Offline",
    name: "Inverter",
    sn: "1033161256090193",
    ratedPowerKw: 20,
    powerKw: 0,
    dailyYieldKwh: 0,
    totalYieldMwh: 0,
    plantName: "P2G 20kW",
    plantId: "1298491919450851319",
    warrantyExpiry: "31/12/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "31/12/2023 12:00:00",
  },
  {
    status: "Warning",
    name: "Inverter",
    sn: "1053050255210107",
    ratedPowerKw: 50,
    powerKw: 0,
    dailyYieldKwh: 109.5,
    totalYieldMwh: 9.336,
    plantName: "P2G 50KW",
    plantId: "1298491919450740581",
    warrantyExpiry: "23/11/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "23/11/2023 12:00:00",
  },
  {
    status: "Offline",
    name: "Solis 15kw",
    sn: "1033320253150969",
    ratedPowerKw: 15,
    powerKw: 0,
    dailyYieldKwh: 0,
    totalYieldMwh: 0,
    plantName: "P2G 15KW",
    plantId: "1298491919450734544",
    warrantyExpiry: "27/10/2028",
    updateTime: "20/11/2026 12:51:24 (UTC+05:00)",
    commissioningDate: "27/10/2023 12:00:00",
  },
];

// 11 Batteries matching SolisCloud telemetry (8 Online, 0 Alarm, 3 Offline)
const INITIAL_BATTERIES: DeviceBatteryItem[] = [
  {
    status: "Online",
    name: "Battery (Master)",
    sn: "1053050255210107BAT01",
    model: "BYD B-Box Pro 13.8",
    capacityKwh: 50,
    socPercent: 100,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 25,
    plantName: "P2G 50KW",
    plantId: "1298491919450873747",
    warrantyExpiry: "23/11/2033",
  },
  {
    status: "Online",
    name: "Battery (Slave 1)",
    sn: "1053050255210107BAT02",
    model: "BYD B-Box Pro 13.8",
    capacityKwh: 50,
    socPercent: 100,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 24,
    plantName: "P2G 50KW",
    plantId: "1298491919450873747",
    warrantyExpiry: "23/11/2033",
  },
  {
    status: "Online",
    name: "Battery Pack A",
    sn: "1053050258110159BAT01",
    model: "Solis HV Storage Pack",
    capacityKwh: 50,
    socPercent: 100,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 26,
    plantName: "OPL Residence",
    plantId: "1298491919451014034",
    warrantyExpiry: "09/09/2033",
  },
  {
    status: "Online",
    name: "Battery Pack B",
    sn: "1053050258110159BAT02",
    model: "Solis HV Storage Pack",
    capacityKwh: 50,
    socPercent: 100,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 25,
    plantName: "OPL Residence",
    plantId: "1298491919451014034",
    warrantyExpiry: "09/09/2033",
  },
  {
    status: "Online",
    name: "Storage Battery",
    sn: "1053050258180112BAT01",
    model: "Solis Lithium LFP",
    capacityKwh: 50,
    socPercent: 98,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 27,
    plantName: "Towfiq chinoy",
    plantId: "1298491919451014030",
    warrantyExpiry: "10/08/2033",
  },
  {
    status: "Online",
    name: "Battery Tower 1",
    sn: "1053050258180057BAT01",
    model: "Solis Lithium LFP",
    capacityKwh: 50,
    socPercent: 95,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 28,
    plantName: "Menu Karachi Office",
    plantId: "1298491919451014033",
    warrantyExpiry: "15/06/2033",
  },
  {
    status: "Online",
    name: "Battery Tower 2",
    sn: "1053050258180057BAT02",
    model: "Solis Lithium LFP",
    capacityKwh: 50,
    socPercent: 95,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 27,
    plantName: "Menu Karachi Office",
    plantId: "1298491919451014033",
    warrantyExpiry: "15/06/2033",
  },
  {
    status: "Online",
    name: "Battery Bank",
    sn: "1053050259280019BAT01",
    model: "Solis High Voltage LFP",
    capacityKwh: 30,
    socPercent: 100,
    powerKw: 0,
    voltageV: 51.2,
    temperatureC: 23,
    plantName: "36 Chenab",
    plantId: "1298491919451014032",
    warrantyExpiry: "01/09/2033",
  },
  {
    status: "Offline",
    name: "Battery Reserve",
    sn: "1033161256090193BAT01",
    model: "Solis Lithium LFP",
    capacityKwh: 20,
    socPercent: 0,
    powerKw: 0,
    voltageV: 0,
    temperatureC: 0,
    plantName: "P2G 20kW",
    plantId: "1298491919451014036",
    warrantyExpiry: "31/12/2033",
  },
  {
    status: "Offline",
    name: "Battery Backup",
    sn: "1033320253150969BAT01",
    model: "Solis Lithium LFP",
    capacityKwh: 15,
    socPercent: 0,
    powerKw: 0,
    voltageV: 0,
    temperatureC: 0,
    plantName: "P2G 15KW",
    plantId: "1298491919451014037",
    warrantyExpiry: "27/10/2033",
  },
  {
    status: "Offline",
    name: "Battery Mini",
    sn: "1031731257050184BAT01",
    model: "Solis Lithium LFP",
    capacityKwh: 10,
    socPercent: 0,
    powerKw: 0,
    voltageV: 0,
    temperatureC: 0,
    plantName: "P2G 1ST 6KW",
    plantId: "1298491919451014035",
    warrantyExpiry: "04/12/2033",
  },
];

// 9 Dataloggers (7 Online, 2 Offline)
const INITIAL_DATALOGGERS: DeviceDataloggerItem[] = [
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12580709004122",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "98% (Strong)",
    plantName: "Towfiq chinoy",
    plantId: "1298491919451014030",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F022F8",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "94% (Strong)",
    plantName: "P2G 50KW",
    plantId: "1298491919450873747",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F02201",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "99% (Strong)",
    plantName: "OPL Residence",
    plantId: "1298491919451014034",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F02202",
    model: "Solis DLS-G (Cellular 4G)",
    signalStrength: "90% (Good)",
    plantName: "36 Chenab",
    plantId: "1298491919451014032",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F02203",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "95% (Strong)",
    plantName: "Menu Karachi Office",
    plantId: "1298491919451014033",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F02204",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "96% (Strong)",
    plantName: "Menu Karachi Office",
    plantId: "1298491919451014033",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Online",
    name: "Datalogger",
    sn: "7A12551308F02205",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "88% (Good)",
    plantName: "P2G 1ST 6KW",
    plantId: "1298491919451014035",
    updateTime: "20/11/2026 12:51:24",
  },
  {
    status: "Offline",
    name: "Datalogger",
    sn: "7A12551308F02206",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "0% (No Link)",
    plantName: "P2G 20kW",
    plantId: "1298491919451014036",
    updateTime: "19/11/2026 18:20:00",
  },
  {
    status: "Offline",
    name: "Datalogger",
    sn: "7A12551308F02207",
    model: "Solis DLS-W (Wi-Fi)",
    signalStrength: "0% (No Link)",
    plantName: "P2G 15KW",
    plantId: "1298491919451014037",
    updateTime: "18/11/2026 09:15:00",
  },
];

// Meters
const INITIAL_METERS: DeviceMeterItem[] = [
  {
    status: "Online",
    name: "Smart Meter",
    sn: "1053050258180112MTR01",
    model: "Acrel ACR10R-D16TE",
    dailyImportKwh: 28.72,
    dailyExportKwh: 0,
    powerKw: 0,
    voltageV: 236.3,
    currentA: 4.3,
    plantName: "Towfiq chinoy",
    plantId: "1298491919451014030",
    updateTime: "20/11/2026 13:31:36 (UTC+05:00)",
  },
  {
    status: "Online",
    name: "Bi-directional Meter",
    sn: "1053050255210107MTR01",
    model: "Acrel ACR10R-D16TE",
    dailyImportKwh: 45.1,
    dailyExportKwh: 12.4,
    powerKw: 0,
    voltageV: 235.1,
    currentA: 9.1,
    plantName: "P2G 50KW",
    plantId: "1298491919450873747",
    updateTime: "20/11/2026 13:31:36 (UTC+05:00)",
  },
  {
    status: "Online",
    name: "Feed-in Meter",
    sn: "1053050258110159MTR01",
    model: "Acrel ACR10R-D16TE",
    dailyImportKwh: 32.5,
    dailyExportKwh: 33.0,
    powerKw: 33.0,
    voltageV: 237.0,
    currentA: 5.6,
    plantName: "OPL Residence",
    plantId: "1298491919451014034",
    updateTime: "20/11/2026 13:31:36 (UTC+05:00)",
  },
];

export default function SolisDeviceOverviewPage({
  onSelectPlant,
  onSelectPlantByName,
  onSelectInverter,
  onSelectBattery,
  onSelectMeter,
  initialTab = "Inverter",
  initialSn = "",
  initialDetailMode = null,
  onBackFromPlantDevice,
  sourcePlant,
  plants = [],
}: SolisDeviceOverviewPageProps) {
  // Active detail view mode: null (shows table) | "inverter" | "battery" | "meter"
  const [detailMode, setDetailMode] = useState<"inverter" | "battery" | "meter" | "datalogger" | null>(initialDetailMode);
  const [activeSn, setActiveSn] = useState<string>(initialSn);

  // Subtab selection
  const [activeTab, setActiveTab] = useState<DeviceCategoryTab>(initialTab);
  const [isDeviceTypeOpen, setIsDeviceTypeOpen] = useState(false);

  // Status Filter: "Total" | "Online" | "Alarm" | "Offline"
  const [statusFilter, setStatusFilter] = useState<"Total" | "Online" | "Alarm" | "Offline">("Total");

  // Search and Filter form states
  const [searchSn, setSearchSn] = useState("");
  const [seriesFilter, setSeriesFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [isExpandedFilters, setIsExpandedFilters] = useState(false);

  // Sorting - default to natural order as in reference UI
  const [sortField, setSortField] = useState<string>("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [isSortOpen, setIsSortOpen] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;
  const [goToPage, setGoToPage] = useState("1");

  // Refresh animation state
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fleetInverters, setFleetInverters] = useState<DeviceInverterItem[]>([]);
  const [fleetBatteries, setFleetBatteries] = useState<DeviceBatteryItem[]>([]);
  const inverterCatalog = fleetInverters.length ? fleetInverters : INITIAL_INVERTERS;
  const batteryCatalog = fleetBatteries.length ? fleetBatteries : INITIAL_BATTERIES;

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/devices/fleet", { cache: "no-store", signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!data.success) return;
        setFleetInverters((data.inverters || []).map((row: any) => ({ status: "Online", name: row.inverter_model || "Inverter", sn: row.inverter_sn, ratedPowerKw: Number(row.installed_capacity_kw) || 0, powerKw: Number(row.solar_power_kw) || 0, dailyYieldKwh: Number(row.solar_yield_today_kwh) || 0, totalYieldMwh: 0, plantName: row.station_name || row.station_id, plantId: row.station_id, warrantyExpiry: "—", updateTime: row.updated_at || "—", commissioningDate: "—" })));
        setFleetBatteries((data.batteries || []).map((row: any) => ({ status: "Online", name: "Battery", sn: row.battery_sn, model: row.battery_type || "Battery", capacityKwh: Number(row.rated_kwh) || 0, socPercent: Number(row.soc_percent) || 0, powerKw: Number(row.bms_power_kw) || 0, voltageV: Number(row.battery_voltage) || 0, temperatureC: Number(row.avg_temp_c) || 0, plantName: row.station_name || row.station_id, plantId: row.station_id, warrantyExpiry: "—" })));
      }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const [deviceTelemetry, setDeviceTelemetry] = useState<{
    inverters: {sn: string; powerKw: number | null; recordedAt: string | null; model?: string | null; state?: string | null; alarmState?: string | null; dailyYieldKwh?: number | null; ratedPowerKw?: number | string | null}[];
    batteries: ({sn: string; recordedAt?: string | null} & Partial<Pick<DeviceBatteryItem, "powerKw" | "voltageV" | "temperatureC" | "socPercent">>)[];
  }>({inverters: [], batteries: []});
  const loadDeviceTelemetry = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const device of [...inverterCatalog, ...batteryCatalog]) params.append("sn", device.sn);
    try {
      const response = await fetch(`/api/devices/telemetry?${params}`, {cache: "no-store", signal});
      if (!response.ok) return;
      const data = await response.json();
      if (!signal?.aborted && data.success) setDeviceTelemetry(data);
    } catch (error) {
      if (!signal?.aborted) console.error("Error refreshing device telemetry:", error);
    }
  }, [inverterCatalog, batteryCatalog]);
  useEffect(() => {
    const controller = new AbortController();
    loadDeviceTelemetry(controller.signal);
    return () => controller.abort();
  }, [loadDeviceTelemetry]);
  useBackgroundRefresh(loadDeviceTelemetry, 30_000);

  const batteries = useMemo(() => batteryCatalog.map(battery => {
    const live = deviceTelemetry.batteries.find(row => row.sn === battery.sn);
    return live ? {
      ...battery,
      powerKw: live.powerKw ?? battery.powerKw,
      voltageV: live.voltageV ?? battery.voltageV,
      temperatureC: live.temperatureC ?? battery.temperatureC,
      socPercent: live.socPercent ?? battery.socPercent,
    } : battery;
  }), [batteryCatalog, deviceTelemetry.batteries]);

  const formatReading = (value: number | null | undefined, unit: string) =>
    value == null ? "—" : `${value} ${unit}`;
  const formatRecordedTime = (value: string | null | undefined) =>
    value ? new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi" }) : "—";

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadDeviceTelemetry();
    setIsRefreshing(false);
  };

  // Filtered inverters
  const filteredInverters = useMemo(() => {
    return inverterCatalog.map(inverter => {
      const live = deviceTelemetry.inverters.find(row => row.sn === inverter.sn);
      return live ? {
        ...inverter,
        powerKw: live.powerKw ?? inverter.powerKw,
        name: live.model || inverter.name,
        ratedPowerKw: live.ratedPowerKw != null && live.ratedPowerKw !== "" ? Number(live.ratedPowerKw) : inverter.ratedPowerKw,
        dailyYieldKwh: live.dailyYieldKwh ?? inverter.dailyYieldKwh,
        status: (() => {
          const alarm = String(live.alarmState ?? "").toLowerCase();
          const hasAlarm = ["1", "2", "alarm", "active", "fault", "warning"].includes(alarm);
          if (hasAlarm) return "Alarm" as const;
          if (live.recordedAt) return "Online" as const;
          return "Unavailable" as const;
        })(),
        updateTime: live.recordedAt ? new Date(live.recordedAt).toLocaleString("en-GB", {timeZone: "Asia/Karachi"}) : inverter.updateTime,
      } : inverter;
    }).filter((inv) => {
      if (statusFilter !== "Total") {
        const normalized = inv.status === "Alarm" || inv.status === "Warning" ? "Alarm" : inv.status === "Online" ? "Online" : "Offline";
        if (normalized !== statusFilter) return false;
      }

      // Search SN
      if (searchSn.trim()) {
        const q = searchSn.toLowerCase().trim();
        const matchesSn = inv.sn.toLowerCase().includes(q);
        const matchesPlant = inv.plantName.toLowerCase().includes(q);
        if (!matchesSn && !matchesPlant) return false;
      }

      // Series filter
      if (seriesFilter.trim()) {
        const s = seriesFilter.toLowerCase().trim();
        if (!inv.name.toLowerCase().includes(s)) return false;
      }

      // Model filter
      if (modelFilter.trim()) {
        const m = modelFilter.toLowerCase().trim();
        const matchModel = inv.name.toLowerCase().includes(m);
        if (!matchModel) return false;
      }

      return true;
    }).sort((a, b) => {
      let aVal = (a as any)[sortField];
      let bVal = (b as any)[sortField];
      if (typeof aVal === "string") {
        return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      aVal = Number(aVal) || 0;
      bVal = Number(bVal) || 0;
      return sortDir === "asc" ? aVal - bVal : bVal - aVal;
    });
  }, [statusFilter, searchSn, seriesFilter, modelFilter, sortField, sortDir, deviceTelemetry.inverters]);

  // Export CSV
  const handleExportCSV = () => {
    const headers = ["Device SN", "Plant", "Power (kW)", "SOC (%)", "Voltage (V)", "Temperature (°C)", "Recorded At"];
    const directory = activeTab === "Inverter" ? filteredInverters : activeTab === "Battery" ? batteries
      : activeTab === "Meter" ? INITIAL_METERS : INITIAL_DATALOGGERS;
    const rows = directory.map(device => {
      const inv = activeTab === "Inverter" ? deviceTelemetry.inverters.find(row => row.sn === device.sn) : undefined;
      const bat = activeTab === "Battery" ? deviceTelemetry.batteries.find(row => row.sn === device.sn) : undefined;
      return [device.sn, device.plantName, inv?.powerKw ?? bat?.powerKw, bat?.socPercent,
        bat?.voltageV, bat?.temperatureC, inv?.recordedAt].map(value => String(value ?? ""));
    });

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map(e => e.map(x => `"${x}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `solis_${activeTab.toLowerCase()}_overview.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const backToDevices = onBackFromPlantDevice ?? (() => setDetailMode(null));
  if (detailMode) {
    const directory = detailMode === "battery" ? batteryCatalog
      : detailMode === "inverter" ? inverterCatalog
      : detailMode === "meter" ? INITIAL_METERS : INITIAL_DATALOGGERS;
    const entry = directory.find(device => device.sn === activeSn);
    const plant = sourcePlant ?? plants.find(item =>
      item.name.trim().toLowerCase() === entry?.plantName.trim().toLowerCase());
    if (plant && (detailMode === "battery" || detailMode === "inverter")) {
      return <SolisRecordedDeviceDetails key={detailMode + ":" + plant.id + ":" + activeSn}
        stationId={plant.id} plantId={plant.id} plantName={plant.name}
        serial={activeSn} kind={detailMode}
        image={detailMode === "battery" ? "/images/solis_battery_card.jpg" : "/images/solis_inverter_card.jpg"}
        onBack={backToDevices} />;
    }
    return (
      <section className="space-y-3 rounded-xl border bg-white p-5">
        <button type="button" onClick={backToDevices} className="text-sm font-semibold">← Devices</button>
        <h2 className="text-xl font-semibold capitalize">{detailMode} Details</h2>
        <p className="break-all text-sm">Serial number: {activeSn || "Unavailable"}</p>
        {plant && <p className="text-sm">{plant.name}</p>}
        <p className="text-sm text-slate-600">{plant ? "No recorded readings are available for this device type." : "No verified plant association is available for this serial."}</p>
      </section>
    );
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };
  const deviceStatusCounts = activeTab === "Inverter" ? { Total: 9, Online: 6, Alarm: 1, Offline: 2 } : activeTab === "Battery" ? { Total: 11, Online: 8, Alarm: 0, Offline: 3 } : activeTab === "Datalogger" ? { Total: 9, Online: 7, Alarm: 0, Offline: 2 } : activeTab === "Meter" ? { Total: 3, Online: 3, Alarm: 0, Offline: 0 } : { Total: 0, Online: 0, Alarm: 0, Offline: 0 };

  return (
    <div className="noc-screen space-y-3 lg:space-y-5 pt-[212px] animate-in fade-in duration-150 text-slate-800 lg:pt-0">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER: "Device Overview" Title & Refresh Button                   */}
      {/* ========================================================================= */}
      <div className="hidden lg:flex items-center gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Device Overview</h1>
        <button
          onClick={handleRefresh}
          className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          title="Refresh Device Overview"
        >
          <RotateCcw className={`w-4 h-4 ${isRefreshing ? "animate-spin text-[#10b981]" : ""}`} />
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 2. TOP SUMMARY CARDS (Inverter, Battery, Datalogger, EPM)                 */}
      {/* Exactly replicating media_1795195322999_3fbd10a1.jpg                     */}
      {/* ========================================================================= */}
      <div className="hidden">
        {/* Card 1: Inverter */}
        <div
          onClick={() => {
            setActiveTab("Inverter");
            setStatusFilter("Total");
          }}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 transition-all cursor-pointer shadow-[0_2px_12px_rgba(0,0,0,0.03)] hover:shadow-md hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
        >
          <div className="text-sm font-semibold text-slate-700 mb-3">Inverter</div>
          <div className="flex items-center justify-between">
            {/* Left stacked vertical stats */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">9</div>
                <div className="text-[11px] text-slate-400 font-medium">Total</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">6</div>
                <div className="text-[11px] text-slate-400 font-medium">Online</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">1</div>
                <div className="text-[11px] text-slate-400 font-medium">Alarm</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">2</div>
                <div className="text-[11px] text-slate-400 font-medium">Offline</div>
              </div>
            </div>

            {/* Right side Solis Inverter illustration */}
            <div className="relative w-16 h-20 sm:w-24 sm:h-32 flex-shrink-0 flex items-center justify-center">
              <Image
                src="/images/solis_inverter_card.jpg"
                alt="Solis Inverter"
                fill
                className="object-contain"
              />
            </div>
          </div>
        </div>

        {/* Card 2: Battery */}
        <div
          onClick={() => {
            setActiveTab("Battery");
            setStatusFilter("Total");
          }}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 transition-all cursor-pointer shadow-[0_2px_12px_rgba(0,0,0,0.03)] hover:shadow-md hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
        >
          <div className="text-sm font-semibold text-slate-700 mb-3">Battery</div>
          <div className="flex items-center justify-between">
            {/* Left stacked vertical stats */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">11</div>
                <div className="text-[11px] text-slate-400 font-medium">Total</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">8</div>
                <div className="text-[11px] text-slate-400 font-medium">Online</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">Alarm</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">3</div>
                <div className="text-[11px] text-slate-400 font-medium">Offline</div>
              </div>
            </div>

            {/* Right side Solis Battery illustration */}
            <div className="relative w-16 h-20 sm:w-24 sm:h-32 flex-shrink-0 flex items-center justify-center">
              <Image
                src="/images/solis_battery_card.jpg"
                alt="Solis Battery"
                fill
                className="object-contain"
              />
            </div>
          </div>
        </div>

        {/* Card 3: Datalogger */}
        <div
          onClick={() => {
            setActiveTab("Datalogger");
            setStatusFilter("Total");
          }}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 transition-all cursor-pointer shadow-[0_2px_12px_rgba(0,0,0,0.03)] hover:shadow-md hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
        >
          <div className="text-sm font-semibold text-slate-700 mb-3">Datalogger</div>
          <div className="flex items-center justify-between">
            {/* Left stacked vertical stats */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">9</div>
                <div className="text-[11px] text-slate-400 font-medium">Total</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">7</div>
                <div className="text-[11px] text-slate-400 font-medium">Online</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">2</div>
                <div className="text-[11px] text-slate-400 font-medium">Offline</div>
              </div>
              <div className="opacity-0 select-none">
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">None</div>
              </div>
            </div>

            {/* Right side Solis Datalogger illustration */}
            <div className="relative w-16 h-20 sm:w-24 sm:h-32 flex-shrink-0 flex items-center justify-center">
              <Image
                src="/images/solis_datalogger_card.jpg"
                alt="Solis Datalogger"
                fill
                className="object-contain"
              />
            </div>
          </div>
        </div>

        {/* Card 4: EPM */}
        <div
          onClick={() => {
            setActiveTab("EPM");
            setStatusFilter("Total");
          }}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 transition-all cursor-pointer shadow-[0_2px_12px_rgba(0,0,0,0.03)] hover:shadow-md hover:border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
        >
          <div className="text-sm font-semibold text-slate-700 mb-3">EPM</div>
          <div className="flex items-center justify-between">
            {/* Left stacked vertical stats */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">Total</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">Online</div>
              </div>
              <div>
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">Offline</div>
              </div>
              <div className="opacity-0 select-none">
                <div className="text-xl font-bold text-slate-900 leading-tight">0</div>
                <div className="text-[11px] text-slate-400 font-medium">None</div>
              </div>
            </div>

            {/* Right side Solis EPM / Meter illustration */}
            <div className="relative w-16 h-20 sm:w-24 sm:h-32 flex-shrink-0 flex items-center justify-center">
              <Image
                src="/images/solis_meter_card.jpg"
                alt="Solis EPM"
                fill
                className="object-contain"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mobile-overview-controls fixed inset-x-0 top-0 z-40 lg:hidden bg-[#f7f9fa] shadow-[0_2px_10px_rgba(15,23,42,0.06)]">
        <div className="flex items-center justify-center border-b border-slate-100 bg-gradient-to-b from-[#e4e6e7] via-[#f7f8f9] to-[#f7f8f9] py-3"><Image src="/power2go_logo.png" alt="Power2Go" width={150} height={40} className="h-10 w-auto object-contain" /></div>
        <div className="border-b border-slate-100 bg-white px-3 py-2.5"><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input aria-label="Search devices" value={searchSn} onChange={(e) => setSearchSn(e.target.value)} placeholder="Search device, serial number or plant..." className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none" /></div></div>
        <div className="grid grid-cols-4 gap-3 bg-[#f7f9fa] px-3 py-1">{(["Total", "Online", "Alarm", "Offline"] as const).map((status) => { const count = status === "Total" ? (activeTab === "Inverter" ? 9 : activeTab === "Battery" ? 11 : activeTab === "Datalogger" ? 9 : 0) : status === "Online" ? (activeTab === "Inverter" ? 6 : activeTab === "Battery" ? 8 : activeTab === "Datalogger" ? 7 : 0) : status === "Alarm" && activeTab === "Inverter" ? 1 : status === "Offline" && activeTab === "Inverter" ? 2 : status === "Offline" && activeTab === "Battery" ? 3 : status === "Offline" && activeTab === "Datalogger" ? 2 : 0; return <button key={status} onClick={() => setStatusFilter(status)} className={`min-h-14 rounded-xl p-2 flex flex-col items-center justify-center ${statusFilter === status ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white font-bold shadow-md shadow-emerald-500/25" : "bg-white border border-gray-200 text-slate-700"}`}><span className="text-base font-bold font-mono">{count}</span><span className="text-[11px] font-medium mt-0.5">{status === "Total" ? "All" : status}</span></button>; })}</div>
        <div className="flex items-center justify-end gap-2 bg-[#f7f9fa] px-3 py-1.5 relative">
          <div className="relative mr-auto shrink-0" data-device-sort>
            <button type="button" onClick={() => setIsSortOpen((open) => !open)} className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${sortField === "powerKw" ? "border-emerald-200 bg-emerald-50/50 text-emerald-600" : "border-emerald-200/90 bg-emerald-50/50 text-[#10b981]"}`}>
              <span>{sortField === "powerKw" ? "Sort: Highest Power Generation" : "Sort: Default Order"}</span><ChevronDown className={`h-3.5 w-3.5 transition-transform ${isSortOpen ? "rotate-180" : ""}`} />
            </button>
            {isSortOpen && <div className="absolute right-0 top-full z-50 mt-1 w-56 overflow-hidden rounded-xl border border-gray-100 bg-white py-1.5 text-xs shadow-xl">
              <button type="button" onClick={() => { setSortField(""); setSortDir("desc"); setIsSortOpen(false); }} className={`block w-full px-3.5 py-2 text-left hover:bg-emerald-50/50 ${sortField === "" ? "bg-emerald-50/30 font-bold text-emerald-600" : "text-slate-700"}`}>Default Order</button>
              <button type="button" onClick={() => { setSortField("powerKw"); setSortDir("desc"); setIsSortOpen(false); }} className={`block w-full px-3.5 py-2 text-left hover:bg-emerald-50/50 ${sortField === "powerKw" ? "bg-emerald-50/30 font-bold text-emerald-600" : "text-slate-700"}`}>Highest Power Generation</button>
            </div>}
          </div>
          <label className="shrink-0 text-[11px] font-semibold text-slate-400">Device type</label>
          <div className="relative shrink-0" data-device-filter>
            <button type="button" onClick={() => setIsDeviceTypeOpen((open) => !open)} className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${activeTab === "Inverter" ? "border-slate-200 bg-white text-slate-600" : "border-emerald-200 bg-emerald-50 text-emerald-600"}`}>
              <Filter className="h-3.5 w-3.5" /><span>{activeTab}</span><ChevronDown className={`h-3.5 w-3.5 transition-transform ${isDeviceTypeOpen ? "rotate-180" : ""}`} />
            </button>
            {isDeviceTypeOpen && <div className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-xl border border-gray-100 bg-white py-1.5 text-xs shadow-xl">
              {(["Inverter", "Battery", "Datalogger", "EPM", "Grid Cabinet", "Weather Station", "Meter"] as DeviceCategoryTab[]).map((tab) => <button key={tab} type="button" onClick={() => { setActiveTab(tab); setStatusFilter("Total"); setIsDeviceTypeOpen(false); }} className={`block w-full px-3.5 py-2 text-left whitespace-nowrap hover:bg-emerald-50/50 ${activeTab === tab ? "bg-emerald-50/30 font-bold text-emerald-600" : "text-slate-700"}`}>{tab}</button>)}
            </div>}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. MAIN TABLE CARD: Device Category Tabs, Status Filter, Search, Table     */}
      {/* Exactly replicating media_1795195322999_3fbd10a1.jpg                     */}
      {/* ========================================================================= */}
      <div className="space-y-3 lg:space-y-5 lg:rounded-3xl lg:border lg:border-slate-200/80 lg:bg-white/95 lg:p-6 lg:shadow-[0_8px_28px_rgba(15,23,42,0.05)]">
        {/* Row A: Category Subtabs */}
        <div className="hidden lg:flex items-center gap-6 border-b border-gray-100 pb-3 overflow-x-auto no-scrollbar">
          {(
            [
              "Inverter",
              "Battery",
              "Datalogger",
              "EPM",
              "Grid Cabinet",
              "Weather Station",
              "Meter",
            ] as DeviceCategoryTab[]
          ).map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => {
                  setActiveTab(tab);
                  setStatusFilter("Total");
                }}
                className={`text-sm whitespace-nowrap transition-all relative py-1 ${
                  isActive
                    ? "text-[#10b981] font-semibold"
                    : "text-slate-600 hover:text-slate-900 font-normal"
                }`}
              >
                {tab}
                {isActive && (
                  <span className="absolute bottom-[-13px] left-0 right-0 h-[2.5px] bg-[#10b981] rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* Row B: Status Filter Pills & Export Button */}
        <div className="hidden lg:flex items-center justify-between gap-3 flex-wrap pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Total */}
            <button
              onClick={() => setStatusFilter("Total")}
              className={`text-xs px-3.5 py-1.5 rounded-xl transition-all font-medium ${
                statusFilter === "Total"
                  ? "border border-orange-300 bg-orange-50/70 text-[#10b981] font-semibold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent"
              }`}
            >
              Total(
              {activeTab === "Inverter"
                ? "9"
                : activeTab === "Battery"
                ? "11"
                : activeTab === "Datalogger"
                ? "9"
                : activeTab === "Meter"
                ? "3"
                : "0"}
              )
            </button>

          </div>

          {/* Export to CSV Button */}
          <button
            onClick={handleExportCSV}
            className="p-2 rounded-xl border border-gray-200 text-slate-500 hover:text-slate-800 hover:bg-gray-50 shadow-2xs transition-all"
            title="Export Devices to CSV"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        {/* Row C: Search & Filter Inputs Bar */}
        <div className="hidden lg:flex rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Search Input */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">Search</span>
              <input
                type="text"
                placeholder="Search SN"
                value={searchSn}
                onChange={(e) => setSearchSn(e.target.value)}
                className="bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 w-40 sm:w-48 focus:outline-none focus:border-emerald-400 transition-colors placeholder:text-slate-400"
              />
            </div>

            {/* Series Input */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">Series</span>
              <input
                type="text"
                placeholder="Please Input"
                value={seriesFilter}
                onChange={(e) => setSeriesFilter(e.target.value)}
                className="bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 w-36 sm:w-44 focus:outline-none focus:border-emerald-400 transition-colors placeholder:text-slate-400"
              />
            </div>

            {/* Model Number */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">Model Number</span>
              <input
                type="text"
                placeholder="Input Model"
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                className="bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 w-36 sm:w-44 focus:outline-none focus:border-emerald-400 transition-colors placeholder:text-slate-400"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => {}}
              className="px-5 py-1.5 rounded-xl border border-orange-300 bg-[#fff8f2] text-[#10b981] font-medium text-xs hover:bg-orange-50 shadow-2xs transition-all"
            >
              Search
            </button>
            <button
              onClick={() => {
                setSearchSn("");
                setSeriesFilter("");
                setModelFilter("");
                setStatusFilter("Total");
              }}
              className="px-5 py-1.5 rounded-xl border border-gray-200 bg-white text-slate-600 font-medium text-xs hover:bg-gray-50 shadow-2xs transition-all"
            >
              Reset
            </button>
            <button
              onClick={() => setIsExpandedFilters(!isExpandedFilters)}
              className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 font-medium px-1 transition-colors"
            >
              <span>Expand</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpandedFilters ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>

        {/* Row D: Table Section */}
        {activeTab === "Inverter" ? (
          /* =================================================================== */
          /* INVERTERS TABLE: Matches media_1795195322999_3fbd10a1.jpg exactly   */
          /* =================================================================== */
          <>
          <div className="device-inverter-mobile-list noc-motion-list lg:hidden space-y-3">
            {filteredInverters.map((inv) => (
              <article key={`mobile-${inv.sn}`} className="bg-white rounded-2xl border border-gray-100 shadow-2xs p-4 cursor-pointer active:scale-[0.99] transition-all hover:border-emerald-200">
                <div className="flex items-center justify-between gap-2 mb-1"><div className="flex min-w-0 items-center gap-2"><span className={`min-h-6 px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide ${inv.status === "Online" ? "bg-emerald-50 text-emerald-600 border border-emerald-200" : inv.status === "Warning" || inv.status === "Alarm" ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-slate-100 text-slate-600 border border-slate-300"}`}>{inv.status}</span><button onClick={() => { setActiveSn(inv.sn); setDetailMode("inverter"); if (onSelectInverter) onSelectInverter(inv.sn); }} className="truncate text-sm font-semibold text-slate-900 tracking-tight">SN:{inv.sn}</button></div><button onClick={() => { setActiveSn(inv.sn); setDetailMode("inverter"); if (onSelectInverter) onSelectInverter(inv.sn); }} className="shrink-0 text-[11px] font-semibold text-[#059669]">View details <span aria-hidden="true">→</span></button></div>
                <button onClick={() => onSelectPlant ? onSelectPlant(inv.plantId) : onSelectPlantByName?.(inv.plantName)} className="text-[11px] text-slate-500 truncate mb-2.5">{inv.name} · {inv.plantName}</button>
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-gray-50"><div className="grid grid-cols-3 gap-2 flex-1"><div><div className="text-sm font-bold text-slate-900 font-mono">{formatReading(deviceTelemetry.inverters.find(row => row.sn === inv.sn)?.powerKw, "kW")}</div><span className="text-[11px] text-slate-500 font-medium">Power</span></div><div><div className="text-sm font-bold text-slate-900 font-mono">{formatReading(inv.dailyYieldKwh, "kWh")}</div><span className="text-[11px] text-slate-500 font-medium">Daily Yield</span></div><div><div className="text-sm font-bold text-slate-900 font-mono">{formatReading(inv.totalYieldMwh, "MWh")}</div><span className="text-[11px] text-slate-500 font-medium">Total Yield</span></div></div><div className="flex w-[72px] flex-shrink-0 flex-col items-end"><div className="relative h-[52px] w-[72px] overflow-hidden rounded-xl border border-slate-200/60 bg-slate-100"><Image src="/solis/STATION_default_normal.png" alt="Plant" fill sizes="72px" className="object-cover" /></div></div></div>
              </article>
            ))}
          </div>
          <div className="hidden overflow-x-auto lg:block">
            <table className="device-overview-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-slate-500 font-medium">
                  <th className="py-3 px-3">Status</th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("name")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Name</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th className="py-3 px-3">Inverter SN</th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("ratedPowerKw")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Rated Power</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("powerKw")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Power</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("dailyYieldKwh")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Daily Yield â“ </span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("totalYieldMwh")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Total Yield</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th className="py-3 px-3">Plant</th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("warrantyExpiry")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Warranty Expiry Date</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    className="py-3 px-3 cursor-pointer hover:text-slate-900 select-none"
                    onClick={() => toggleSort("updateTime")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Update Time</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                  <th className="py-3 px-3">Commissioning Date</th>
                  <th className="py-3 px-3 text-center">Operation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filteredInverters.map((inv) => (
                  <tr
                    key={inv.sn}
                    className="hover:bg-slate-50/70 transition-colors group text-slate-700"
                  >
                    {/* Status */}
                    <td data-label="Status" className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full bg-slate-400"
                        />
                        <span
                          className="text-xs font-medium text-slate-500"
                        >
                          {inv.status}
                        </span>
                      </div>
                    </td>

                    {/* Name */}
                    <td data-label="Name" className="py-3.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                      {inv.name}
                    </td>

                    {/* Inverter SN (Clickable -> Opens Inverter Details View) */}
                    <td data-label="Inverter SN" className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setActiveSn(inv.sn);
                          setDetailMode("inverter");
                          if (onSelectInverter) onSelectInverter(inv.sn);
                        }}
                        className="text-[#10b981] hover:underline font-mono font-medium flex items-center gap-1 group-hover:text-orange-600 transition-colors"
                        title="Click to view full Inverter Telemetry & Charts"
                      >
                        <span>{inv.sn}</span>
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </button>
                    </td>

                    {/* Rated Power */}
                    <td data-label="Rated power" className="py-3.5 px-3 whitespace-nowrap font-medium text-slate-600">
                      {formatReading(inv.ratedPowerKw, "kW")}
                    </td>

                    {/* Power */}
                    <td data-label="Power" className="py-3.5 px-3 whitespace-nowrap font-medium text-slate-700">
                      {formatReading(deviceTelemetry.inverters.find(row => row.sn === inv.sn)?.powerKw, "kW")}
                    </td>

                    {/* Daily Yield */}
                    <td data-label="Daily yield" className="py-3.5 px-3 whitespace-nowrap font-medium text-slate-800">
                      {formatReading(inv.dailyYieldKwh, "kWh")}
                    </td>

                    {/* Total Yield */}
                    <td data-label="Total yield" className="py-3.5 px-3 whitespace-nowrap font-medium text-slate-800">
                      {formatReading(inv.totalYieldMwh, "MWh")}
                    </td>

                    {/* Plant (Clickable -> Navigates to Plant) */}
                    <td data-label="Plant" className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        onClick={() => {
                          if (onSelectPlant) onSelectPlant(inv.plantId);
                          else if (onSelectPlantByName) onSelectPlantByName(inv.plantName);
                        }}
                        className="text-[#10b981] hover:underline font-medium transition-colors"
                        title="Navigate to Plant Overview"
                      >
                        {inv.plantName}
                      </button>
                    </td>

                    {/* Warranty Expiry */}
                    <td data-label="Warranty expiry" className="py-3.5 px-3 whitespace-nowrap text-slate-500">
                      {inv.warrantyExpiry || "—"}
                    </td>

                    {/* Update Time */}
                    <td data-label="Update time" className="py-3.5 px-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                      {formatRecordedTime(deviceTelemetry.inverters.find(row => row.sn === inv.sn)?.recordedAt)}
                    </td>

                    {/* Commissioning Date */}
                    <td data-label="Commissioning date" className="py-3.5 px-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                      {inv.commissioningDate || "—"}
                    </td>

                    {/* Operation */}
                    <td data-label="Actions" className="py-3.5 px-3 whitespace-nowrap text-center">
                      <button
                        onClick={() => {
                          setActiveSn(inv.sn);
                          setDetailMode("inverter");
                          if (onSelectInverter) onSelectInverter(inv.sn);
                        }}
                        className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-slate-600 font-medium text-xs hover:border-orange-300 hover:bg-orange-50/50 hover:text-[#10b981] shadow-2xs transition-all"
                      >
                        Operation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : activeTab === "Battery" ? (
          /* =================================================================== */
          /* BATTERIES TABLE                                                     */
          /* =================================================================== */
          <>
          <div className="lg:hidden space-y-3">{INITIAL_BATTERIES.map((bat) => <article key={`mobile-${bat.sn}`} className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-[0_4px_14px_rgba(15,23,42,0.05)]"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex items-center gap-2"><span className={`rounded-md border px-2 py-1 text-xs font-semibold ${bat.status === "Online" ? "border-emerald-200 bg-emerald-50 text-emerald-600" : "border-slate-200 bg-slate-100 text-slate-500"}`}>{bat.status}</span><span className="truncate text-base font-semibold text-slate-950">SN:{bat.sn}</span></div><p className="mt-3 text-sm text-slate-400">{bat.model}</p><p className="mt-1 truncate text-sm text-slate-400">{bat.plantName}</p></div><div className="relative h-12 w-12 shrink-0"><Image src="/images/solis_battery_card.jpg" alt="Battery" fill sizes="48px" className="object-contain" /></div></div><div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3"><div><p className="text-xl font-semibold text-slate-950">{bat.powerKw} <span className="text-xs font-normal">kW</span></p><p className="mt-1 text-xs text-slate-400">Power</p></div><div><p className="text-xl font-semibold text-slate-950">{bat.capacityKwh} <span className="text-xs font-normal">kWh</span></p><p className="mt-1 text-xs text-slate-400">Capacity</p></div><div><p className="text-xl font-semibold text-slate-950">{bat.socPercent}%</p><p className="mt-1 text-xs text-slate-400">SOC</p></div></div></article>)}</div>
          <div className="overflow-x-auto">
            <table className="responsive-data-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-slate-500 font-medium">
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Battery SN</th>
                  <th className="py-3 px-3">SOC (%)</th>
                  <th className="py-3 px-3">Power (kW)</th>
                  <th className="py-3 px-3">Voltage (V)</th>
                  <th className="py-3 px-3">Temp (Â°C)</th>
                  <th className="py-3 px-3">Plant</th>
                  <th className="py-3 px-3 text-center">Operation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {batteries.map((bat) => (
                  <tr key={bat.sn} className="hover:bg-slate-50/70 transition-colors group text-slate-700">
                    <td data-label="Status" className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            deviceTelemetry.batteries.some(row => row.sn === bat.sn && row.recordedAt && Date.now() - new Date(row.recordedAt).getTime() < 30 * 60 * 1000) ? "bg-emerald-500" : "bg-slate-400"
                          }`}
                        />
                        <span className="text-xs font-medium">{deviceTelemetry.batteries.some(row => row.sn === bat.sn && row.recordedAt && Date.now() - new Date(row.recordedAt).getTime() < 30 * 60 * 1000) ? "Online" : "Unavailable"}</span>
                      </div>
                    </td>
                    <td data-label="Battery SN" className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setActiveSn(bat.sn);
                          setDetailMode("battery");
                          if (onSelectBattery) onSelectBattery(bat.sn);
                        }}
                        className="text-[#10b981] hover:underline font-mono font-medium flex items-center gap-1"
                      >
                        <span>{bat.sn}</span>
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100" />
                      </button>
                    </td>
                    <td data-label="SOC" className="py-3.5 px-3 whitespace-nowrap">
                      <span className="font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                        {formatReading(deviceTelemetry.batteries.find(row => row.sn === bat.sn)?.socPercent, "%")}
                      </span>
                    </td>
                    <td data-label="Power" className="py-3.5 px-3 whitespace-nowrap font-medium">{formatReading(deviceTelemetry.batteries.find(row => row.sn === bat.sn)?.powerKw, "kW")}</td>
                    <td data-label="Voltage" className="py-3.5 px-3 whitespace-nowrap font-mono">{formatReading(deviceTelemetry.batteries.find(row => row.sn === bat.sn)?.voltageV, "V")}</td>
                    <td data-label="Temperature" className="py-3.5 px-3 whitespace-nowrap">{formatReading(deviceTelemetry.batteries.find(row => row.sn === bat.sn)?.temperatureC, "°C")}</td>
                    <td data-label="Plant" className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        onClick={() => {
                          if (onSelectPlant) onSelectPlant(bat.plantId);
                          else if (onSelectPlantByName) onSelectPlantByName(bat.plantName);
                        }}
                        className="text-[#10b981] hover:underline font-medium"
                      >
                        {bat.plantName}
                      </button>
                    </td>
                    <td data-label="Actions" className="py-3.5 px-3 whitespace-nowrap text-center">
                      <button
                        onClick={() => {
                          setActiveSn(bat.sn);
                          setDetailMode("battery");
                          if (onSelectBattery) onSelectBattery(bat.sn);
                        }}
                        className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-slate-600 font-medium text-xs hover:border-orange-300 hover:bg-orange-50/50 hover:text-[#10b981] shadow-2xs transition-all"
                      >
                        Operation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : activeTab === "Datalogger" ? (
          /* =================================================================== */
          /* DATALOGGERS TABLE                                                   */
          /* =================================================================== */
          <div className="overflow-x-auto">
            <table className="responsive-data-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-slate-500 font-medium">
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Datalogger SN</th>
                  <th className="py-3 px-3">Model</th>
                  <th className="py-3 px-3">Signal Quality</th>
                  <th className="py-3 px-3">Plant</th>
                  <th className="py-3 px-3">Update Time</th>
                  <th className="py-3 px-3 text-center">Operation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {INITIAL_DATALOGGERS.map((d) => (
                  <tr key={d.sn} className="hover:bg-slate-50/70 transition-colors text-slate-700">
                    <td data-label="Status" className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            "bg-slate-400"
                          }`}
                        />
                        <span className="text-xs font-medium">Unavailable</span>
                      </div>
                    </td>
                    <td data-label="Datalogger SN" className="py-3.5 px-3 font-mono font-medium">
                      <button type="button" className="text-emerald-700 hover:underline" onClick={() => {
                        setActiveSn(d.sn);
                        setDetailMode("datalogger");
                      }}>{d.sn}</button>
                    </td>
                    <td data-label="Model" className="py-3.5 px-3 text-slate-600">—</td>
                    <td data-label="Signal quality" className="py-3.5 px-3">
                      <span className="bg-slate-100 text-slate-700 font-medium px-2 py-0.5 rounded-md">
                        —
                      </span>
                    </td>
                    <td data-label="Plant" className="py-3.5 px-3">
                      <button
                        onClick={() => {
                          if (onSelectPlant) onSelectPlant(d.plantId);
                          else if (onSelectPlantByName) onSelectPlantByName(d.plantName);
                        }}
                        className="text-[#10b981] hover:underline font-medium"
                      >
                        {d.plantName}
                      </button>
                    </td>
                    <td data-label="Update time" className="py-3.5 px-3 font-mono text-[11px] text-slate-500">—</td>
                    <td data-label="Actions" className="py-3.5 px-3 text-center">
                      <button
                        onClick={() => {
                          setActiveSn(d.sn);
                          setDetailMode("datalogger");
                        }}
                        className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-slate-600 font-medium text-xs hover:border-orange-300 hover:bg-orange-50/50 hover:text-[#10b981] shadow-2xs transition-all cursor-pointer"
                      >
                        Operation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeTab === "Meter" ? (
          /* =================================================================== */
          /* METERS TABLE                                                        */
          /* =================================================================== */
          <div className="overflow-x-auto">
            <table className="responsive-data-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-slate-500 font-medium">
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Meter SN</th>
                  <th className="py-3 px-3">Model</th>
                  <th className="py-3 px-3">Daily Import (kWh)</th>
                  <th className="py-3 px-3">Daily Export (kWh)</th>
                  <th className="py-3 px-3">Voltage (V)</th>
                  <th className="py-3 px-3">Current (A)</th>
                  <th className="py-3 px-3">Plant</th>
                  <th className="py-3 px-3 text-center">Operation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {INITIAL_METERS.map((m) => (
                  <tr key={m.sn} className="hover:bg-slate-50/70 transition-colors text-slate-700">
                    <td data-label="Status" className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="text-xs font-medium">Unavailable</span>
                      </div>
                    </td>
                    <td data-label="Meter SN" className="py-3.5 px-3 font-mono font-medium">
                      <button
                        onClick={() => {
                          setActiveSn(m.sn);
                          setDetailMode("meter");
                          if (onSelectMeter) onSelectMeter(m.sn);
                        }}
                        className="text-[#10b981] hover:underline"
                      >
                        {m.sn}
                      </button>
                    </td>
                    <td data-label="Model" className="py-3.5 px-3 text-slate-600">—</td>
                    <td data-label="Daily import" className="py-3.5 px-3 font-medium text-slate-800">—</td>
                    <td data-label="Daily export" className="py-3.5 px-3 font-medium text-slate-800">—</td>
                    <td data-label="Voltage" className="py-3.5 px-3 font-mono">—</td>
                    <td data-label="Current" className="py-3.5 px-3 font-mono">—</td>
                    <td data-label="Plant" className="py-3.5 px-3">
                      <button
                        onClick={() => {
                          if (onSelectPlant) onSelectPlant(m.plantId);
                          else if (onSelectPlantByName) onSelectPlantByName(m.plantName);
                        }}
                        className="text-[#10b981] hover:underline font-medium"
                      >
                        {m.plantName}
                      </button>
                    </td>
                    <td data-label="Actions" className="py-3.5 px-3 text-center">
                      <button
                        onClick={() => {
                          setActiveSn(m.sn);
                          setDetailMode("meter");
                          if (onSelectMeter) onSelectMeter(m.sn);
                        }}
                        className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-slate-600 font-medium text-xs hover:border-orange-300 hover:bg-orange-50/50 hover:text-[#10b981] shadow-2xs transition-all"
                      >
                        Operation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* Empty / Other Devices */
          <div className="py-12 text-center text-slate-400 text-xs">
            No {activeTab} devices registered across fleet plants.
          </div>
        )}

        {/* Row E: Pagination Bar */}
        <div className="flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-gray-100 flex-wrap gap-2">
          <div>
            Total {activeTab === "Inverter" ? filteredInverters.length : activeTab === "Battery" ? batteries.length : activeTab === "Datalogger" ? INITIAL_DATALOGGERS.length : activeTab === "Meter" ? INITIAL_METERS.length : 0}
          </div>
          <div className="flex items-center gap-2">
            <select
              className="border border-gray-200 rounded-lg px-2 py-1 bg-white text-slate-700 text-xs focus:outline-none"
              defaultValue="10"
            >
              <option value="10">10/page</option>
              <option value="20">20/page</option>
              <option value="50">50/page</option>
            </select>
            <div className="flex items-center gap-1">
              <button
                disabled={currentPage <= 1}
                className="w-7 h-7 rounded-lg border border-gray-200 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                &lt;
              </button>
              <span className="w-7 h-7 rounded-lg border border-orange-300 bg-[#fff8f2] text-[#10b981] font-semibold flex items-center justify-center">
                1
              </span>
              <button
                disabled
                className="w-7 h-7 rounded-lg border border-gray-200 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                &gt;
              </button>
            </div>
            <div className="flex items-center gap-1">
              <span>Go to</span>
              <input
                type="text"
                value={goToPage}
                onChange={(e) => setGoToPage(e.target.value)}
                className="w-9 text-center border border-gray-200 rounded-lg py-1 bg-white text-slate-700 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
