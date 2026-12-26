"use client";

import React, { useEffect, useState, Suspense, useCallback } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useSearchParams, useRouter } from "next/navigation";
import { fetchDashboardData } from "@/lib/fetchDashboardData";
import { useBackgroundRefresh } from "@/lib/useBackgroundRefresh";
import { ArrowLeft, Clock, MapPin } from "lucide-react";

// SolisCloud Replicated Components
import SolisSidebar from "@/components/SolisSidebar";
import SolisTopNav from "@/components/SolisTopNav";
import SolisPageHeader from "@/components/SolisPageHeader";
import SolisKPICards from "@/components/SolisKPICards";
import SolisPlantTable from "@/components/SolisPlantTable";
import CreatePlantModal from "@/components/CreatePlantModal";
import SolisClientDashboard from "@/components/SolisClientDashboard";
import { NocAlertManager } from "@/components/NocAlertManager";

// SolisCloud Mobile Replicated Components (100% Mobile Parity)
import SolisMobilePlantList from "@/components/mobile/SolisMobilePlantList";
import SolisMobilePlantDetail from "@/components/mobile/SolisMobilePlantDetail";
import SolisMobileBottomNav from "@/components/mobile/SolisMobileBottomNav";

// SolisCloud O&M & Reports Components
import SolisOMAlarmsPage from "@/components/SolisOMAlarmsPage";
const SolisBatteryReportView = dynamic(() => import("@/components/reports/SolisBatteryReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing battery report…</div> });
const Solis3DReportView = dynamic(() => import("@/components/reports/Solis3DReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing 3D report…</div> });
const SolisPlantReportView = dynamic(() => import("@/components/reports/SolisPlantReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing plant report…</div> });
const SolisInverterReportView = dynamic(() => import("@/components/reports/SolisInverterReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing inverter report…</div> });
const SolisUnifiedReportView = dynamic(() => import("@/components/reports/SolisUnifiedReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing report…</div> });
const SolisPvReportView = dynamic(() => import("@/components/reports/SolisPvReportView"), { ssr: false, loading: () => <div className="min-h-64 rounded-xl bg-white p-6 text-sm text-slate-500">Preparing PV report…</div> });
import SolisDeviceOverviewPage from "@/components/SolisDeviceOverviewPage";
import SolisAlarmDetailsView, { AlarmDetailRecord } from "@/components/SolisAlarmDetailsView";
import SolisSettingsPage from "@/components/SolisSettingsPage";
import { SidebarViewType } from "@/components/SolisSidebar";

// Client Detailed 4-Graph Components
import ClientTiles from "@/components/ClientTiles";
import DualPowerSOCCharts from "@/components/DualPowerSOCCharts";
import EnergyBreakdownCharts from "@/components/EnergyBreakdownCharts";

import {
  PlantInfo,
  TelemetryLatest,
  SolisOverviewSummary,
  SolisPlantOverviewItem,
} from "@backend/contracts/types";

function DashboardBootScreen() {
  return (
    <div className="p2g-boot-screen" role="status" aria-live="polite">
      <div className="p2g-boot-card">
        <div className="p2g-boot-emblem">
          <span className="p2g-boot-ring" />
          <Image src="/favicon.png" alt="P2G-NOC" width={176} height={176} className="h-44 w-44 object-contain" priority />
        </div>
        <div className="p2g-boot-progress" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}

function SolisCloudDashboard() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const searchParams = useSearchParams();
  const stationIdParam = searchParams.get("stationId") || searchParams.get("plant") || "";
  const tabParam = searchParams.get("tab") || "Overview";
  const viewParam = (searchParams.get("view") as SidebarViewType) || "";

  // View Mode: "plant_overview", "device_overview", "plant_detail", "om_alarms", "om_alerts", "alarm_detail", "report_plant", "report_inverter", "report_battery"
  const [activeView, setActiveView] = useState<SidebarViewType | "plant_detail" | "alarm_detail">(
    (viewParam as any) || (stationIdParam ? "plant_detail" : "plant_overview")
  );
  const [selectedAlarmDetail, setSelectedAlarmDetail] = useState<AlarmDetailRecord | null>(null);
  const [navigationHistory, setNavigationHistory] = useState<Array<SidebarViewType | "plant_detail" | "alarm_detail">>([]);
  const navigateToView = (view: SidebarViewType | "plant_detail" | "alarm_detail") => {
    setNavigationHistory((prev) => [...prev, activeView]);
    setActiveView(view);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  };

  const handleGoBack = () => {
    if (navigationHistory.length > 0) {
      const prev = navigationHistory[navigationHistory.length - 1];
      setNavigationHistory((hist) => hist.slice(0, -1));
      setActiveView(prev);
    } else {
      setActiveView("plant_overview");
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  };
  const [selectedPlantId, setSelectedPlantId] = useState<string>(
    stationIdParam || "1298491919450873747"
  );
  const [deviceInitialTab, setDeviceInitialTab] = useState<"Inverter" | "Battery" | "Datalogger" | "Meter">("Inverter");
  const [deviceInitialSn, setDeviceInitialSn] = useState<string>("");
  const [deviceInitialDetailMode, setDeviceInitialDetailMode] = useState<"inverter" | "battery" | "meter" | "datalogger" | null>(null);
  const [deviceFromPlant, setDeviceFromPlant] = useState(false);
  const [returnToDeviceTab, setReturnToDeviceTab] = useState(false);
  const openPlantDevice = (type: "Inverter" | "Battery" | "Datalogger" | "Meter", sn: string) => {
    const modes = { Inverter: "inverter", Battery: "battery", Datalogger: "datalogger", Meter: "meter" } as const;
    setDeviceInitialTab(type);
    setDeviceInitialSn(sn);
    setDeviceInitialDetailMode(modes[type]);
    setDeviceFromPlant(true);
    navigateToView("device_overview");
  };
  const backToPlantDevices = () => {
    setReturnToDeviceTab(true);
    setDeviceFromPlant(false);
    setDeviceInitialDetailMode(null);
    setDeviceInitialSn("");
    navigateToView("plant_detail");
  };

  // Layout UI State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(true);
  const [isCreatePlantOpen, setIsCreatePlantOpen] = useState<boolean>(false);

  // Overview Data State
  const [overviewSummary, setOverviewSummary] = useState<SolisOverviewSummary>({
    currentPowerKw: 0,
    installedCapacityKwp: 0,
    dailyChargeKwh: 0,
    dailyDischargeKwh: 0,
    monthlyChargeMwh: 0,
    monthlyDischargeMwh: 0,
    totalChargeMwh: 0,
    totalDischargeMwh: 0,
    plantCounts: { total: 8, online: 6, alarm: 0, offline: 2 },
  });
  const [overviewPlants, setOverviewPlants] = useState<SolisPlantOverviewItem[]>([]);
  const [overviewError, setOverviewError] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState(false);
  useEffect(() => {
    const online = () => setIsOffline(false);
    const offline = () => setIsOffline(true);
    setIsOffline(!navigator.onLine);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, []);
  useEffect(() => { localStorage.setItem("p2g_last_plant", selectedPlantId); }, [selectedPlantId]);

  // Detail View State (for 4 charts)
  const [plantsList, setPlantsList] = useState<PlantInfo[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryLatest | null>(null);

  // Load SolisCloud Overview Data
  const loadOverviewData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setIsRefreshing(true);
    if (!isManualRefresh) {
      try {
        const cached = JSON.parse(localStorage.getItem("p2g_overview_cache") || "null");
        if (cached?.plants && Array.isArray(cached.plants)) {
          setOverviewPlants(cached.plants);
          if (cached.summary) setOverviewSummary(cached.summary);
          setOverviewLoading(false);
        }
      } catch { /* ignore invalid cache */ }
    }
    try {
      const res = await fetchDashboardData("/api/overview", isManualRefresh ? 0 : 10_000);
      const data = await res.json();
      if (data.success) {
        setOverviewError(false);
        setOverviewSummary(data.summary);
        setOverviewPlants(data.plants);
        localStorage.setItem("p2g_overview_cache", JSON.stringify({ summary: data.summary, plants: data.plants }));
      } else {
        setOverviewError(true);
      }
    } catch (err) {
      setOverviewError(true);
      setIsOffline(true);
      try {
        const cached = JSON.parse(localStorage.getItem("p2g_overview_cache") || "null");
        if (cached?.plants) { setOverviewPlants(cached.plants); setOverviewSummary(cached.summary); }
      } catch { /* ignore invalid cache */ }
      console.error("Error loading SolisCloud overview data:", err);
    } finally {
      setOverviewLoading(false);
      if (isManualRefresh) {
        setTimeout(() => setIsRefreshing(false), 400);
      }
    }
  }, []);

  // Load plants list for detail view
  const loadPlantsList = useCallback(async () => {
    try {
      const res = await fetchDashboardData("/api/plants", 300_000);
      const data = await res.json();
      if (data.success && Array.isArray(data.plants)) {
        setPlantsList(data.plants);
      }
    } catch (err) {
      console.error("Error loading plants list:", err);
    }
  }, []);

  // Load telemetry for selected plant
  const loadTelemetry = useCallback(async (stationId: string) => {
    if (!stationId) return;
    try {
      const res = await fetchDashboardData(`/api/telemetry/latest?stationId=${stationId}&fields=dashboard`, 10_000);
      const data = await res.json();
      if (data.success && data.telemetry) {
        setTelemetry(data.telemetry);
      } else {
        setTelemetry(null);
      }
    } catch (err) {
      console.error("Error loading telemetry:", err);
    }
  }, []);

  // Initial load
  useEffect(() => {
    if (activeView === "plant_overview") loadOverviewData();
  }, [activeView, loadOverviewData]);
  useEffect(() => {
    if (activeView === "plant_overview") return;
    loadPlantsList();
  }, [activeView, loadPlantsList]);

  // Periodic silent background refresh every 15 seconds to fetch latest live values from database
  const refreshOverview = useCallback(async () => {
    if (activeView === "plant_overview") await loadOverviewData();
  }, [activeView, loadOverviewData]);
  useBackgroundRefresh(refreshOverview, 15_000);

  // Handle Plant Row Click -> Navigate to detailed plant dashboard
  const handleSelectPlant = (plantId: string) => {
    setReturnToDeviceTab(false);
    setSelectedPlantId(plantId);
    loadTelemetry(plantId);
    navigateToView("plant_detail");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  };

  const currentPlantInfo = plantsList.find((p) => p.id === selectedPlantId);
  const currentPlantName =
    overviewPlants.find((p) => p.id === selectedPlantId)?.name ||
    currentPlantInfo?.name ||
    telemetry?.station_name ||
    "Solis Client";

  return (
    <div className="min-h-screen bg-[#f7f9fa] font-sans text-slate-800 flex flex-col antialiased relative overflow-hidden">
      {isOffline && <div role="status" aria-live="polite" className="fixed top-0 left-0 right-0 z-[90] bg-slate-900 px-3 py-1.5 text-center text-xs font-semibold text-white">Offline — live data may be unavailable; cached overview is shown when available. <button className="ml-2 underline" onClick={() => loadOverviewData(true)}>Retry</button></div>}
      {desktop === null && <DashboardBootScreen />}

      {/* Decorative Solis Faint Watermark at Top */}
      <div className="absolute top-0 left-0 right-0 h-72 pointer-events-none opacity-40 overflow-hidden z-0">
        <svg
          viewBox="0 0 1200 400"
          className="w-full h-full text-slate-200/50"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M200 0 C350 80, 500 220, 650 120 C800 20, 950 180, 1100 80"
            stroke="currentColor"
            strokeWidth="48"
            strokeLinecap="round"
            opacity="0.12"
          />
          <path
            d="M100 50 C250 140, 420 300, 600 180 C780 60, 920 220, 1150 100"
            stroke="currentColor"
            strokeWidth="32"
            strokeLinecap="round"
            opacity="0.08"
          />
        </svg>
      </div>

      {/* ============================================================== */}
      {/* 1. DESKTOP / TABLET VIEW (md: breakpoint >= 768px)             */}
      {/* ============================================================== */}
      {desktop === true && <div className="hidden md:flex flex-1 overflow-hidden z-10">
        {/* Left Sidebar (Exact SolisCloud Navigation with Power2Go branding) */}
        <SolisSidebar
          activeView={activeView}
          onSelectView={(view) => navigateToView(view)}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          {/* Top Navigation Bar - Sticky / Fixed at top so it never scrolls away */}
          <div className="sticky top-0 z-30 bg-white/80 backdrop-blur-md border-b border-gray-100 shadow-2xs">
            <SolisTopNav
              onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
              canGoBack={activeView !== "plant_overview" || navigationHistory.length > 0}
              onGoBack={handleGoBack}
            />
          </div>

          {/* Page Body - Scrollable content area with smooth view transition */}
          <main key={activeView} className="flex-1 p-3.5 sm:p-5 lg:p-6 space-y-4 max-w-[1600px] w-full mx-auto overflow-y-auto view-transition">
            {activeView === "plant_overview" ? (
              /* ============================================================== */
              /* EXACT SOLISCLOUD PLANT OVERVIEW PAGE (PRIMARY VIEW)            */
              /* ============================================================== */
              <>
                {/* 1. Header: "Plant Overview" Title, Refresh Icon, "Create Plant" Button */}
                <SolisPageHeader
                  onRefresh={() => loadOverviewData(true)}
                  isRefreshing={isRefreshing}
                  onCreatePlant={() => setIsCreatePlantOpen(true)}
                />

                {overviewError && overviewPlants.length === 0 ? (
                  <div role="alert" className="rounded-xl border bg-white p-5 text-sm text-slate-700">
                    Plant data is temporarily unavailable.
                    <button type="button" onClick={() => loadOverviewData(true)} className="ml-3 rounded-lg border px-3 py-2 font-semibold">Try again</button>
                  </div>
                ) : <>
                {/* 2. Four Large KPI Cards */}
                <SolisKPICards
                  summary={overviewSummary}
                  loading={overviewLoading}
                />

                {/* 3. Plant List Container & Table */}
                <SolisPlantTable
                  plants={overviewPlants}
                  loading={overviewLoading}
                  onSelectPlant={handleSelectPlant}
                />
                </>}
              </>
            ) : activeView === "om_alarms" ? (
              /* ============================================================== */
              /* O&M ALARMS INFORMATION PAGE (EXACT MEDIA REFERENCE 1795173161)  */
              /* ============================================================== */
              <SolisOMAlarmsPage
                initialCategory="Alarm"
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  navigateToView("device_overview");
                }}
                onSelectDevice={(sn) => {
                  navigateToView("device_overview");
                }}
                onViewAlarmDetail={(alarm) => {
                  setSelectedAlarmDetail(alarm);
                  navigateToView("alarm_detail");
                }}
              />
            ) : activeView === "om_alerts" ? (
              /* ============================================================== */
              /* O&M ALERTS INFORMATION PAGE                                    */
              /* ============================================================== */
              <SolisOMAlarmsPage
                initialCategory="Alert"
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  navigateToView("device_overview");
                }}
                onSelectDevice={(sn) => {
                  navigateToView("device_overview");
                }}
                onViewAlarmDetail={(alarm) => {
                  setSelectedAlarmDetail(alarm);
                  navigateToView("alarm_detail");
                }}
              />
            ) : activeView === "om_noc" ? (
              <NocAlertManager />
            ) : activeView === "alarm_detail" ? (
              /* ============================================================== */
              /* ALARM DETAILS PAGE (EXACT SCREENSHOT REFERENCE)                */
              /* ============================================================== */
              <SolisAlarmDetailsView
                alarm={selectedAlarmDetail}
                onBack={handleGoBack}
                onSelectPlantByName={(name) => {
                  const match = plantsList.find((p) =>
                    p.name.toLowerCase().includes(name.toLowerCase())
                  );
                  if (match) {
                    setSelectedPlantId(match.id);
                    loadTelemetry(match.id);
                    navigateToView("plant_detail");
                  }
                }}
                onSelectDevice={() => navigateToView("device_overview")}
              />
            ) : activeView === "report_plant" ? (
              /* ============================================================== */
              /* PLANT GENERATION & PERFORMANCE REPORT                          */
              /* ============================================================== */
              <SolisPlantReportView
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  loadTelemetry(plantId);
                  setActiveView("plant_detail");
                }}
              />
            ) : activeView === "report_inverter" ? (
              /* ============================================================== */
              /* INVERTER TELEMETRY & EFFICIENCY REPORT                         */
              /* ============================================================== */
              <SolisInverterReportView
                onSelectInverter={(sn) => {
                  setDeviceInitialTab("Inverter");
                  setDeviceInitialSn(sn);
                  setDeviceInitialDetailMode("inverter");
                  setActiveView("device_overview");
                }}
              />
            ) : activeView === "report_unified" ? (
              <SolisUnifiedReportView />
            ) : activeView === "report_3d" ? (
              <Solis3DReportView />
            ) : activeView === "report_pv" ? (
              <SolisPvReportView />
            ) : activeView === "report_battery" ? (
              /* ============================================================== */
              /* BATTERY STORAGE & HEALTH REPORT                                */
              /* ============================================================== */
              <SolisBatteryReportView
                onSeeAllAlarms={() => navigateToView("om_alarms")}
                onSelectBattery={(sn) => {
                  setDeviceInitialTab("Battery");
                  setDeviceInitialSn(sn);
                  setDeviceInitialDetailMode("battery");
                  setActiveView("device_overview");
                }}
              />
            ) : activeView === "device_overview" ? (
              /* ============================================================== */
              /* EXACT SOLISCLOUD DEVICE OVERVIEW PAGE (MEDIA_1795195322999)     */
              /* ============================================================== */
              <SolisDeviceOverviewPage
                plants={plantsList}
                onBackFromPlantDevice={deviceFromPlant ? backToPlantDevices : undefined}
                sourcePlant={deviceFromPlant ? { id: selectedPlantId, name: plantsList.find(p => p.id === selectedPlantId)?.name ?? selectedPlantId } : undefined}
                initialTab={deviceInitialTab}
                initialSn={deviceInitialSn}
                initialDetailMode={deviceInitialDetailMode}
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  loadTelemetry(plantId);
                  setActiveView("plant_detail");
                }}
                onSelectPlantByName={(name) => {
                  const match = plantsList.find((p) =>
                    p.name.toLowerCase().includes(name.toLowerCase())
                  );
                  if (match) {
                    setSelectedPlantId(match.id);
                    loadTelemetry(match.id);
                    setActiveView("plant_detail");
                  } else {
                    setActiveView("plant_detail");
                  }
                }}
              />
            ) : activeView === "settings" ? (
              /* ============================================================== */
              /* SETTINGS & COMPULSORY DAY-ONE EXPORT VIEW                      */
              /* ============================================================== */
              <SolisSettingsPage />
            ) : (
              /* ============================================================== */
              /* EXACT SOLISCLOUD CLIENT DASHBOARD (MATCHING REFERENCE IMAGE 9) */
              /* ============================================================== */
              <div className="space-y-4 animate-in fade-in duration-200">
                <SolisClientDashboard
                  key={selectedPlantId}
                  onOpenDevice={openPlantDevice}
                  selectedPlantId={selectedPlantId}
                  plantsList={plantsList}
                  initialTab={returnToDeviceTab ? "Device" : tabParam}
                  onSelectPlant={(newId) => {
                    setSelectedPlantId(newId);
                    loadTelemetry(newId);
                  }}
                  onBackToOverview={() => setActiveView("plant_overview")}
                />
              </div>
            )}
          </main>
        </div>
      </div>}

      {/* ============================================================== */}
      {/* 2. DEDICATED NATIVE MOBILE VIEW (< md breakpoint < 768px)      */}
      {/*    100% Strict Visual & Functional Parity with Mobile Images   */}
      {/* ============================================================== */}
      {desktop === false && <div className="block md:hidden z-10 w-full min-h-screen">
        <div key={`mobile-content-${activeView}`} className="w-full min-h-screen">
          {activeView === "plant_overview" ? (
            <SolisMobilePlantList
              plants={overviewPlants}
              loading={overviewLoading}
              loadFailed={overviewError}
              retry={() => loadOverviewData(true)}
              onSelectPlant={(plantId) => handleSelectPlant(plantId)}
              onCreatePlant={() => setIsCreatePlantOpen(true)}
              onNavigateTab={(tab) => navigateToView(tab as any)}
              activeView={activeView}
            />
          ) : activeView === "om_alarms" || activeView === "om_alerts" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisOMAlarmsPage
                initialCategory={activeView === "om_alarms" ? "Alarm" : "Alert"}
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  navigateToView("device_overview");
                }}
              />
            </div>
          ) : activeView === "om_noc" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24"><NocAlertManager /></div>
          ) : activeView === "report_plant" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisPlantReportView
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  loadTelemetry(plantId);
                  navigateToView("plant_detail");
                }}
              />
            </div>
          ) : activeView === "report_inverter" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisInverterReportView
                onSelectInverter={(sn) => {
                  setDeviceInitialTab("Inverter");
                  setDeviceInitialSn(sn);
                  setDeviceInitialDetailMode("inverter");
                  navigateToView("device_overview");
                }}
              />
            </div>
          ) : activeView === "report_unified" ? (
            <div className="min-h-screen bg-[#f7f9fa] p-3 pb-24">
              <SolisUnifiedReportView />
            </div>
          ) : activeView === "report_pv" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisPvReportView />
            </div>
          ) : activeView === "report_3d" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <Solis3DReportView />
            </div>
          ) : activeView === "report_battery" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisBatteryReportView
                onSeeAllAlarms={() => navigateToView("om_alarms")}
                onSelectBattery={(sn) => {
                  setDeviceInitialTab("Battery");
                  setDeviceInitialSn(sn);
                  setDeviceInitialDetailMode("battery");
                  navigateToView("device_overview");
                }}
              />
            </div>
          ) : activeView === "device_overview" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <div className="mb-3 flex items-center justify-between">
                <button
                  onClick={() => navigateToView("plant_overview")}
                  className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-gray-50 flex items-center gap-1.5"
                >
                  ← Back to Overview
                </button>
              </div>
              <SolisDeviceOverviewPage
                plants={plantsList}
                onBackFromPlantDevice={deviceFromPlant ? backToPlantDevices : undefined}
                sourcePlant={deviceFromPlant ? { id: selectedPlantId, name: plantsList.find(p => p.id === selectedPlantId)?.name ?? selectedPlantId } : undefined}
                initialTab={deviceInitialTab}
                initialSn={deviceInitialSn}
                initialDetailMode={deviceInitialDetailMode}
                onSelectPlant={(plantId) => {
                  setSelectedPlantId(plantId);
                  loadTelemetry(plantId);
                  navigateToView("plant_detail");
                }}
                onSelectPlantByName={(name) => {
                  const match = plantsList.find((p) =>
                    p.name.toLowerCase().includes(name.toLowerCase())
                  );
                  if (match) {
                    setSelectedPlantId(match.id);
                    loadTelemetry(match.id);
                    navigateToView("plant_detail");
                  } else {
                    navigateToView("plant_detail");
                  }
                }}
              />
            </div>
          ) : activeView === "settings" ? (
            <div className="p-3 bg-[#f7f9fa] min-h-screen pb-24">
              <SolisSettingsPage />
            </div>
          ) : (
            <SolisMobilePlantDetail
              onOpenDevice={openPlantDevice}
              selectedPlantId={selectedPlantId}
              plantsList={plantsList}
              initialTab={returnToDeviceTab ? "Device" : tabParam}
              onSelectPlant={(plantId) => handleSelectPlant(plantId)}
              onBack={() => navigateToView("plant_overview")}
            />
          )}
        </div>

        {/* Global Floating Bottom Navbar for ALL Mobile Pages (outside transform context) */}
        {activeView !== "plant_detail" && (
          <SolisMobileBottomNav
            activeView={activeView}
            onNavigateTab={(tab) => navigateToView(tab as any)}
          />
        )}
      </div>}

      {/* Create Plant Information Modal */}
      <CreatePlantModal
        isOpen={isCreatePlantOpen}
        onClose={() => setIsCreatePlantOpen(false)}
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<DashboardBootScreen />}>
      <SolisCloudDashboard />
    </Suspense>
  );
}

