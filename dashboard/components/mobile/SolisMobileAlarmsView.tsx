"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import SolisAlarmDetailModal from "../SolisAlarmDetailModal";

interface SolisMobileAlarmsViewProps {
  alarmsData: any;
  plantName?: string;
  onViewDevice?: (deviceSn: string) => void;
}

export default function SolisMobileAlarmsView({
  alarmsData,
  plantName = "P2G 50KW",
  onViewDevice,
}: SolisMobileAlarmsViewProps) {
  const [activeTab, setActiveTab] = useState<"Current" | "History" | "Alerts">("Current");
  const [selectedAlarmForModal, setSelectedAlarmForModal] = useState<any | null>(null);

  const rawRecords = alarmsData?.records || [];

  const displayedAlarms = rawRecords.filter((alarm: any) => {
    const resolved = String(alarm.state) === "2" || /recover|resolv|clear/i.test(alarm.stateStr || "") || Boolean(alarm.alarmEndTimeStr);
    return activeTab === "Alerts" ? alarm.isAlert : activeTab === "History" ? resolved : !resolved;
  });

  const searchParams = useSearchParams();
  const modalParam = searchParams.get("modal");
  const codeParam = searchParams.get("alarmCode");

  useEffect(() => {
    if (modalParam === "alarm" || codeParam) {
      const match = displayedAlarms.find((a: any) => codeParam ? a.alarmCode === codeParam : true);
      if (match) handleAlarmCardClick(match);
    }
  }, [modalParam, codeParam]);

  const handleAlarmCardClick = (item: any) => {
    setSelectedAlarmForModal({
      id: item.id || item.alarmCode,
      alarmCode: item.alarmCode,
      alarmName: item.alarmMsg || item.name || "System Alarm",
      severity: item.severity || (item.alarmLevel === "2" ? "Warning" : "Notice"),
      deviceSn: item.alarmDeviceSn || item.deviceSn || "Serial unavailable",
      plantName: plantName,
      beginTime: item.alarmBeginTimeStr || "Time unavailable",
      endTime: item.alarmEndTimeStr,
      duration: item.duration || "Ongoing",
      status: item.stateStr || (activeTab === "Current" ? "Active" : "Recovered / Resolved"),
      advice: item.advice,
    });
  };

  return (
    <div className="noc-screen space-y-3.5 w-full max-w-full overflow-hidden">
      {/* 1. Header Filter Pills: Current | History + Filter Icon */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center bg-gray-100/70 p-0.5 rounded-xl border border-gray-100 text-xs">
          <button
            onClick={() => setActiveTab("Current")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === "Current"
                ? "border border-emerald-300 bg-white text-[#10b981] shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Current
          </button>
          <button
            onClick={() => setActiveTab("History")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === "History"
                ? "border border-emerald-300 bg-white text-[#10b981] shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            History
          </button>
        </div>

        <button type="button" onClick={() => setActiveTab("Alerts")} aria-pressed={activeTab === "Alerts"}
          className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs aria-pressed:text-emerald-700">
          Alerts
        </button>
      </div>

      {/* 2. Alarms List (Exact Solis Mobile Card Parity) */}
      <div className="noc-motion-list space-y-2.5 w-full">
        {displayedAlarms.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-xs text-slate-500">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
            <p className="font-semibold text-slate-700">{activeTab === "Current" ? "No active alarms" : activeTab === "Alerts" ? "No alerts recorded" : "No resolved alarms"}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{plantName}</p>
          </div>
        ) : (
          displayedAlarms.map((item: any) => {
            const isWarning =
              item.severity === "Warning" ||
              item.alarmLevel === "2" ||
              item.alarmMsg?.includes("UN-V") ||
              item.alarmMsg?.includes("OV-");

            return (
              <div
                key={item.id || item.alarmCode}
                onClick={() => handleAlarmCardClick(item)}
                className="noc-motion-card bg-white rounded-2xl border border-gray-100 shadow-2xs p-3.5 space-y-1.5 transition-all w-full box-border cursor-pointer hover:border-emerald-300 active:scale-[0.99]"
              >
                {/* Row 1: Badge + Alarm Code & Name + Red Indicator Dot */}
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        isWarning
                          ? "bg-emerald-50 text-[#10b981] border border-emerald-200"
                          : "bg-emerald-50 text-emerald-600 border border-emerald-200"
                      }`}
                    >
                      {isWarning ? "Warning" : "Info"}
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {item.alarmCode} | {item.alarmMsg || item.name}
                    </span>
                  </div>
                  <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                </div>

                {/* Row 2: Inverter Device SN */}
                <p className="text-[11px] text-slate-500">
                  {plantName} Inverter: {item.alarmDeviceSn || item.deviceSn || "Serial unavailable"}
                </p>

                {/* Row 3: Timestamp & Status */}
                <div className="flex items-center justify-between pt-0.5 w-full">
                  <span className="text-[10px] text-slate-400">
                    {item.alarmBeginTimeStr || "Time unavailable"}{item.alarmEndTimeStr ? " – " + item.alarmEndTimeStr : ""}
                  </span>
                  <span className="text-xs font-bold text-red-500 shrink-0">
                    {item.stateStr || "Active"}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Alarm Detail Modal */}
      <SolisAlarmDetailModal
        alarm={selectedAlarmForModal}
        isOpen={Boolean(selectedAlarmForModal)}
        onClose={() => setSelectedAlarmForModal(null)}
        onViewDevice={onViewDevice}
      />
    </div>
  );
}
