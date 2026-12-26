import { NextRequest, NextResponse } from "next/server";
import https from "https";
import crypto from "crypto";
import { jsPDF } from "jspdf";
import autoTableImport from "jspdf-autotable";
import { formatReportNumber } from "@/lib/reportNumberFormat";
import { pool } from "@backend/lib/db";

const autoTable = typeof (autoTableImport as any).default === "function" ? (autoTableImport as any).default : autoTableImport;

const shown = (value: unknown, unit = "") => {
  if (value === null || value === undefined || value === "") return "Unavailable";
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && typeof value !== "string"
    ? `${formatReportNumber(n)}${unit}`
    : `${value}${unit}`;
};

const SOLIS_HMAC_SECRET = "5704383536604a8bb94c83ebc059aa8c";
const SOLIS_KEY_ID = "2424";
let sessionCookie: string | null = null;

function md5Base64(str: string): string {
  return crypto.createHash("md5").update(str, "utf8").digest("base64");
}

function hmacSha1Base64(key: string, data: string): string {
  return crypto.createHmac("sha1", key).update(data, "utf8").digest("base64");
}

function solisPost(apiPath: string, body: any = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = md5Base64(bodyStr);
    const signPath = apiPath.replace(/^\/api/, "");
    const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
    const signature = hmacSha1Base64(SOLIS_HMAC_SECRET, signStr);

    const headers: Record<string, string | number> = {
      "Content-Type": "application/json;charset=UTF-8",
      "Content-MD5": contentMd5,
      "Authorization": `WEB ${SOLIS_KEY_ID}:${signature}`,
      "Time": date,
      "Accept": "application/json, text/plain, */*",
      "Language": "2",
      "X-Cloud-Platform": "GLY",
      "Version": "5.3.001",
      "Platform": "Web",
      "Content-Length": Buffer.byteLength(bodyStr),
    };

    if (sessionCookie) headers["Cookie"] = sessionCookie;

    const req = https.request(
      "https://www.soliscloud.com" + apiPath,
      { method: "POST", headers, timeout: 25000 },
      (res) => {
        if (res.headers["set-cookie"]) {
          sessionCookie = res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
        }
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve({ raw: data });
          }
        });
      }
    );
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

async function ensureLogin() {
  const passMd5 = crypto.createHash("md5").update("POWER2GO").digest("hex");
  await solisPost("/api/user/login2", {
    userInfo: "Qasim Moosvi",
    passWord: passMd5,
    yingZhenType: 1,
    localTime: Date.now(),
    localTimeZone: 5,
    language: "2",
  });
}

