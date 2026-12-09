const fs = require("fs");
const { Pool } = require("pg");
const XLSX = require("./dashboard/node_modules/xlsx");

const env = {};
fs.readFileSync(".env.local", "utf8")
  .split(/\r?\n/)
  .forEach((l) => {
    const i = l.indexOf("=");
    if (i > 0 && !l.startsWith("#")) {
      env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
    }
  });

const INVERTER_REGISTRY = [
  { plant: "Menu Karachi Office", stationId: "1298491919450797504", sn: "1053050258180057", label: "Menu Karachi INV1 (Master)" },
  { plant: "Menu Karachi Office", stationId: "1298491919450797504", sn: "1053050258140015", label: "Menu Karachi INV2 (Slave)" },
  { plant: "OPL Residence", stationId: "1298491919450958553", sn: "1053050258110159", label: "OPL Residence INV" },
  { plant: "36 Chenab", stationId: "1298491919450873747", sn: "1053010259280019", label: "36 Chenab INV" },
  { plant: "Towfiq chinoy", stationId: "1298491919451014032", sn: "1053050258180112", label: "Towfiq chinoy INV" },
  { plant: "P2G 50KW", stationId: "1298491919450740581", sn: "1053050255210107", label: "P2G 50KW INV" },
  { plant: "P2G 1ST 6kw", stationId: "1298491919450840394", sn: "1031731257050184", label: "P2G 1ST 6kw INV" },
  { plant: "P2G 20kw", stationId: "1298491919450851319", sn: "1033161256090193", label: "P2G 20kw INV" },
  { plant: "P2G 15KW", stationId: "1298491919450734544", sn: "1033320253150969", label: "P2G 15KW INV" },
];

const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

(async () => {
  const telRes = await pool.query(`SELECT station_id, station_name, inverter_model, datalogger_sn, raw_data FROM solis_telemetry_latest`);
  const bmsRes = await pool.query(`SELECT DISTINCT ON (inverter_sn) inverter_sn, battery_type, raw FROM solis_bms_telemetry ORDER BY inverter_sn, recorded_at DESC`);

  const telMap = new Map(telRes.rows.map((r) => [r.station_id, r]));
  const bmsMap = new Map(bmsRes.rows.map((r) => [r.inverter_sn, r]));

  const rows = INVERTER_REGISTRY.map((inv) => {
    const tel = telMap.get(inv.stationId) || {};
    const bms = bmsMap.get(inv.sn) || {};
    const rawTel = tel.raw_data || {};
    const rawBms = bms.raw || {};

    return {
      "Plant Name": tel.station_name || inv.plant,
      "Station ID": inv.stationId,
      "Inverter Label": inv.label,
      "Inverter SN": inv.sn,
      "Inverter Model": tel.inverter_model || rawTel.inverterModel || "N/A",
      "Datalogger SN": tel.datalogger_sn || rawTel.dataloggerSn || "N/A",
      "Firmware / Software Version":
        rawTel.version ||
        rawTel.softVersion ||
        rawTel.firmwareVersion ||
        rawBms.bmsSoftwareVersion ||
        rawBms.softwareVersion ||
        rawBms.version ||
        "N/A (Not in DB)",
      "DSP / HMI Version": rawTel.dspVersion || rawTel.hmiVersion || "N/A",
      "Battery Type": bms.battery_type || rawBms.batteryType || "N/A",
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Inverter Firmware");
  const outPath = "All_Inverters_Firmware_Report.xlsx";
  XLSX.writeFile(wb, outPath);
  console.log("Exported:", outPath);
  console.table(rows);
  await pool.end();
})();
