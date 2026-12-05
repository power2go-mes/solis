"use client";

import React, { useState } from "react";
import { Clock, Box } from "lucide-react";

interface SolisHousePowerFlowProps {
  solarKw?: number;
  loadKw?: number;
  batterySoc?: number;
  batteryKw?: number;
  batteryState?: string;
  gridKw?: number;
  dailyYieldKwh?: number;
  dailyChargeKwh?: number;
  dailyDischargeKwh?: number;
  isMobile?: boolean;
  onReload?: () => void;
  isLoading?: boolean;
}

export default function SolisHousePowerFlow({
  solarKw = 61.2,
  loadKw = 8.6,
  batterySoc = 63,
  batteryKw = 51.3,
  batteryState = "Charging",
  gridKw = 0.0,
  dailyYieldKwh = 112.7,
  dailyChargeKwh = 80.4,
  dailyDischargeKwh = 53.0,
  isMobile = false,
  onReload,
  isLoading = false,
}: SolisHousePowerFlowProps) {
  const [view3D, setView3D] = useState(true);

  const isPvActive = solarKw > 0.05;
  const isLoadActive = loadKw > 0.05;
  const isBatteryActive = Math.abs(batteryKw) > 0.05;
  const isBatteryCharging = batteryState.toLowerCase() === "charging" || batteryKw > 0.05;

  // Grid logic:
  // Exporting = solar power surplus sent to the grid (flow from house to grid)
  // Importing = grid supplying power to the house (flow from grid to house)
  const isGridActive = Math.abs(gridKw) > 0.05;
  const isGridExporting = gridKw >= 0.05; // Positive gridKw or default indicates solar surplus exporting to utility grid
  const isGridImporting = gridKw < -0.05;

  return (
    <div className={`relative w-full overflow-hidden transition-all select-none ${isMobile ? "rounded-[22px] bg-gradient-to-b from-[#e4e6e7] via-[#f7f8f9] via-30% to-[#f7f8f9] border border-white shadow-sm p-3" : "rounded-[22px] bg-gradient-to-b from-[#e4e6e7] via-[#f7f8f9] via-30% to-[#f7f8f9] border border-white shadow-[0_8px_30px_rgba(0,0,0,0.07)] p-3 sm:p-5"}`}>
      {/* Soft atmospheric sunbeam glow from top-left */}
      <div
        className="absolute top-0 left-0 w-[500px] h-[500px] pointer-events-none rounded-tl-3xl opacity-40"
        style={{
          background:
            "radial-gradient(ellipse at 15% 10%, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.2) 40%, rgba(255,255,255,0) 70%)",
        }}
      />

      {/* Top Right Card Controls */}
      <div className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 flex items-center gap-2 z-30">
        <button
          onClick={onReload}
          className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/90 hover:bg-white text-slate-700 hover:text-emerald-600 shadow-sm border border-white/95 backdrop-blur-xs flex items-center justify-center transition-all cursor-pointer active:scale-90"
          title="Reload house animation data"
        >
          <Clock className={`w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-700 hover:text-emerald-600 ${isLoading ? "animate-spin text-emerald-600" : ""}`} />
        </button>
      </div>

      {/* Main Layout: Left 3D Villa House with SVG Overlay & Right Metrics Card */}
      <div className={`relative z-10 grid grid-cols-1 gap-4 items-center ${isMobile ? "lg:grid-cols-12" : "md:grid-cols-[minmax(0,1fr)_minmax(170px,24%)] md:pr-[5%]"}`}>
        {/* ======================================================== */}
        {/* 3D VILLA HOUSE & SVG ANIMATIONS (approx 8-9 cols)        */}
        {/* ======================================================== */}
        <div className={`relative w-full flex items-center justify-center ${isMobile ? "lg:col-span-8 xl:col-span-9" : "min-h-[400px] lg:min-h-[clamp(460px,29vw,540px)]"}`}>
          {/* Base Container maintaining aspect ratio 1024 x 576 */}
          <div className={`relative w-full max-w-[1080px] ${isMobile ? "aspect-[5/6] min-h-[320px] overflow-visible" : "h-[clamp(400px,29vw,540px)] overflow-visible"}`}>
            {/* House Image & Energy Flow SVG overlay - 3% left shift adjustment */}
            <div className={`absolute inset-0 w-full h-full transition-transform duration-300 origin-center ${isMobile ? "scale-[0.92]" : "scale-[0.72] -translate-x-[8%] translate-y-[3%]"}`}>
              {/* High-Resolution 3D Modern Villa Image */}
              <img
                src="/solis_generated_house_transparent.webp"
                alt="Solis 3D Villa High Res"
                className="w-full h-full object-contain object-center pointer-events-none select-none"
              />

              {/* SVG OVERLAY: Energy Flow Lines, Animated Pulses & Dotted Guidelines */}
              <svg
                viewBox="0 0 1024 576"
                className="absolute inset-0 w-full h-full pointer-events-none select-none"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
              <defs>
                {/* Amber Glow Filter for active energy dots and pulses */}
                <filter id="solisAmberGlow" x="-60%" y="-60%" width="220%" height="220%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* ---------------------------------------------------- */}
              {/* 1. DOTTED CALLOUT GUIDELINES (Grey dotted lines)      */}
              {/* ---------------------------------------------------- */}
              {/* PV Guideline: from PV callout down, across & drops onto roof panels */}
              <path
                d="M 140 105 L 140 155 L 470 155 L 470 205"
                stroke="#64748b"
                strokeWidth="1.8"
                strokeDasharray="3 3"
                opacity="0.72"
              />

              {/* Load Guideline: from Load callout down, across & drops to living room window */}
              <path
                d="M 260 105 L 260 155 L 580 155 L 580 295"
                stroke="#64748b"
                strokeWidth="1.8"
                strokeDasharray="3 3"
                opacity="0.72"
              />

              {/* Battery Guideline: from battery unit down to Battery callout */}
              <path
                d="M 480 445 L 480 475 L 140 475 L 140 500"
                stroke="#64748b"
                strokeWidth="1.8"
                strokeDasharray="3 3"
                opacity="0.72"
              />

              {/* Grid Guideline: from grid tower power line down to Grid callout */}
              <path
                d="M 320 445 L 320 485 L 260 485 L 260 500"
                stroke="#64748b"
                strokeWidth="1.8"
                strokeDasharray="3 3"
                opacity="0.72"
              />

              {/* ---------------------------------------------------- */}
              {/* 2. BASE PHYSICAL CONDUIT WIRES (Underlying paths)    */}
              {/* ---------------------------------------------------- */}
              {/* PV Roof Panels -> Inverter Top (x=516, y: 260 -> 316) */}
              <path
                id="wire-pv"
                d="M 516 260 L 516 316"
                stroke="#ffedd5"
                strokeWidth="2.5"
                strokeDasharray="3 3"
                opacity="0.75"
              />

              {/* Inverter Right -> Load Window (x: 526 -> 578, y=318) */}
              <path
                id="wire-load"
                d="M 526 318 L 578 318"
                stroke="#ffedd5"
                strokeWidth="2.5"
                strokeDasharray="3 3"
                opacity="0.75"
              />

              {/* Inverter Bottom -> Battery Pack (x: 516 -> 516 y: 358 -> 392, then L 492 392) */}
              <path
                id="wire-battery"
                d="M 516 358 L 516 392 L 492 392"
                stroke="#ffedd5"
                strokeWidth="2.5"
                strokeDasharray="3 3"
                opacity="0.75"
              />

              {/* Power Grid Line: Defined from Grid Tower (x: 272 y: 380) to House Inverter (x: 508 y: 345) */}
              <path
                id="wire-grid"
                d="M 272 380 C 310 405, 350 430, 420 435 C 460 438, 485 410, 508 345"
                stroke="#ffedd5"
                strokeWidth="2.5"
                strokeDasharray="3 3"
                opacity="0.7"
              />

              {/* ---------------------------------------------------- */}
              {/* 3. ACTIVE GLOWING DASHED OVERLAYS                    */}
              {/* ---------------------------------------------------- */}
              {isPvActive && (
                <path
                  d="M 516 260 L 516 316"
                  stroke="#f97316"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  className="flow-dash-forward"
                  filter="url(#solisAmberGlow)"
                />
              )}

              {isLoadActive && (
                <path
                  d="M 526 318 L 578 318"
                  stroke="#f97316"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  className="flow-dash-forward"
                  filter="url(#solisAmberGlow)"
                />
              )}

              {isBatteryActive && (
                <path
                  d="M 516 358 L 516 392 L 492 392"
                  stroke="#f97316"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  className={isBatteryCharging ? "flow-dash-forward" : "flow-dash-backward"}
                  filter="url(#solisAmberGlow)"
                />
              )}

              {isGridActive && (
                <path
                  d="M 272 380 C 310 405, 350 430, 420 435 C 460 438, 485 410, 508 345"
                  stroke="#f97316"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  className={isGridExporting ? "flow-dash-backward" : "flow-dash-forward"}
                  filter="url(#solisAmberGlow)"
                />
              )}

              {/* Living Room Window Ambient Warm Lighting Animation */}
              <rect x="560" y="295" width="40" height="45" rx="4" fill="#fef08a" opacity="0.22">
                <animate attributeName="opacity" values="0.22;0.42;0.22" dur="4.5s" repeatCount="indefinite" />
              </rect>
            </svg>
            </div>

            {/* Responsive callout connectors stay aligned independently of house scaling. */}
            <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <g fill="none" stroke="#85898b" strokeDasharray="2 3">
                  <path d={isMobile ? "M12 13V23H32V30" : "M27 14V22H33V30"} vectorEffect="non-scaling-stroke" />
                  <path d={isMobile ? "M49 13V23H62V31" : "M50 14V22H54V32"} vectorEffect="non-scaling-stroke" />
                  <path d={isMobile ? "M42 70V79H35V94" : "M38 78V81H53V91"} vectorEffect="non-scaling-stroke" />
                  <path d={isMobile ? "M65 67V76L73 79V94" : "M54 74V78L73 81V91"} vectorEffect="non-scaling-stroke" />
                </g>
            </svg>

            {/* ---------------------------------------------------- */}
            {/* 5. LIVE CALLOUT BADGES (Positioned exactly as in UI)  */}
            {/* ---------------------------------------------------- */}
            {/* Callout 1: PV (Top Left) */}
            <div
              className="absolute z-20 flex flex-col pointer-events-none"
              style={{ left: isMobile ? "calc(12% + 8px)" : "calc(27% + 8px)", top: isMobile ? "7%" : "12%" }}
            >
              <span className="text-[10px] sm:text-xs font-semibold text-slate-700 tracking-tight">
                PV
              </span>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-xl font-medium tabular-nums text-neutral-800" : "text-2xl font-medium tabular-nums text-neutral-800"}>
                  {solarKw.toFixed(1)}
                </span>
                <span className="text-[9px] sm:text-xs font-bold text-slate-600 ml-1">kW</span>
              </div>
            </div>

            {/* Callout 2: Load (Top Middle-Left) */}
            <div
              className="absolute z-20 flex flex-col pointer-events-none"
              style={{ left: isMobile ? "calc(49% + 8px)" : "calc(50% + 8px)", top: isMobile ? "7%" : "12%" }}
            >
              <span className="text-[10px] sm:text-xs font-semibold text-slate-700 tracking-tight">
                Load
              </span>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-xl font-medium tabular-nums text-neutral-800" : "text-2xl font-medium tabular-nums text-neutral-800"}>
                  {loadKw.toFixed(1)}
                </span>
                <span className="text-[9px] sm:text-xs font-bold text-slate-600 ml-1">kW</span>
              </div>
            </div>

            {/* Callout 3: Battery (Aligned vertically with PV on both PC & mobile) */}
            <div
              className="absolute z-20 flex flex-col items-start pointer-events-none"
              style={{ left: isMobile ? "calc(35% + 8px)" : "calc(53% + 8px)", top: isMobile ? "86%" : "83%" }}
            >
              <span className="text-[10px] sm:text-xs font-semibold text-slate-700 tracking-tight">
                Battery <strong className="text-emerald-600 font-bold ml-0.5">{batterySoc}%</strong>
              </span>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-xl font-medium tabular-nums text-neutral-800" : "text-2xl font-medium tabular-nums text-neutral-800"}>
                  {Math.abs(batteryKw).toFixed(1)}
                </span>
                <span className="text-[9px] sm:text-xs font-bold text-slate-600 ml-1">kW</span>
              </div>
              {/* Charging / Discharging / Idle pill button */}
              <span
                className={`hidden mt-0.5 sm:mt-1 px-1.5 sm:px-2.5 py-0.5 rounded-md text-[9px] sm:text-[11px] font-semibold border shadow-2xs ${
                  isBatteryCharging
                    ? "border-emerald-400 bg-emerald-50 text-emerald-600"
                    : isBatteryActive
                    ? "border-amber-400 bg-amber-50 text-amber-600"
                    : "border-slate-300 bg-white/90 text-slate-600"
                }`}
              >
                {batteryState || (isBatteryCharging ? "Charging" : isBatteryActive ? "Discharging" : "Idle")}
              </span>
            </div>

            {/* Callout 4: Grid (Aligned vertically with Load on both PC & mobile) */}
            <div
              className="absolute z-20 flex flex-col items-start pointer-events-none"
              style={{ left: "calc(73% + 8px)", top: isMobile ? "86%" : "83%" }}
            >
              <span className="text-[10px] sm:text-xs font-semibold text-slate-700 tracking-tight">
                Grid
              </span>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-xl font-medium tabular-nums text-neutral-800" : "text-2xl font-medium tabular-nums text-neutral-800"}>
                  {Math.abs(gridKw).toFixed(1)}
                </span>
                <span className="text-[9px] sm:text-xs font-bold text-slate-600 ml-1">kW</span>
              </div>
              {/* Exporting / Importing / Idle pill button matching Charging pill styling */}
              <span
                className={`hidden mt-0.5 sm:mt-1 px-1.5 sm:px-2.5 py-0.5 rounded-md text-[9px] sm:text-[11px] font-semibold border shadow-2xs ${
                  isGridExporting
                    ? "border-emerald-400 bg-emerald-50 text-emerald-600"
                    : isGridImporting
                    ? "border-blue-400 bg-blue-50 text-blue-600"
                    : "border-slate-300 bg-white/90 text-slate-600"
                }`}
              >
                {isGridExporting ? "Exporting" : isGridImporting ? "Importing" : "Idle"}
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* FLOATING WHITE ENERGY METRICS CARD (Right side)          */}
        {/* ======================================================== */}
        {!isMobile && <div className="flex justify-center">
          <div className="w-full max-w-[260px] bg-white/95 backdrop-blur-md rounded-2xl sm:rounded-3xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.06)] p-5 sm:p-6 flex flex-col justify-between space-y-5">
            {/* 1. Daily Yield */}
            <div>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono" : "text-3xl font-medium tabular-nums text-neutral-800"}>
                  {isMobile ? dailyYieldKwh.toFixed(2) : Number(dailyYieldKwh.toFixed(1))}
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-700 ml-1">kWh</span>
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">Daily Yield</p>
            </div>

            {/* 2. Daily Charge */}
            <div>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono" : "text-3xl font-medium tabular-nums text-neutral-800"}>
                  {isMobile ? dailyChargeKwh.toFixed(2) : Number(dailyChargeKwh.toFixed(1))}
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-700 ml-1">kWh</span>
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">Daily Charge</p>
            </div>

            {/* 3. Daily Discharge */}
            <div>
              <div className="flex items-baseline">
                <span className={isMobile ? "text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono" : "text-3xl font-medium tabular-nums text-neutral-800"}>
                  {isMobile ? dailyDischargeKwh.toFixed(2) : Number(dailyDischargeKwh.toFixed(1))}
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-700 ml-1">kWh</span>
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">Daily Discharge</p>
            </div>
          </div>
        </div>}
      </div>

      {/* Embedded CSS for smooth SVG dashed line flow animations */}
      <style jsx>{`
        @keyframes flowForward {
          from {
            stroke-dashoffset: 20;
          }
          to {
            stroke-dashoffset: 0;
          }
        }
        @keyframes flowBackward {
          from {
            stroke-dashoffset: 0;
          }
          to {
            stroke-dashoffset: 20;
          }
        }
        .flow-dash-forward {
          animation: flowForward 2.4s linear infinite;
        }
        .flow-dash-backward {
          animation: flowBackward 2.4s linear infinite;
        }
      `}</style>
    </div>
  );
}