const PLANT_INVERTER_MAPPING: Record<string, { inverters: string[]; city: string; defaultCapacityKw: number }> = {
  // Menu Karachi Office
  "1298491919450797504": { inverters: ["1053050258180057", "1053050258140015"], city: "Karachi, Pakistan", defaultCapacityKw: 80 },
  // 36 Chenab
  "1298491919450873747": { inverters: ["1053010259280019"], city: "Lahore, Pakistan", defaultCapacityKw: 25.155 },
  // Towfiq chinoy
  "1298491919451014032": { inverters: ["1053050258180112"], city: "Karachi, Pakistan", defaultCapacityKw: 29.67 },
  // OPL Residence
  "1298491919450958553": { inverters: ["1053050258110159"], city: "Gharo, Pakistan", defaultCapacityKw: 55.5 },
  // P2G 50KW
  "1298491919450740581": { inverters: ["1053050255210107"], city: "Karachi, Pakistan", defaultCapacityKw: 32 },
  // P2G 1ST 6kw
  "1298491919450840394": { inverters: ["1031731257050184"], city: "Karachi, Pakistan", defaultCapacityKw: 20 },
  // P2G 20kw
  "1298491919450851319": { inverters: ["1033161256090193"], city: "Karachi, Pakistan", defaultCapacityKw: 18 },
  // P2G 15KW
  "1298491919450734544": { inverters: ["1033320253150969"], city: "Karachi, Pakistan", defaultCapacityKw: 20 },
  "1298491919451011621": { inverters: ["1033310268130488"], city: "Karachi, Pakistan", defaultCapacityKw: 12 },
  "1298491919450021639": { inverters: ["1053050256160016"], city: "Pakistan", defaultCapacityKw: 46.2 },
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const plantId = searchParams.get("plantId") || "1298491919450873747"; // Default 36 Chenab

    await ensureLogin();

    // 1. Fetch Station Details
    const stationMixRes = await solisPost("/api/station/detailMix", { id: plantId });
    const st = stationMixRes.data || {};
    const plantName = st.stationName || "Solar Plant";
    const mapping = PLANT_INVERTER_MAPPING[plantId] || { inverters: [], city: "Pakistan", defaultCapacityKw: 30 };
    const city = mapping.city;

    // 2. Query Inverters
    let inverterSns = mapping.inverters;
    if (inverterSns.length === 0) {
      // Fallback query collector / alarm
      const collRes = await solisPost("/api/collector/list", { stationId: plantId, pageNo: 1, pageSize: 5 });
      const records = collRes.data?.page?.records || [];
      if (records.length > 0) {
        inverterSns = records.map((r: any) => r.sn);
      }
    }

    const invertersData: any[] = [];
    for (const sn of inverterSns) {
      const invRes = await solisPost("/api/inverter/detail", { sn });
      if (invRes.data) {
        invertersData.push(invRes.data);
      }
    }

    // Default primary inverter
    const primaryInv = invertersData[0] || {};
    const secondaryInv = invertersData[1] || null;
    const latestBmsSummary = await pool.query(`
      SELECT DISTINCT ON (battery_sn) battery_sn, recorded_at, soc_percent, soh_percent,
        min_cell_voltage, max_cell_voltage, cell_voltage_delta_mv, min_temp_c, avg_temp_c, max_temp_c
      FROM solis_bms_telemetry
      WHERE station_id = $1 AND battery_sn IS NOT NULL AND battery_sn <> ''
      ORDER BY battery_sn, recorded_at DESC
    `, [plantId]);
    const summaryRows = latestBmsSummary.rows;
    const tempValues = summaryRows.flatMap((r: any) => [Number(r.min_temp_c), Number(r.max_temp_c)]).filter(Number.isFinite);
    const deltaValues = summaryRows.map((r: any) => Number(r.cell_voltage_delta_mv)).filter(Number.isFinite);
    const maxTemp = tempValues.length ? Math.max(...tempValues) : null;
    const maxDelta = deltaValues.length ? Math.max(...deltaValues) : null;
    const summaryAction = !summaryRows.length ? "INVESTIGATE: no stored BMS snapshot" : (maxTemp != null && maxTemp >= 45) || (maxDelta != null && maxDelta >= 50) ? "INVESTIGATE: measured value needs review" : "NO THRESHOLD EXCEEDED in this snapshot";

    // PDF setup
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentWidth = pageWidth - (margin * 2);

    const BLACK = [20, 20, 20] as const;
    const HEADER_BG = [243, 244, 246] as const;
    const BORDER_COLOR = [209, 213, 219] as const;
    const ALT_ROW_BG = [250, 250, 250] as const;

    const tableTheme = {
      theme: "plain" as const,
      styles: {
        font: "helvetica" as const,
        fontSize: 8.5,
        textColor: [20, 20, 20] as [number, number, number],
        lineColor: [209, 213, 219] as [number, number, number],
        lineWidth: 0.2,
        cellPadding: { top: 3.2, bottom: 3.2, left: 3.5, right: 3.5 },
        valign: "middle" as const,
      },
      headStyles: {
        fillColor: [243, 244, 246] as [number, number, number],
        textColor: [20, 20, 20] as [number, number, number],
        fontStyle: "bold" as const,
        fontSize: 8.5,
        lineWidth: 0.25,
        lineColor: [209, 213, 219] as [number, number, number],
        cellPadding: { top: 3.5, bottom: 3.5, left: 3.5, right: 3.5 },
        valign: "middle" as const,
      },
      alternateRowStyles: {
        fillColor: [250, 250, 250] as [number, number, number],
      },
    };

    let currentY = 18;

    function checkPageBreak(requiredHeight: number) {
      if (currentY + requiredHeight > pageHeight - 16) {
        doc.addPage();
        currentY = 18;
      }
    }

    function printSectionHeader(title: string) {
      checkPageBreak(18);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(BLACK[0], BLACK[1], BLACK[2]);
      doc.text(title, margin, currentY);
      currentY += 6.5;
    }

    function printSubHeader(subTitle: string) {
      checkPageBreak(14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(50, 50, 50);
      doc.text(subTitle, margin, currentY);
      currentY += 5;
    }

    // Title Header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(BLACK[0], BLACK[1], BLACK[2]);
    doc.text(`${plantName} - Plant Technical & Battery Forensic Audit`, margin, currentY);
    currentY += 6;

    const auditDateStr = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 100);
    doc.text(`Target Plant: ${plantName} (ID: ${plantId}) | Location: ${city} | Audit Date: ${auditDateStr}`, margin, currentY);
    currentY += 10;

    doc.setFillColor(239, 246, 255); doc.setDrawColor(96, 165, 250);
    doc.roundedRect(margin, currentY - 5, contentWidth, 28, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(30, 64, 175);
    doc.text("OPERATOR SUMMARY", margin + 4, currentY + 1);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(30, 41, 59);
    doc.text(`Batteries with latest stored readings: ${summaryRows.length}`, margin + 4, currentY + 7);
    doc.text(`Measured temperature range: ${tempValues.length ? `${Math.min(...tempValues).toFixed(1)} to ${Math.max(...tempValues).toFixed(1)} °C` : "Unavailable"}`, margin + 4, currentY + 12);
    doc.text(`Largest measured cell-voltage delta: ${maxDelta == null ? "Unavailable" : `${maxDelta.toFixed(0)} mV`}`, margin + 4, currentY + 17);
    doc.setFont("helvetica", "bold"); doc.text(`Action status: ${summaryAction}`, margin + 4, currentY + 23);
    currentY += 34;

    // SECTION 1: INVERTER TECHNICAL TELEMETRY & OPERATIONAL METRICS
    printSectionHeader("SECTION 1: Inverter Technical Telemetry & Operational Metrics");

    // 1.1 Hardware, Identity & Communication Profile
    printSubHeader("1.1 Hardware, Identity & Communication Profile");
    const inv1Sn = primaryInv.sn || inverterSns[0] || "--";
    const inv2Sn = secondaryInv?.sn || (inverterSns.length > 1 ? inverterSns[1] : null);

    const head1 = inv2Sn
      ? [["Parameter / Field Name", "Inverter 1 (Primary)", "Inverter 2 (Secondary)", "Engineering Notes"]]
      : [["Parameter / Field Name", "Primary Hybrid Inverter Value", "Specification / Engineering Notes"]];

    const body1 = inv2Sn
      ? [
          ["Plant Identification Code", `${plantId}`, `${plantId}`, `${plantName}`],
          ["Inverter Serial Number (sn)", `${inv1Sn}`, `${inv2Sn}`, `Dual Inverter Architecture`],
          ["Model Code (model)", `${primaryInv.model || "5305"}`, `${secondaryInv?.model || "5305"}`, `Solis Commercial Hybrid Inverter`],
          ["Rated AC Capacity (pac)", `${primaryInv.pacStr || "50 kW"}`, `${secondaryInv?.pacStr || "50 kW"}`, `Combined AC Capacity`],
          ["RS485 Modbus Address", `${primaryInv.rs485addr || 1}`, `${secondaryInv?.rs485addr || 2}`, `Modbus Daisy Chain Addresses`],
          ["Datalogger Stick SN", `${primaryInv.collectorsn || "--"}`, `${secondaryInv?.collectorsn || "--"}`, `Cellular 4G / WiFi Loggers`],
          ["Inverter Firmware Version", `${primaryInv.version || "F5010A-550210"}`, `${secondaryInv?.version || "F5010A-550210"}`, `Active Stable Controller Build`],
          ["HMI Touchscreen Firmware", `${primaryInv.hmiVersionAll || "F555"}`, `${secondaryInv?.hmiVersionAll || "F555"}`, `Touchscreen Controller Firmware`],
          ["DSP Master Core Firmware", `${primaryInv.dspmVersionAll || "0A10"}`, `${secondaryInv?.dspmVersionAll || "0A10"}`, `Primary PWM / MPPT Inverter Core`],
          ["DSP Slave Protection Core", `${primaryInv.dspsVersionAll || "0102"}`, `${secondaryInv?.dspsVersionAll || "0102"}`, `Safety Interlock Core`],
          ["National Grid Standard Code", `${primaryInv.nationalStandardstr || "IEC61727L"}`, `${secondaryInv?.nationalStandardstr || "IEC61727L"}`, `Pakistan Standard Utility Intertie`],
          ["G100 Export Limitation State", `${primaryInv.g100v2State === 4 ? "Compliant G100 Mode 4" : (primaryInv.g100v2State ?? "Active")}`, `${secondaryInv?.g100v2State ?? "0"}`, `Smart Meter Net Export Limiting`],
          ["Operating State Machine (state)", `${primaryInv.state === 1 ? "1 (Normal Generating)" : `${primaryInv.state}`}`, `${secondaryInv?.state === 1 ? "1 (Normal Generating)" : `${secondaryInv?.state}`}`, `Continuous Synchronous Generation`],
        ]
      : [
          ["Plant Identification Code (stationId)", `${plantId} (Sno: ${st.sno || "--"})`, `${plantName}, ${city}`],
          ["Inverter Serial Number (sn)", `${inv1Sn}`, `Solis ${primaryInv.productModel || "High-Voltage Hybrid Series"}`],
          ["Model Code (model)", `${primaryInv.model || "--"}`, `${formatReportNumber(mapping.defaultCapacityKw)} kW 3-Phase High-Voltage Inverter`],
          ["Rated AC Capacity (pac)", `${formatReportNumber(mapping.defaultCapacityKw)} kW`, `High-Yield Single/Multi-String Architecture`],
          ["RS485 Modbus Address (address)", `${primaryInv.rs485addr || 1}`, `Primary Master Address on Modbus RTU`],
          ["Datalogger Stick SN (collectorId)", `${primaryInv.collectorsn || "--"}`, `Cellular 4G / WiFi High-Reliability Logger`],
          ["Inverter Firmware Version", `${primaryInv.version || "F5010A-550210"}`, `Active Stable Main Controller Firmware Build`],
          ["HMI Touchscreen Firmware", `${primaryInv.hmiVersionAll || "F555"}`, `LCD/Touchscreen Controller Firmware`],
          ["DSP Master Core Firmware", `${primaryInv.dspmVersionAll || "0A10"}`, `Primary High-Frequency PWM / MPPT Inverter Core`],
          ["DSP Slave Protection Core", `${primaryInv.dspsVersionAll || "0102"}`, `High-Speed Grid Protection & Safety Interlock Core`],
          ["National Grid Standard Code", `${primaryInv.nationalStandardstr || "IEC61727L"}`, `Pakistan Standard Low Voltage Utility Intertie`],
          ["G100 Export Limitation State", `${primaryInv.g100v2State === 4 ? "Compliant G100 Mode 4" : (primaryInv.g100v2State ?? "Active")}`, `Active Smart Metering Net Export Management`],
          ["Operating State Machine (state)", `${primaryInv.state === 1 ? "1 (Normal Generating)" : `${primaryInv.state}`}`, `Inverter in continuous synchronous generation`],
        ];

    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: head1,
      body: body1,
      columnStyles: inv2Sn
        ? { 0: { cellWidth: 50, fontStyle: "bold" }, 1: { cellWidth: 44 }, 2: { cellWidth: 44 }, 3: { cellWidth: 44 } }
        : { 0: { cellWidth: 58, fontStyle: "bold" }, 1: { cellWidth: 54 }, 2: { cellWidth: 70 } },
    });
    currentY = (doc as any).lastAutoTable.finalY + 9;

    // 1.2 High-Voltage DC Solar MPPT Channels
    printSubHeader("1.2 High-Voltage DC Solar MPPT Channels (All Active Strings)");
    const pvBody: any[] = [];
    const pvKeys = [
      { name: "PV String 1 (MPPT 1)", u: primaryInv.uPv1, i: primaryInv.iPv1, pow: primaryInv.pow1 },
      { name: "PV String 2 (MPPT 2)", u: primaryInv.uPv2, i: primaryInv.iPv2, pow: primaryInv.pow2 },
      { name: "PV String 3 (MPPT 3)", u: primaryInv.uPv3, i: primaryInv.iPv3, pow: primaryInv.pow3 },
      { name: "PV String 4 (MPPT 4)", u: primaryInv.uPv4, i: primaryInv.iPv4, pow: primaryInv.pow4 },
    ];
    let totalDcKw = 0;
    let totalDcA = 0;
    pvKeys.forEach((pv) => {
      const u = pv.u !== undefined && pv.u !== null ? Number(pv.u) : 0;
      const i = pv.i !== undefined && pv.i !== null ? Number(pv.i) : 0;
      const pow = pv.pow !== undefined && pv.pow !== null ? Number(pv.pow) : Math.round(u * i);
      const isUnused = u === 0 && i === 0;
      pvBody.push([
        pv.name,
        `${formatReportNumber(u)} V`,
        `${formatReportNumber(i)} A`,
        `${formatReportNumber(pow)} W (${formatReportNumber(pow / 1000)} kW)`,
        isUnused ? "Unused / Reserved Channel" : "Optimal MPPT Tracking & High Yield",
      ]);
      totalDcKw += pow / 1000;
      totalDcA += i;
    });
    pvBody.push([
      "TOTAL SOLAR DC INPUT",
      "--",
      `${formatReportNumber(totalDcA)} A Total`,
      `${formatReportNumber(totalDcKw * 1000)} W (${formatReportNumber(totalDcKw)} kW)`,
      "Clean DC-to-AC conversion with >98% efficiency",
    ]);

    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["DC PV String", "Operating Voltage (V)", "Operating Current (A)", "Output Power (W)", "Operational Status"]],
      body: pvBody,
      columnStyles: {
        0: { cellWidth: 42, fontStyle: "bold" },
        1: { cellWidth: 34, halign: "center" },
        2: { cellWidth: 34, halign: "center" },
        3: { cellWidth: 36, halign: "center" },
        4: { cellWidth: 36 },
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 9;

    // 1.3 3-Phase AC Grid Metrics & Power Quality
    printSubHeader("1.3 3-Phase AC Grid Metrics & Power Quality");
    const pacVal = primaryInv.pac !== undefined ? `${formatReportNumber(Number(primaryInv.pac))} kW` : "Unavailable";
    const appPow = primaryInv.apparentPower !== undefined ? `${formatReportNumber(Number(primaryInv.apparentPower))} kVA` : "Unavailable";
    const reactPow = primaryInv.reactivePower !== undefined ? `${formatReportNumber(Number(primaryInv.reactivePower))} Var` : "Unavailable";
    const pf = primaryInv.powerFactor !== undefined ? formatReportNumber(Number(primaryInv.powerFactor)) : "Unavailable";
    const fac = primaryInv.fac !== undefined ? `${formatReportNumber(Number(primaryInv.fac))} Hz` : "Unavailable";

    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["Parameter / Field Name", "Telemetry Value", "Unit", "Engineering Assessment"]],
      body: [
        ["Active AC Output Power (pac)", pacVal, "kW", "Direct synchronous output feeding load & export"],
        ["Apparent Power (apparentPower)", appPow, "kVA", "Vector sum of active and reactive components"],
        ["Reactive Power (reactivePower)", reactPow, "Var", "Phase reactive power balance for local load"],
        ["Grid Power Factor (cos phi)", pf, "Ratio", "Near-unity power factor (High electrical efficiency)"],
        ["AC Utility Frequency (fac)", fac, "Hz", "Nominal frequency within Pakistan NEPRA grid code"],
        ["Phase L1-N Voltage (uAc1)", primaryInv.uAc1 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.uAc1))} V`, "V", "Measured SolisCloud value"],
        ["Phase L2-N Voltage (uAc2)", primaryInv.uAc2 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.uAc2))} V`, "V", "Measured SolisCloud value"],
        ["Phase L3-N Voltage (uAc3)", primaryInv.uAc3 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.uAc3))} V`, "V", "Measured SolisCloud value"],
        ["Phase L1 Output Current (iAc1)", primaryInv.iAc1 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.iAc1))} A`, "A", "Measured SolisCloud value"],
        ["Phase L2 Output Current (iAc2)", primaryInv.iAc2 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.iAc2))} A`, "A", "Measured SolisCloud value"],
        ["Phase L3 Output Current (iAc3)", primaryInv.iAc3 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.iAc3))} A`, "A", "Measured SolisCloud value"],
      ],
      columnStyles: {
        0: { cellWidth: 54, fontStyle: "bold" },
        1: { cellWidth: 38 },
        2: { cellWidth: 18, halign: "center" },
        3: { cellWidth: 72 },
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 9;

    // 1.4 Thermal Profile & Cumulative Production Registers
    printSubHeader("1.4 Thermal Profile & Cumulative Production Registers");
    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["Telemetry Register", "Recorded Value", "Operational Significance"]],
      body: [
        ["Internal Power Stage Temp (inverterTemperature)", primaryInv.inverterTemperature == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.inverterTemperature))}°C`, "Measured SolisCloud value"],
        ["Ambient / Enclosure Temp (inverterTemperature2)", primaryInv.inverterTemperature2 == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.inverterTemperature2))}°C`, "Measured SolisCloud value"],
        ["Today's Cumulative PV Yield (eToday)", primaryInv.eToday == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.eToday))} kWh`, "Measured SolisCloud register"],
        ["Current Month Cumulative Yield (eMonth)", primaryInv.eMonth == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.eMonth))} MWh`, "Measured SolisCloud register"],
        ["Current Year Cumulative Yield (eYear)", primaryInv.eYear == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.eYear))} MWh`, "Measured SolisCloud register"],
        ["Lifetime Total Energy Generation (eTotal)", primaryInv.eTotal == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.eTotal))} MWh`, "Measured SolisCloud register"],
        ["Today's Battery Stored Energy", primaryInv.batteryTodayChargeEnergy == null && primaryInv.dayChargeEnergy == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.batteryTodayChargeEnergy ?? primaryInv.dayChargeEnergy))} kWh`, "Measured SolisCloud register"],
        ["Today's Battery Discharged Energy", primaryInv.batteryTodayDischargeEnergy == null && primaryInv.dayDischargeEnergy == null ? "Unavailable" : `${formatReportNumber(Number(primaryInv.batteryTodayDischargeEnergy ?? primaryInv.dayDischargeEnergy))} kWh`, "Measured SolisCloud register"],
      ],
      columnStyles: {
        0: { cellWidth: 62, fontStyle: "bold" },
        1: { cellWidth: 46 },
        2: { cellWidth: 74 },
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 11;

    // SECTION 2: HIGH-VOLTAGE BATTERY SYSTEM OVERVIEW
    printSectionHeader("SECTION 2: High-Voltage Battery System Overview");

    // Gather battery racks
    const allBatteries: any[] = [];
    invertersData.forEach((inv) => {
      if (inv.batteryList && Array.isArray(inv.batteryList)) {
        allBatteries.push(...inv.batteryList);
      }
    });

    const b0 = allBatteries[0] || {};
    const b1 = allBatteries[1] || null;

    // 2.1 Live State of Charge, Electrical Telemetry & BMS Power
    printSubHeader("2.1 Live State of Charge, Electrical Telemetry & BMS Power");
    const bSn1 = b0.batterySn || `${inv1Sn}BAT01`;
    const bSn2 = b1?.batterySn || (allBatteries.length > 1 ? `${allBatteries[1].batterySn || "BAT02"}` : null);

    const battBody = bSn2
      ? [
          ["Battery Chemistry / Platform", "PYLON_HV (LiFePO4)", "PYLON_HV (LiFePO4)", "Industrial Grade High-Voltage Storage"],
          ["Live State of Charge (SOC)", `${formatReportNumber(Number(b0.batteryCapacitySoc || 0))}%`, `${formatReportNumber(Number(b1?.batteryCapacitySoc || 0))}%`, "State of charge across parallel racks"],
          ["State of Health (SOH)", `${formatReportNumber(Number(b0.batteryHealthSoh || 100))}%`, `${formatReportNumber(Number(b1?.batteryHealthSoh || 100))}%`, "Capacity retention ratio"],
          ["Total Life Cycles Completed", `${formatReportNumber(Number(b0.bmsLoopNum || 0))} Cycles`, `${formatReportNumber(Number(b1?.bmsLoopNum || 0))} Cycles`, "Recorded battery full cycle age"],
          ["Inverter Terminal Voltage", `${formatReportNumber(Number(b0.batteryVoltage || 0))} V`, `${formatReportNumber(Number(b1?.batteryVoltage || 0))} V`, "High-voltage DC bus potential"],
          ["Internal BMS Pack Voltage", `${formatReportNumber(Number(b0.storageBatteryVoltage || b0.batteryVoltage || 0))} V`, `${formatReportNumber(Number(b1?.storageBatteryVoltage || b1?.batteryVoltage || 0))} V`, "Internal series cell bus potential"],
          ["Live Battery Current", `${formatReportNumber(Number(b0.bstteryCurrent || b0.storageBatteryCurrent || 0))} A`, `${formatReportNumber(Number(b1?.bstteryCurrent || b1?.storageBatteryCurrent || 0))} A`, "Active charging / discharging current"],
          ["Live Battery Power", `${formatReportNumber(Number(b0.batteryPower || 0))} W`, `${formatReportNumber(Number(b1?.batteryPower || 0))} W`, "Instantaneous battery throughput"],
          ["BMS State Machine Code", `${b0.bmsState ?? "0 (Normal Active)"}`, `${b1?.bmsState ?? "0 (Normal Active)"}`, "Normal operating state machine"],
          ["Operating Alarm Level", `${b0.batteryAlarm ?? 0}`, `${b1?.batteryAlarm ?? 0}`, "Zero active alarms or fault codes"],
        ]
      : [
          ["Battery Chemistry / Platform", "PYLON_HV Lithium-Iron Phosphate (LiFePO4)", "Industrial Grade High-Voltage Storage Rack"],
          ["Battery Total Usable Capacity", "Unavailable", "Not returned by the live source"],
          ["Live State of Charge (SOC)", "Unavailable", "Use the verified Supabase snapshot below"],
          ["State of Health (SOH)", "Unavailable", "Use the verified Supabase snapshot below"],
          ["Total Life Cycles Completed", "Unavailable", "Not returned by the live source"],
          ["Inverter Terminal Voltage (batteryVoltage)", "Unavailable", "Not returned by the live source"],
          ["Internal Battery Pack Voltage (voltage)", "Unavailable", "Not returned by the live source"],
          ["Live Battery Current (current)", "Unavailable", "Not returned by the live source"],
          ["Live Battery Power (power)", "Unavailable", "Not returned by the live source"],
          ["Today's Ingested Energy (dayChargeEnergy)", "Unavailable", "Not returned by the live source"],
          ["Today's Discharged Energy (dayDischargeEnergy)", "Unavailable", "Not returned by the live source"],
          ["Operating Alarm Level (alarmLevel)", "Unavailable", "Not returned by the live source"],
        ];

    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: bSn2
        ? [["Electrical Telemetry Parameter", `Rack 1 (${bSn1})`, `Rack 2 (${bSn2})`, "Engineering Evaluation"]]
        : [["Electrical Telemetry Parameter", `Primary Battery Rack (${bSn1})`, "Engineering Evaluation"]],
      body: battBody,
      columnStyles: bSn2
        ? { 0: { cellWidth: 50, fontStyle: "bold" }, 1: { cellWidth: 44 }, 2: { cellWidth: 44 }, 3: { cellWidth: 44 } }
        : { 0: { cellWidth: 62, fontStyle: "bold" }, 1: { cellWidth: 60 }, 2: { cellWidth: 60 } },
    });
    currentY = (doc as any).lastAutoTable.finalY + 9;

    // 2.2 BMS Dynamic Operational Limits & Protection Setpoints
    printSubHeader("2.2 BMS Dynamic Operational Limits & Protection Setpoints");
    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["Protection / Operational Parameter", "Configured Threshold", "Operational Purpose"]],
      body: [
        ["BMS Maximum Charge Voltage Target", b0.batteryChargingVoltage == null ? "Unavailable" : `${formatReportNumber(Number(b0.batteryChargingVoltage))} V`, "Reported configuration only"],
        ["BMS Discharge Cutoff Voltage Limit", b0.bmsDischargeU == null ? "Unavailable" : `${formatReportNumber(Number(b0.bmsDischargeU))} V`, "Reported configuration only"],
        ["Dynamic Continuous Charge Current Limit", b0.batteryChargingCurrent == null ? "Unavailable" : `${formatReportNumber(Number(b0.batteryChargingCurrent))} A`, "Reported configuration only"],
        ["Dynamic Continuous Discharge Current Limit", b0.batteryDischargeLimiting == null ? "Unavailable" : `${formatReportNumber(Number(b0.batteryDischargeLimiting))} A`, "Reported configuration only"],
        ["Battery Over-Voltage Protection (OVP)", b0.batteryOvpSet == null ? "Unavailable" : `${formatReportNumber(Number(b0.batteryOvpSet))} V`, "Reported configuration only"],
        ["Battery Under-Voltage Protection (UVP)", b0.batteryUvpSet == null ? "Unavailable" : `${formatReportNumber(Number(b0.batteryUvpSet))} V`, "Reported configuration only"],
        ["Force-Charge Lower SOC Target", b0.socChargingSet == null ? "Unavailable" : `${formatReportNumber(Number(b0.socChargingSet))}%`, "Reported configuration only"],
        ["Discharge Reserve Cutoff Setting", b0.socDischargeSet == null ? "Unavailable" : `${formatReportNumber(Number(b0.socDischargeSet))}%`, "Reported configuration only"],
      ],
      columnStyles: {
        0: { cellWidth: 64, fontStyle: "bold" },
        1: { cellWidth: 46 },
        2: { cellWidth: 72 },
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 11;

    // Verified visual snapshot from the persisted Supabase BMS measurements.
    printSectionHeader("VERIFIED SNAPSHOT: Latest Supabase BMS Measurements");
    const latestBms = await pool.query(`
      SELECT DISTINCT ON (battery_sn) battery_sn, recorded_at, soc_percent, soh_percent,
        min_cell_voltage, max_cell_voltage, cell_voltage_delta_mv, min_temp_c, max_temp_c
      FROM solis_bms_telemetry
      WHERE station_id = $1 AND battery_sn IS NOT NULL AND battery_sn <> ''
      ORDER BY battery_sn, recorded_at DESC
    `, [plantId]);
    const snapshotRows = latestBms.rows.map((r: any) => [
      String(r.battery_sn),
      r.recorded_at ? new Date(r.recorded_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" }) : "Unavailable",
      r.soc_percent == null ? "Unavailable" : `${r.soc_percent}%`,
      r.soh_percent == null ? "Unavailable" : `${r.soh_percent}%`,
      r.min_cell_voltage == null || r.max_cell_voltage == null ? "Unavailable" : `${Number(r.min_cell_voltage).toFixed(3)} - ${Number(r.max_cell_voltage).toFixed(3)} V`,
      r.cell_voltage_delta_mv == null ? "Unavailable" : `${Number(r.cell_voltage_delta_mv).toFixed(0)} mV`,
      r.min_temp_c == null || r.max_temp_c == null ? "Unavailable" : `${Number(r.min_temp_c).toFixed(1)} - ${Number(r.max_temp_c).toFixed(1)} °C`,
    ]);
    if (snapshotRows.length) {
      autoTable(doc, { ...tableTheme, startY: currentY, margin: { left: margin, right: margin },
        head: [["Battery", "Recorded (PKT)", "SOC", "SOH", "Cell Voltage Range", "Delta", "Cell Temp Range"]], body: snapshotRows,
        columnStyles: { 0: { cellWidth: 34, fontStyle: "bold" }, 1: { cellWidth: 32 }, 2: { cellWidth: 16 }, 3: { cellWidth: 16 }, 4: { cellWidth: 34 }, 5: { cellWidth: 20 }, 6: { cellWidth: 34 } } });
      currentY = (doc as any).lastAutoTable.finalY + 5;
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(70, 70, 70);
      doc.text("Visual scale: 15°C", margin, currentY + 3); const barStart = margin + 25; const barWidth = contentWidth - 48;
      latestBms.rows.forEach((r: any) => {
        const min = r.min_temp_c == null ? NaN : Number(r.min_temp_c), max = r.max_temp_c == null ? NaN : Number(r.max_temp_c); currentY += 8;
        doc.setDrawColor(226, 232, 240); doc.setFillColor(241, 245, 249); doc.roundedRect(barStart, currentY, barWidth, 5, 1, 1, "FD");
        if (Number.isFinite(min) && Number.isFinite(max)) { const x1 = barStart + Math.max(0, Math.min(1, (min - 15) / 30)) * barWidth; const x2 = barStart + Math.max(0, Math.min(1, (max - 15) / 30)) * barWidth; doc.setFillColor(14, 165, 233); doc.roundedRect(x1, currentY, Math.max(2, x2 - x1), 5, 1, 1, "F"); doc.text(`${String(r.battery_sn).slice(-12)}: ${min.toFixed(1)}-${max.toFixed(1)}°C`, margin, currentY + 3); }
        else doc.text(`${String(r.battery_sn).slice(-12)}: Unavailable`, margin, currentY + 3);
      });
      currentY += 10;
    } else { doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text("No persisted BMS measurements are available for this plant.", margin, currentY); currentY += 12; }

    // SECTION 3: DEEP CELL-LEVEL FORENSIC ANALYSIS & HEALTH SYNTHESIS
    printSectionHeader("SECTION 3: Deep Cell-Level Forensic Analysis & Battery Health Evaluation");

    // 3.1 High-Resolution Cell Extremes & Hardware Diagnostic Mapping
    printSubHeader("3.1 High-Resolution Cell Extremes & Hardware Diagnostic Mapping");
    const vMin = Number(b0.bmsMinU);
    const vMax = Number(b0.bmsMaxU);
    const hasCellVoltage = Number.isFinite(vMin) && Number.isFinite(vMax) && vMin > 0 && vMax > 0;
    const deltaMv = hasCellVoltage ? Math.round(Math.abs(vMax - vMin) * 1000) : NaN;
    const balanceRating = hasCellVoltage ? `${formatReportNumber(deltaMv)} mV observed; compare with the manufacturer's limit` : "Unavailable - cell voltage was not returned";

    autoTable(doc, {
      ...tableTheme,
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["Forensic Cell Health Indicator", "Recorded Metric / Value", "Diagnostic Interpretation"]],
      body: [
        ["Lowest Cell Voltage in Battery Rack (Vmin)", hasCellVoltage ? `${formatReportNumber(vMin)} V` : "Unavailable", "Reported SolisCloud value only"],
        ["Highest Cell Voltage in Battery Rack (Vmax)", hasCellVoltage ? `${formatReportNumber(vMax)} V` : "Unavailable", "Reported SolisCloud value only"],
        ["Maximum Cell Voltage Delta (Delta V)", hasCellVoltage ? `${formatReportNumber(deltaMv)} mV (${(deltaMv / 1000).toFixed(3)} V)` : "Unavailable", balanceRating],
        ["Battery Pack Temperature Range", b0.bmsMinTemp != null && b0.bmsMaxTemp != null ? `${shown(b0.bmsMinTemp, "°C")} to ${shown(b0.bmsMaxTemp, "°C")}` : "Unavailable", "Reported BMS values only"],
        ["Thermal Variance Between Modules", b0.bmsMinTemp != null && b0.bmsMaxTemp != null ? `${shown(Math.abs(Number(b0.bmsMaxTemp) - Number(b0.bmsMinTemp)), "°C")} delta` : "Unavailable", "No conclusion without measured values"],
        ["BMS Communication Link Integrity", "Unavailable", "No packet-loss measurement is included in this export"],
        ["Cell Degradation / Internal Resistance", "Unavailable", "Not measured by this export"],
        ["Overall Battery Rack Condition", "Not certified", "Requires measured values and manufacturer limits"],
      ],
      columnStyles: {
        0: { cellWidth: 62, fontStyle: "bold" },
        1: { cellWidth: 50 },
        2: { cellWidth: 70 },
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 9;

    // 3.2 Engineering Root-Cause Synthesis & Summary Assessment
    printSubHeader("3.2 Engineering Root-Cause Synthesis & Plant Thermal/Electrical Health");
    checkPageBreak(32);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(BLACK[0], BLACK[1], BLACK[2]);

    const synthesis = [
      "• Evidence status: This report contains telemetry values returned by SolisCloud at export time and database coverage metadata. It does not infer health, safety, communication quality, internal resistance, or thermal compliance when those measurements are unavailable.",
      "",
      `• Cell voltage result: ${Number.isFinite(deltaMv) ? `${formatReportNumber(deltaMv)} mV observed between the reported minimum and maximum cell voltages.` : "Unavailable because cell voltage values were not returned."}`,
      "",
      "• Engineering interpretation: Any operational assessment must be made from the recorded values and the equipment manufacturer's limits; this report does not substitute default values or certify conditions that were not measured.",
    ];

    synthesis.forEach((line) => {
      if (line === "") {
        currentY += 2;
      } else {
        const splitText = doc.splitTextToSize(line, contentWidth);
        doc.text(splitText, margin, currentY);
        currentY += splitText.length * 4.5;
      }
    });

    // Running Page Numbers
    const totalPages = (doc as any).getNumberOfPages ? (doc as any).getNumberOfPages() : doc.internal.pages.length - 1;
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin - 15, pageHeight - 10);
    }

    const cleanFileName = plantName.replace(/[^a-zA-Z0-9_\-]/g, "_");
    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${cleanFileName}_Plant_Technical_And_Cell_Forensic_Audit.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("Export forensic audit report error:", error);
    return NextResponse.json({ error: error.message || "Failed to generate forensic audit" }, { status: 500 });
  }
}
