import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatReportNumber } from "./reportNumberFormat";

// -------------------------------------------------------------
// 1. PLANT REPORT TYPES & EXPORT
// -------------------------------------------------------------
export interface PlantPdfRow {
  id: string;
  name: string;
  capacityKwp: number;
  yieldKwh: number;
  chargeKwh: number;
  dischargeKwh: number;
  consumptionKwh: number;
  gridSoldKwh: number;
  gridPurchasedKwh: number;
  selfConsumptionPct?: number;
  specificYieldH?: number;
}

export interface ExportPlantReportPdfOptions {
  period: "Day" | "Month" | "Year";
  reportDate: string;
  selectedStationName: string;
  rows: PlantPdfRow[];
  chartDataUrl?: string | null;
}

export function buildPlantReportPdf({
  period,
  reportDate,
  selectedStationName,
  rows,
  chartDataUrl,
}: ExportPlantReportPdfOptions) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Clean white header without a colored banner.
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("P2G NOC - Plant Performance Report", 14, 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    "Automated Telemetry & Generation, Battery Storage, Consumption & Grid Energy Breakdown",
    14,
    17
  );

  // Metadata row
  doc.setTextColor(51, 65, 85);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Filter Period:", 14, 30);
  doc.setFont("helvetica", "normal");
  doc.text(period.toUpperCase(), 38, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Report Date:", 75, 30);
  doc.setFont("helvetica", "normal");
  doc.text(reportDate, 98, 30);
  doc.setFont("helvetica", "bold");
  doc.text("Fleet:", 151, 30);
  doc.setFont("helvetica", "normal");
  doc.text(`${rows.length} plants`, 166, 30);
  doc.setFont("helvetica", "bold");
  doc.text("Capacity:", 205, 30);
  doc.setFont("helvetica", "normal");
  doc.text(`${Math.round(rows.reduce((sum, r) => sum + Number(r.capacityKwp || 0), 0))} kWp`, 224, 30);

  const totals = rows.reduce((a, r) => ({
    yield: a.yield + Number(r.yieldKwh || 0),
    consumption: a.consumption + Number(r.consumptionKwh || 0),
    charge: a.charge + Number(r.chargeKwh || 0),
    discharge: a.discharge + Number(r.dischargeKwh || 0),
    imp: a.imp + Number(r.gridPurchasedKwh || 0),
    exp: a.exp + Number(r.gridSoldKwh || 0),
  }), { yield: 0, consumption: 0, charge: 0, discharge: 0, imp: 0, exp: 0 });
  const cards = [["PV Yield", totals.yield, [245, 158, 11]], ["Consumption", totals.consumption, [124, 58, 237]], ["Charge", totals.charge, [16, 185, 129]], ["Discharge", totals.discharge, [13, 148, 136]], ["Grid Import", totals.imp, [71, 85, 105]], ["Grid Export", totals.exp, [2, 132, 199]]] as const;
  cards.forEach(([label, value, color], i) => {
    const x = 14 + (i % 3) * 91, y = 38 + Math.floor(i / 3) * 22;
    doc.setFillColor(248, 250, 252); doc.roundedRect(x, y, 83, 19, 2, 2, "F");
    doc.setFillColor(color[0], color[1], color[2]); doc.rect(x, y, 2, 17, "F");
    doc.setTextColor(71, 85, 105); doc.setFontSize(8); doc.setFont("helvetica", "normal"); doc.text(label, x + 6, y + 7);
    doc.setTextColor(15, 23, 42); doc.setFontSize(14); doc.setFont("helvetica", "bold"); doc.text(`${Math.round(value)} kWh`, x + 6, y + 15);
  });
  const drawBars = (title: string, field: "yieldKwh" | "consumptionKwh" | "gridPurchasedKwh" | "dischargeKwh" | "efficiencyPct", x: number, color: [number, number, number], yStart = 94) => {
    const metric = (r: PlantPdfRow) => field === "efficiencyPct"
      ? (Number(r.capacityKwp) > 0 ? Number(r.yieldKwh || 0) / (Number(r.capacityKwp) * 4) * 100 : 0)
      : Number(r[field] || 0);
    const top = [...rows].sort((a, b) => metric(b) - metric(a)).slice(0, 5);
    const max = Math.max(...top.map(metric), 1);
    doc.setTextColor(30, 41, 59); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(title, x, yStart - 7);
    top.forEach((r, i) => {
      const y = yStart + i * 10, value = metric(r);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(71, 85, 105);
      doc.text(String(r.name).slice(0, 22), x, y + 4);
      doc.setFillColor(226, 232, 240); doc.roundedRect(x + 40, y, 50, 6, 1, 1, "F");
      doc.setFillColor(color[0], color[1], color[2]); doc.roundedRect(x + 40, y, Math.max(1, value / max * 50), 6, 1, 1, "F");
      doc.setTextColor(30, 41, 59); doc.text(`${Math.round(value)}${field === "efficiencyPct" ? "%" : " kWh"}`, x + 93, y + 4);
    });
  };
  drawBars("Top 5 Efficiency", "efficiencyPct", 14, [16, 122, 67]);
  drawBars("Top 5 Consumption", "consumptionKwh", 151, [124, 58, 237]);
  drawBars("Top 5 Grid Import", "gridPurchasedKwh", 14, [71, 85, 105], 158);
  drawBars("Top 5 Discharge", "dischargeKwh", 151, [13, 148, 136], 158);
  // Keep the first page clean; pagination is shown only on detail pages.
  doc.addPage("a4", "landscape");

  // Table Data (No duplicate green KPI box, no redundant total summary row)
  // Keep units in the column headings and values compact.
  const yieldUnit = period === "Month" || period === "Year" ? "MWh" : "kWh";
  const tableData = rows.map((r) => [
    r.name,
    formatReportNumber(r.capacityKwp),
    formatReportNumber(
      yieldUnit === "MWh" ? r.yieldKwh / 1000 : r.yieldKwh
    ),
    formatReportNumber(r.chargeKwh),
    formatReportNumber(r.dischargeKwh),
    formatReportNumber(r.consumptionKwh),
    formatReportNumber(r.gridPurchasedKwh),
    formatReportNumber(r.gridSoldKwh),
  ]);

  autoTable(doc, {
    startY: 20,
    head: [
      [
        "Plant Name",
        "Capacity (kWp)",
        `${period} Yield (${yieldUnit})`,
        "Charge (kWh)",
        "Discharge (kWh)",
        "Consumption (kWh)",
        "Grid Import (kWh)",
        "Grid Export (kWh)",
      ],
    ],
    body: tableData,
    theme: "striped",
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
      halign: "center",
    },
    bodyStyles: {
      fontSize: 7,
      textColor: [30, 41, 59],
      cellPadding: 1.7,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 55, halign: "left", fontStyle: "bold" },
      1: { cellWidth: 28, halign: "center" },
      2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
      3: { cellWidth: 30, halign: "center" },
      4: { cellWidth: 30, halign: "center" },
      5: { cellWidth: 32, halign: "center" },
      6: { cellWidth: 31, halign: "center" },
      7: { cellWidth: 31, halign: "center" },
    },
    margin: { left: 14, right: 14 },
    didDrawPage: (data) => {
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(`P2G NOC - Plant Detail Table - ${reportDate}${data.pageNumber > 2 ? " (Continued)" : ""}`, 14, 9);
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Page ${data.pageNumber} | P2G-CLOUD Intelligent Energy Monitoring`,
        pageWidth / 2,
        doc.internal.pageSize.getHeight() - 7,
        { align: "center" }
      );
    },
  });

  // Embed chart image cleanly below table or on Page 2
  if (chartDataUrl) {
    try {
      const finalY = (doc as any).lastAutoTable?.finalY || 100;
      const chartWidth = pageWidth - 28;
      const chartHeight = 85;

      if (pageHeight - finalY < 95) {
        doc.addPage("a4", "landscape");
        doc.setFillColor(16, 122, 67);
        doc.rect(0, 0, pageWidth, 15, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(`P2G-CLOUD Plant Performance - ${period} Visual Curves & Timeline Chart`, 14, 10);

        doc.setTextColor(30, 41, 59);
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text(`${period} Performance & Generation Curves (${selectedStationName})`, 14, 25);
        doc.addImage(chartDataUrl, "PNG", 14, 28, chartWidth, chartHeight);
      } else {
        doc.setTextColor(30, 41, 59);
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.text(`${period} Performance & Generation Curves (${selectedStationName})`, 14, finalY + 8);
        doc.addImage(chartDataUrl, "PNG", 14, finalY + 11, chartWidth, Math.min(chartHeight, pageHeight - finalY - 22));
      }
    } catch (chartErr) {
      console.warn("Could not embed chart image in PDF:", chartErr);
    }
  }

  const cleanDate = reportDate.replace(/[^0-9-]/g, "");
  return doc;
}

export function exportPlantReportToPdf(options: ExportPlantReportPdfOptions) {
  const doc = buildPlantReportPdf(options);
  const cleanDate = options.reportDate.replace(/[^0-9-]/g, "");
  doc.save(`P2G_CLOUD_Plant_Report_${options.period}_${cleanDate}.pdf`);
}

// -------------------------------------------------------------
// 2. INVERTER REPORT TYPES & EXPORT
// -------------------------------------------------------------
export interface InverterPdfRow {
  sn: string;
  plantName: string;
  model: string;
  ratedPowerKw: number;
  yieldKwh: number;
  pv1Voltage: number | null;
  pv2Voltage: number | null;
  temperatureC: number | null;
  efficiencyPct: number | null;
  status: string;
}

export interface ExportInverterReportPdfOptions {
  period: "Day" | "Month" | "Year";
  reportDate: string;
  selectedSn: string;
  rows: InverterPdfRow[];
  chartDataUrl?: string | null;
}

export function exportInverterReportToPdf({
  period,
  reportDate,
  selectedSn,
  rows,
  chartDataUrl,
}: ExportInverterReportPdfOptions) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFillColor(16, 122, 67);
  doc.rect(0, 0, pageWidth, 22, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("P2G-CLOUD Inverter Performance & Telemetry Report", 14, 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("DC Bus Telemetry, Conversion Efficiency, Thermal Behavior & Uptime Metrics", 14, 17);

  doc.setTextColor(51, 65, 85);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Filter Period:", 14, 30);
  doc.setFont("helvetica", "normal");
  doc.text(period.toUpperCase(), 38, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Report Date:", 75, 30);
  doc.setFont("helvetica", "normal");
  doc.text(reportDate, 98, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Inverter Scope:", 135, 30);
  doc.setFont("helvetica", "normal");
  doc.text(selectedSn === "All" ? "All Inverters" : selectedSn, 160, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Generated At:", 220, 30);
  doc.setFont("helvetica", "normal");
  const genTime = new Intl.DateTimeFormat("en-PK", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
  doc.text(genTime, 245, 30);

  const tableData = rows.map((r) => [
    r.sn,
    r.plantName,
    r.model,
    `${formatReportNumber(r.ratedPowerKw)} kW`,
    period === "Month" || period === "Year"
      ? `${formatReportNumber(r.yieldKwh / 1000)} MWh`
      : `${formatReportNumber(r.yieldKwh)} kWh`,
    r.pv1Voltage == null ? "—" : `${formatReportNumber(r.pv1Voltage)} V`,
    r.pv2Voltage == null ? "—" : `${formatReportNumber(r.pv2Voltage)} V`,
    r.temperatureC == null ? "—" : `${formatReportNumber(r.temperatureC)}°C`,
    r.efficiencyPct == null ? "—" : `${formatReportNumber(r.efficiencyPct)}%`,
    r.status,
  ]);

  autoTable(doc, {
    startY: 35,
    head: [
      [
        "Inverter SN",
        "Plant Name",
        "Model",
        "Rated Power",
        `${period} Yield`,
        "PV1 Volts",
        "PV2 Volts",
        "Temp",
        "Efficiency",
        "Status",
      ],
    ],
    body: tableData,
    theme: "striped",
    headStyles: {
      fillColor: [16, 122, 67],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
      halign: "center",
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 41, 59],
      cellPadding: 2.5,
    },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: {
      0: { cellWidth: 35, halign: "left", fontStyle: "bold" },
      1: { cellWidth: 42, halign: "left" },
      2: { cellWidth: 28, halign: "center" },
      3: { cellWidth: 25, halign: "right" },
      4: { cellWidth: 28, halign: "right", fontStyle: "bold" },
      5: { cellWidth: 22, halign: "right" },
      6: { cellWidth: 22, halign: "right" },
      7: { cellWidth: 20, halign: "right" },
      8: { cellWidth: 22, halign: "right" },
      9: { cellWidth: 22, halign: "center" },
    },
    margin: { left: 14, right: 14 },
    didDrawPage: (data) => {
      const pageCount = (doc.internal as any).getNumberOfPages
        ? (doc.internal as any).getNumberOfPages()
        : doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Page ${data.pageNumber} of ${pageCount} | P2G-CLOUD Intelligent Inverter Monitoring`,
        pageWidth / 2,
        doc.internal.pageSize.getHeight() - 7,
        { align: "center" }
      );
    },
  });

  if (chartDataUrl) {
    try {
      const finalY = (doc as any).lastAutoTable?.finalY || 100;
      const chartWidth = pageWidth - 28;
      const chartHeight = 85;

      if (pageHeight - finalY < 95) {
        doc.addPage("a4", "landscape");
        doc.setFillColor(16, 122, 67);
        doc.rect(0, 0, pageWidth, 15, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(`P2G-CLOUD Inverter Performance - Output Power & Thermal Curve`, 14, 10);

        doc.setTextColor(30, 41, 59);
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text(`Inverter AC Output Power & Temperature Profiles (${selectedSn})`, 14, 25);
        doc.addImage(chartDataUrl, "PNG", 14, 28, chartWidth, chartHeight);
      } else {
        doc.setTextColor(30, 41, 59);
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.text(`Inverter AC Output Power & Temperature Profiles (${selectedSn})`, 14, finalY + 8);
        doc.addImage(chartDataUrl, "PNG", 14, finalY + 11, chartWidth, Math.min(chartHeight, pageHeight - finalY - 22));
      }
    } catch (chartErr) {
      console.warn("Could not embed chart image in PDF:", chartErr);
    }
  }

  const cleanDate = reportDate.replace(/[^0-9-]/g, "");
  doc.save(`P2G_CLOUD_Inverter_Report_${period}_${cleanDate}.pdf`);
}

