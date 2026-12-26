"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { fetchDashboardData } from "@/lib/fetchDashboardData";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import {
  Volume2,
  Search,
  RotateCw,
  ChevronDown,
  ChevronUp,
  Download,
  HelpCircle,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  AlertTriangle,
  Info,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";
import SolisAlarmDetailModal, { AlarmItem } from "./SolisAlarmDetailModal";

interface SolisOMAlarmsPageProps {
  initialCategory?: "All" | "Alarm" | "Alert";
  onSelectPlant?: (plantId: string) => void;
  onSelectDevice?: (sn: string, deviceType: string) => void;
  onViewAlarmDetail?: (alarm: any) => void;
}

export default function SolisOMAlarmsPage({
  initialCategory = "All",
  onSelectPlant,
  onSelectDevice,
  onViewAlarmDetail,
}: SolisOMAlarmsPageProps) {
  // Category view filter: All | Alarm | Alert (sync with initialCategory when prop changes)
  const [selectedCategory, setSelectedCategory] = useState<"All" | "Alarm" | "Alert">(initialCategory);

  useEffect(() => {
    setSelectedCategory(initialCategory);
  }, [initialCategory]);

  // Filter form states
  const [searchSn, setSearchSn] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [totalRecords, setTotalRecords] = useState(0);
  const [deviceType, setDeviceType] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All"); // "Active" | "Recovered" | "All"
  const [alarmLevel, setAlarmLevel] = useState("All"); // "All" | "Critical" | "Warning" | "Info"
  const [isExpanded, setIsExpanded] = useState(false);
  const [plants, setPlants] = useState<{id: string; name: string}[]>([]);
  useEffect(() => {
    let active = true;
    fetchDashboardData("/api/plants", 300_000).then(response => response.json()).then(data => {
      if (active && data.success && Array.isArray(data.plants)) setPlants(data.plants);
    }).catch(console.error);
    return () => { active = false; };
  }, []);
  const [plantFilter, setPlantFilter] = useState("All");

  // Data states
  const [records, setRecords] = useState<any[]>([]);
  const [counts, setCounts] = useState({ all: 0, alarms: 0, alerts: 0, active: 0, recovered: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [goToPageInput, setGoToPageInput] = useState("1");

  const [selectedAlarmForModal, setSelectedAlarmForModal] = useState<AlarmItem | null>(null);
  const [readAlarmIds, setReadAlarmIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("solis_read_alarm_ids") || "[]");
      if (Array.isArray(saved)) setReadAlarmIds(new Set(saved.map(String)));
    } catch { /* ignore malformed local state */ }
  }, []);

  const markAlarmRead = (id: string) => {
    setReadAlarmIds((previous) => {
      const next = new Set(previous).add(String(id));
      localStorage.setItem("solis_read_alarm_ids", JSON.stringify([...next].slice(-1000)));
      return next;
    });
  };

  // Fetch alarms from API
  const alarmRequest = useRef(0);
  const fetchAlarms = useCallback(async (background = false) => {
    const requestId = ++alarmRequest.current;
    if (!background) setIsLoading(true);
    try {
      const params = new URLSearchParams({page: String(currentPage), pageSize: String(pageSize)});
      if (statusFilter !== "All") params.set("status", statusFilter);
      if (alarmLevel !== "All") params.set("level", alarmLevel);
      if (deviceType !== "All") params.set("deviceType", deviceType);
      if (selectedCategory !== "All") params.set("category", selectedCategory);
      if (appliedSearch) params.set("search", appliedSearch);
      if (plantFilter !== "All") params.set("plant", plantFilter);

      const res = await fetchDashboardData(`/api/alarms/all?${params.toString()}`, 10_000);
      const data = await res.json();
      if (requestId !== alarmRequest.current) return;
      if (res.ok && data.success) {
        setLoadError("");
        const fetchedRecords: AlarmItem[] = Array.isArray(data.records) ? data.records : [];
        setRecords(fetchedRecords);
        setTotalRecords(data.total);
        if (data.page !== currentPage) setCurrentPage(data.page);
        if (data.counts) setCounts(data.counts);
      } else if (!background) {
        setRecords([]);
        setLoadError(data.error || "Alarm data could not be loaded.");
      }
    } catch (err) {
      console.error("Error fetching alarms:", err);
      if (background || requestId !== alarmRequest.current) return;
      setRecords([]);
      setLoadError("Alarm data could not be loaded. Check the database connection and retry.");
    } finally {
      if (requestId === alarmRequest.current) setIsLoading(false);
    }
  }, [statusFilter, alarmLevel, deviceType, selectedCategory, appliedSearch, plantFilter, currentPage, pageSize]);

  useEffect(() => {
    fetchAlarms();
    return () => { alarmRequest.current++; };
  }, [fetchAlarms]);
  const refreshAlarms = useCallback(async () => {
    if (!isLoading) await fetchAlarms(true);
  }, [fetchAlarms, isLoading]);
  useBackgroundRefresh(refreshAlarms, 30_000);

  // Handle Search button
  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCurrentPage(1);
    if (searchSn.trim() === appliedSearch && currentPage === 1) void fetchAlarms();
    else setAppliedSearch(searchSn.trim());
  };

  // Handle Reset button
  const handleReset = () => {
    setSearchSn("");
    setAppliedSearch("");
    setDeviceType("All");
    setStatusFilter("All");
    setAlarmLevel("All");
    setPlantFilter("All");
    setCurrentPage(1);
    setSelectedCategory("All");
  };

  // CSV Export
  const handleExportCSV = () => {
    const headers = [
      "Device Type",
      "Level",
      "Status",
      "Plant Name",
      "SN",
      "Alarm Content",
      "Alarm Code",
      "Suggested Treatment",
      "Alarm Duration",
      "Begin Time",
    ];
    const rows = records.map((r) => [
      r.deviceType,
      r.level,
      r.status,
      r.plantName,
      r.sn,
      r.alarmContent,
      r.alarmCode,
      `${r.suggestedTreatment || ""}`,
      r.alarmDuration,
      r.beginTimeStr || "",
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers, ...rows].map(row => row.map(value => {
        const text = String(value ?? "");
        const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
        return `"${safe.replaceAll('"', '""')}"`;
      }).join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `solis_alarms_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const pagedRecords = records;

  const handleGoToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseInt(goToPageInput, 10);
    if (!isNaN(p) && p >= 1 && p <= totalPages) {
      setCurrentPage(p);
    }
  };

  const viewAlarm = (row: (typeof records)[number]) => {
    markAlarmRead(row.id);
    const item = {
      id: row.id,
      alarmCode: row.alarmCode,
      alarmContent: row.alarmContent,
      deviceType: row.deviceType || "Unknown",
      deviceSn: row.sn,
      plantName: row.plantName,
      plantId: row.plantId,
      alarmLevel: row.level,
      alarmStatus: row.status,
      alarmDuration: row.alarmDuration,
      startTime: row.beginTimeStr || "",
      recoveryTime: row.status === "Recovered" ? "Recovered" : "--",
      handlingMethod: row.suggestedTreatment,
    };
    if (onViewAlarmDetail) {
      onViewAlarmDetail(item);
    } else {
      setSelectedAlarmForModal({
        id: row.id,
        alarmCode: row.alarmCode,
        alarmName: row.alarmContent,
        severity: row.level === "Info" ? "Notice" : row.level,
        deviceType: row.deviceType,
        deviceSn: row.sn,
        plantName: row.plantName,
        beginTime: row.beginTimeStr || "",
        endTime: undefined,
        duration: row.alarmDuration,
        status: row.status,
        advice: row.suggestedTreatment,
      });
    }
  };

  return (
    <div className="noc-screen space-y-4 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* ======================================================== */}
      {/* 1. TOP HEADER: Alarm Information + Alarm Push + Export    */}
      {/* ======================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-transparent">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Alarm Information</span>
            <span className="p-1 rounded-md bg-orange-50 text-[#f37021] border border-orange-200">
              <Volume2 className="w-4 h-4" />
            </span>
          </h1>

          {/* Category Pills: All | Alarm | Alert */}
          <div className="flex flex-wrap items-center gap-1 sm:ml-3 bg-gray-100/80 p-0.5 rounded-lg border border-gray-200/80 text-xs font-semibold">
            <button
              onClick={() => { setCurrentPage(1); setSelectedCategory("All"); }}
              className={`px-3 py-1 rounded-md transition-all ${
                selectedCategory === "All"
                  ? "bg-white text-slate-900 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All ({counts.all})
            </button>
            <button
              onClick={() => { setCurrentPage(1); setSelectedCategory("Alarm"); }}
              className={`px-3 py-1 rounded-md transition-all flex items-center gap-1 ${
                selectedCategory === "Alarm"
                  ? "bg-white text-[#10b981] shadow-2xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Alarms ({counts.alarms})</span>
              {records.some((record) => record.category === "Alarm" && record.status === "Active" && !readAlarmIds.has(String(record.id))) && <span className="w-1.5 h-1.5 rounded-full bg-red-500" />}
            </button>
            <button
              onClick={() => { setCurrentPage(1); setSelectedCategory("Alert"); }}
              className={`px-3 py-1 rounded-md transition-all ${
                selectedCategory === "Alert"
                  ? "bg-white text-emerald-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Alerts ({counts.alerts})
            </button>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            disabled={isLoading || records.length === 0}
            className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-slate-700 hover:bg-gray-50 active:scale-95 transition-all text-xs font-semibold shadow-2xs flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export page</span>
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. FILTER CONTROLS CARD                                  */}
      {/* ======================================================== */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs p-4 space-y-3.5">
        <form onSubmit={handleSearch} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          {/* Search SN */}
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Search</label>
            <div className="relative">
              <input
                type="text"
                placeholder="SN"
                value={searchSn}
                onChange={(e) => setSearchSn(e.target.value)}
                className="w-full pl-3 pr-8 py-2 rounded-lg border border-gray-200 bg-gray-50/50 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#10b981] focus:bg-white transition-all"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
            </div>
          </div>

          {/* Device Type */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Device Type</label>
            <select
              value={deviceType}
              onChange={(e) => { setCurrentPage(1); setDeviceType(e.target.value); }}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50/50 text-xs text-slate-700 focus:outline-none focus:border-[#10b981] focus:bg-white transition-all"
            >
              <option value="All">Please Select</option>
              <option value="Inverter">Inverter</option>
              <option value="Battery">Battery</option>
              <option value="Unknown">Unknown</option>
            </select>
          </div>

          {/* Status */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => { setCurrentPage(1); setStatusFilter(e.target.value); }}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50/50 text-xs text-slate-700 focus:outline-none focus:border-[#10b981] focus:bg-white transition-all font-medium"
            >
              <option value="Active">Active</option>
              <option value="Recovered">Recovered</option>
              <option value="All">All</option>
            </select>
          </div>

          {/* Alarm Level */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Alarm Level</label>
            <select
              value={alarmLevel}
              onChange={(e) => { setCurrentPage(1); setAlarmLevel(e.target.value); }}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50/50 text-xs text-slate-700 focus:outline-none focus:border-[#10b981] focus:bg-white transition-all"
            >
              <option value="All">Please Select</option>
              <option value="Critical">Critical</option>
              <option value="Warning">Warning</option>
              <option value="Info">Info</option>
            </select>
          </div>

          {/* Action Buttons: Search, Reset, Expand */}
          <div className="lg:col-span-3 flex items-center justify-end gap-2 pt-1 sm:pt-0">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#10b981] text-white text-xs font-semibold hover:bg-emerald-600 active:scale-95 transition-all shadow-xs"
            >
              Search
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 rounded-lg border border-gray-200 bg-white text-slate-600 text-xs font-semibold hover:bg-gray-50 active:scale-95 transition-all"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 flex items-center gap-0.5 ml-1"
            >
              <span>Expand</span>
              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Expanded extra filters */}
          {isExpanded && (
            <div className="lg:col-span-12 pt-2 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-3 animate-in fade-in duration-150">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Plant Filter</label>
                <select
                  value={plantFilter}
                  onChange={(e) => { setCurrentPage(1); setPlantFilter(e.target.value); }}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50/50 text-xs text-slate-700 focus:outline-none focus:border-[#10b981]"
                >
                  <option value="All">All Plants</option>
                  {plants.map(plant => <option key={plant.id} value={plant.id}>{plant.name}</option>)}
                </select>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* ======================================================== */}
      {/* 3. ALARM INFORMATION DATA TABLE (EXACT SOLIS REPLICA)    */}
      {/* ======================================================== */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-2xs overflow-hidden">
        {isLoading ? (
          <div className="p-16 text-center">
            <div className="w-8 h-8 border-2 border-[#10b981] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs text-slate-500 font-medium">Loading alarm records...</p>
          </div>
        ) : loadError ? (
          <div role="alert" className="p-6 text-center text-sm text-rose-700">{loadError} <button type="button" className="underline" onClick={() => fetchAlarms()}>Try again</button></div>
        ) : records.length === 0 ? (
          <div className="p-16 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
            <p className="text-sm font-semibold text-slate-700">No Alarms Found</p>
            <p className="text-xs text-slate-400 mt-1">All monitored systems are functioning normally.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="responsive-data-table w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/60 text-slate-500 font-semibold">
                  <th className="py-3 px-4 whitespace-nowrap">Device Type</th>
                  <th className="py-3 px-3 whitespace-nowrap">Level</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">
                    <span className="flex items-center gap-1">
                      <span>Plant Name</span>
                      <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">SN</th>
                  <th className="py-3 px-4 whitespace-nowrap">Alarm Content</th>
                  <th className="py-3 px-3 whitespace-nowrap">Alarm Code</th>
                  <th className="py-3 px-4 min-w-[240px]">Suggested Treatment</th>
                  <th className="py-3 px-3 whitespace-nowrap">Alarm Duration</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">Operation</th>
                </tr>
              </thead>
              <tbody className="noc-motion-list divide-y divide-gray-100">
                {pagedRecords.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => markAlarmRead(row.id)}
                    className="hover:bg-orange-50/30 transition-colors group cursor-pointer"
                  >
                    {/* Device Type */}
                    <td data-label="Device type" className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                      {row.deviceType}
                    </td>

                    {/* Level Badge with Solis red dot (hidden if ignored) */}
                    <td data-label="Level" className="py-3.5 px-3 whitespace-nowrap">
                      <span className="relative inline-flex items-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            row.level === "Warning"
                              ? "bg-orange-50 text-[#f37021] border border-orange-200"
                              : row.level === "Critical"
                              ? "bg-red-50 text-red-600 border border-red-200"
                              : "bg-emerald-50 text-emerald-600 border border-emerald-200"
                          }`}
                        >
                          {row.level}
                        </span>

                          {row.status === "Active" && !readAlarmIds.has(String(row.id)) && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#ef4444] border-2 border-white shadow-xs animate-pulse" />}

                      </span>
                    </td>

                    {/* Status */}
                    <td data-label="Status" className="py-3.5 px-3 whitespace-nowrap font-medium text-slate-800">
                      {row.status}
                    </td>

                    {/* Plant Name (Clickable link to Plant Overview) */}
                    <td data-label="Plant" className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        onClick={() => onSelectPlant && onSelectPlant(row.plantId)}
                        className="text-[#10b981] hover:underline font-semibold text-left transition-colors"
                        title={`Go to ${row.plantName}`}
                      >
                        {row.plantName}
                      </button>
                    </td>

                    {/* SN (Clickable link to Inverter / Device Details) */}
                    <td data-label="Serial number" className="py-3.5 px-4 whitespace-nowrap font-mono">
                      <button
                        onClick={() => onSelectDevice && onSelectDevice(row.sn, row.deviceType)}
                        className="text-[#10b981] hover:underline font-semibold transition-colors"
                        title={`View ${row.sn} details`}
                      >
                        {row.sn}
                      </button>
                    </td>

                    {/* Alarm Content - Clicking navigates to Alarm Details Page */}
                    <td data-label="Alarm" className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-900">
                      <button
                        onClick={event => { event.stopPropagation(); viewAlarm(row); }}
                        className="text-left font-semibold text-slate-900 hover:text-[#10b981] hover:underline cursor-pointer"
                        title="View Full Alarm Details"
                      >
                        {row.alarmContent}
                      </button>
                    </td>

                    {/* Alarm Code */}
                    <td data-label="Code" className="py-3.5 px-3 whitespace-nowrap font-mono font-semibold text-slate-700">
                      {row.alarmCode}
                    </td>

                    {/* Suggested Treatment */}
                    <td data-label="Suggested treatment" className="py-3.5 px-4 text-slate-600 lg:max-w-[320px]" title={row.suggestedTreatment}>
                      {row.suggestedTreatment}
                    </td>

                    {/* Alarm Duration */}
                    <td data-label="Duration" className="py-3.5 px-3 whitespace-nowrap font-mono text-slate-600">
                      {row.alarmDuration}
                    </td>

                    <td data-label="Details" className="py-3.5 px-4 text-center">
                      <button type="button" onClick={() => viewAlarm(row)}
                        className="rounded-lg border border-gray-200 bg-white px-3 py-2 font-semibold text-slate-700">
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ======================================================== */}
        {/* 4. PAGINATION FOOTER                                     */}
        {/* ======================================================== */}
        <div className="bg-gray-50/50 border-t border-gray-100 p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>Total {totalRecords}</span>
            <div className="flex items-center gap-1">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="px-2 py-1 rounded border border-gray-200 bg-white text-slate-700 focus:outline-none"
              >
                <option value={10}>10/page</option>
                <option value={20}>20/page</option>
                <option value={50}>50/page</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Previous Page */}
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-1 rounded border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            {/* Current Page Pill */}
            <span className="px-2.5 py-1 rounded bg-[#10b981] text-white font-bold text-xs shadow-2xs">
              {currentPage}
            </span>

            {/* Next Page */}
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-1 rounded border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {/* Go to Page */}
            <form onSubmit={handleGoToPage} className="flex items-center gap-1 ml-2">
              <span>Go to</span>
              <input
                type="text"
                value={goToPageInput}
                onChange={(e) => setGoToPageInput(e.target.value)}
                className="w-10 px-1.5 py-1 rounded border border-gray-200 bg-white text-center font-mono focus:outline-none focus:border-[#10b981]"
              />
            </form>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 5. MODAL: ALARM DETAIL TROUBLESHOOTING                   */}
      {/* ======================================================== */}
      <SolisAlarmDetailModal
        alarm={selectedAlarmForModal}
        isOpen={Boolean(selectedAlarmForModal)}
        onClose={() => setSelectedAlarmForModal(null)}
        onViewDevice={(sn) => onSelectDevice?.(sn, selectedAlarmForModal?.deviceType || "Unknown")}
      />

    </div>
  );
}
