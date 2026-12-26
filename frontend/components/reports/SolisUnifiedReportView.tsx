"use client";

import SolisPlantReportView from "@/components/reports/SolisPlantReportView";
import SolisInverterReportView from "@/components/reports/SolisInverterReportView";
import SolisBatteryReportView from "@/components/reports/SolisBatteryReportView";

export default function SolisUnifiedReportView() {
  return (
      <div className="noc-screen">
      <SolisBatteryReportView renderPreviewReport={(report, station, date) => {
        const key = JSON.stringify([station, date]);
        return report === "Plant"
          ? <SolisPlantReportView key={key} initialStationId={station || "All"} initialDate={date} />
          : <SolisInverterReportView key={key} stationId={station || undefined} initialDate={date} />;
      }} />
      </div>
  );
}