// -------------------------------------------------------------
// 3. BATTERY REPORT TYPES & EXPORT
// -------------------------------------------------------------
export interface BatteryPdfRow {
  sn: string;
  plantName: string;
  nominalCapacity: string;
  dailyChargeKwh: number | null;
  dailyDischargeKwh: number | null;
  dailyCycles: number | null;
  currentSocPct: number | null;
  healthSohPct: number | null;
  temperatureC: number | null;
  batteryStatus: string;
}

export interface ExportBatteryReportPdfOptions {
  period: "Day" | "Month" | "Year" | "Range";
  reportDate: string;
  selectedSn: string;
  rows: BatteryPdfRow[];
  chartDataUrl?: string | null;
}

export function exportBatteryReportToPdf({
  period,
  reportDate,
  selectedSn,
  rows,
  chartDataUrl,
}: ExportBatteryReportPdfOptions) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFillColor(16, 122, 67);
  doc.rect(0, 0, pageWidth, 22, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("P2G-CLOUD Battery Storage & Health Report", 14, 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Energy Throughput, SOC Trajectory, Cycle Count, Thermal & SOH Diagnostics", 14, 17);

  doc.setTextColor(51, 65, 85);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Filter Period:", 14, 30);
  doc.setFont("helvetica", "normal");
  doc.text(period.toUpperCase(), 38, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Report Date:", 75, 30);
  doc.setFont("helvetica", "normal");
  doc.text(reportDate, 98, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Battery Scope:", 135, 30);
  doc.setFont("helvetica", "normal");
  doc.text(selectedSn === "All" ? "All Battery Packs" : selectedSn, 160, 30);

  doc.setFont("helvetica", "bold");
  doc.text("Generated At:", 220, 30);
  doc.setFont("helvetica", "normal");
  const genTime = new Intl.DateTimeFormat("en-PK", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
  doc.text(genTime, 245, 30);

  const tableData = rows.map((r) => [
    r.sn,
    r.plantName,
    r.nominalCapacity,
    r.dailyChargeKwh == null ? "—" : `${formatReportNumber(r.dailyChargeKwh)} kWh`,
    r.dailyDischargeKwh == null ? "—" : `${formatReportNumber(r.dailyDischargeKwh)} kWh`,
    r.dailyCycles == null ? "—" : formatReportNumber(r.dailyCycles),
    r.currentSocPct == null ? "—" : `${Math.round(r.currentSocPct)}%`,
    r.healthSohPct == null ? "—" : `${Math.round(r.healthSohPct)}%`,
    r.temperatureC == null ? "—" : `${Math.round(r.temperatureC)}°C`,
    r.batteryStatus,
  ]);

  autoTable(doc, {
    startY: 35,
    head: [
      [
        "Battery SN",
        "Plant Name",
        "Capacity",
        "Est. Charge",
        "Est. Discharge",
        "Cycles",
        "SOC %",
        "SOH %",
        "Temp",
        "Status",
      ],
    ],
    body: tableData,
    theme: "striped",
    headStyles: {
      fillColor: [16, 122, 67],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
      halign: "center",
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 41, 59],
      cellPadding: 2.5,
    },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: {
      0: { cellWidth: 42, halign: "left", fontStyle: "bold" },
      1: { cellWidth: 45, halign: "left" },
      2: { cellWidth: 26, halign: "center" },
      3: { cellWidth: 28, halign: "right", fontStyle: "bold" },
      4: { cellWidth: 28, halign: "right" },
      5: { cellWidth: 20, halign: "center" },
      6: { cellWidth: 20, halign: "right" },
      7: { cellWidth: 20, halign: "right" },
      8: { cellWidth: 20, halign: "right" },
      9: { cellWidth: 20, halign: "center" },
    },
    margin: { left: 14, right: 14 },
    didDrawPage: (data) => {
      const pageCount = (doc.internal as any).getNumberOfPages
        ? (doc.internal as any).getNumberOfPages()
        : doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Page ${data.pageNumber} of ${pageCount} | P2G-CLOUD Intelligent Battery Diagnostics`,
        pageWidth / 2,
        doc.internal.pageSize.getHeight() - 7,
        { align: "center" }
      );
    },
  });

  if (chartDataUrl) {
    try {
      const finalY = (doc as any).lastAutoTable?.finalY || 100;
      const chartWidth = pageWidth - 28;
      const chartHeight = 85;

      if (pageHeight - finalY < 95) {
        doc.addPage("a4", "landscape");
        doc.setFillColor(16, 122, 67);
        doc.rect(0, 0, pageWidth, 15, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(`P2G-CLOUD Battery Performance - Power & SOC Trajectory`, 14, 10);

        doc.setTextColor(30, 41, 59);
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text(`Battery Charge/Discharge Power & SOC Curve (${selectedSn})`, 14, 25);
        doc.addImage(chartDataUrl, "PNG", 14, 28, chartWidth, chartHeight);
      } else {
        doc.setTextColor(30, 41, 59);
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.text(`Battery Charge/Discharge Power & SOC Curve (${selectedSn})`, 14, finalY + 8);
        doc.addImage(chartDataUrl, "PNG", 14, finalY + 11, chartWidth, Math.min(chartHeight, pageHeight - finalY - 22));
      }
    } catch (chartErr) {
      console.warn("Could not embed chart image in PDF:", chartErr);
    }
  }

  const cleanDate = reportDate.replace(/[^0-9-]/g, "");
  doc.save(`P2G_CLOUD_Battery_Report_${period}_${cleanDate}.pdf`);
}
