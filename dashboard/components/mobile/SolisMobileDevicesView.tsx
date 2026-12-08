"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import SolisRecordedDeviceDetails from "../SolisRecordedDeviceDetails";
import {
  LayoutGrid,
  List,
} from "lucide-react";

interface SolisMobileDevicesViewProps {
  stationId: string;
  devices: any;
  plantName?: string;
  plantId?: string;
  onOpenDevice?: (type: "Inverter" | "Battery" | "Datalogger" | "Meter", sn: string) => void;
}

export default function SolisMobileDevicesView({
  stationId,
  devices,
  plantName = "P2G 50KW",
  plantId = "3212F1",
  onOpenDevice,
}: SolisMobileDevicesViewProps) {
  const searchParams = useSearchParams();
  const modalParam = searchParams.get("modal");
  const snParam = searchParams.get("sn");

  const [filterType, setFilterType] = useState<"All" | "Inverter" | "Battery" | "Datalogger" | "Meter">("All");
  const [isGridMode, setIsGridMode] = useState<boolean>(true);
  const [activeDetailDevice, setActiveDetailDevice] = useState<any | null>(null);
  const allDevices = [
    ["Inverter", devices?.inverters, "/images/solis_inverter_card.jpg"],
    ["Battery", devices?.batteries, "/images/solis_battery_card.jpg"],
    ["Datalogger", devices?.dataloggers, "/images/solis_datalogger_card.jpg"],
    ["Meter", devices?.meters, "/images/solis_meter_card.jpg"],
  ].flatMap(([type, items, image]) => (Array.isArray(items) ? items : [])
    .filter(item => item.sn)
    .map(item => ({ ...item, id: type + ":" + item.sn, type, image,
      name: item.name || type, status: item.status })));

  const displayedDevices = allDevices.filter((d) => {
    if (filterType === "All") return true;
    return d.type === filterType;
  });

  useEffect(() => {
    if (modalParam === "settings" || modalParam === "details") {
      if (allDevices.length > 0) {
        const match = allDevices.find((d) => snParam ? d.sn === snParam : d.type === "Inverter");
        if (match) setActiveDetailDevice(match);
      }
    }
  }, [modalParam, snParam, allDevices.length]);

  const handleDeviceClick = (item: any) => {
    if (onOpenDevice) onOpenDevice(item.type, item.sn);
    else setActiveDetailDevice(item);
  };

  if (activeDetailDevice?.type === "Battery" || activeDetailDevice?.type === "Inverter") {
    return <SolisRecordedDeviceDetails
      key={activeDetailDevice.sn}
      stationId={stationId}
      plantName={plantName}
      plantId={plantId}
      serial={activeDetailDevice.sn}
      kind={activeDetailDevice.type === "Battery" ? "battery" : "inverter"}
      image={activeDetailDevice.image}
      onBack={() => setActiveDetailDevice(null)}
    />;
  }

  if (activeDetailDevice) {
    return (
      <section className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4">
        <button type="button" onClick={() => setActiveDetailDevice(null)} className="text-sm font-semibold">← Devices</button>
        <h2 className="text-lg font-semibold">{activeDetailDevice.name}</h2>
        <p className="text-sm text-slate-600">{plantName} · {plantId}</p>
        <dl className="space-y-2 text-sm">
          <div><dt>Serial number</dt><dd className="break-all">{activeDetailDevice.sn}</dd></div>
          {activeDetailDevice.status && <div><dt>Status</dt><dd>{activeDetailDevice.status}</dd></div>}
        </dl>
      </section>
    );
  }

  return (
    <div className="noc-screen space-y-4">
      {/* 1. Filter Pills & Grid Toggle */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-medium">
          {(["All", "Inverter", "Battery", "Datalogger", "Meter"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilterType(tab)}
              className={`px-3 py-1 rounded-full text-xs transition-all ${
                filterType === tab
                  ? "border border-emerald-300 bg-emerald-50/70 text-[#10b981] font-bold shadow-2xs"
                  : "border border-gray-100 bg-white text-slate-500 hover:bg-gray-50"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <button
          onClick={() => setIsGridMode(!isGridMode)}
          className="p-1.5 rounded-lg border border-gray-100 bg-white text-slate-600 hover:text-slate-900"
          title="Toggle Grid / List view"
        >
          {isGridMode ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
        </button>
      </div>

      {/* 2. Device Cards Grid (Exact 2-Col Solis Mobile Parity) */}
      <div className={`noc-motion-list ${isGridMode ? "grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" : "space-y-2.5"}`}>
        {displayedDevices.length === 0 && <p role="status" className="col-span-full rounded-xl bg-white p-4 text-sm">No {filterType === "All" ? "devices" : filterType.toLowerCase() + " devices"} recorded for {plantName}.</p>}
        {displayedDevices.map((item) => (
          <button
            type="button"
            key={item.id}
            onClick={() => handleDeviceClick(item)}
            className="noc-motion-card bg-white rounded-2xl border border-gray-100 shadow-2xs p-3 flex flex-col justify-between relative hover:border-emerald-300 transition-all cursor-pointer group active:scale-[0.99]"
          >
            {/* Thumbnail Image */}
            <div className="py-2 flex items-center justify-center">
              <div className="w-24 h-24 relative">
                <Image
                  src={item.image}
                  alt={item.name}
                  fill
                  className="object-contain"
                  unoptimized
                />
              </div>
            </div>

            {/* Bottom Meta */}
            <div className="pt-2 border-t border-gray-50">
              <div className="flex items-center gap-1.5 flex-wrap">
                {item.status && <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    item.status === "Warning"
                      ? "bg-emerald-50 text-[#10b981] border border-emerald-200"
                      : "bg-emerald-50 text-emerald-600 border border-emerald-200"
                  }`}
                >
                  {item.status}
                </span>}
                <span className="text-xs font-bold text-slate-900">{item.name}</span>
              </div>
              <p className="text-[10px] text-slate-400 font-mono truncate mt-1">
                SN:{item.sn}
              </p>
            </div>
          </button>
        ))}
      </div>

    </div>
  );
}
