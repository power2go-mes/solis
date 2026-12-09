const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const { Pool } = require("pg");
const XLSX = require("./dashboard/node_modules/xlsx");

const env = {};
fs.readFileSync(".env.local", "utf8").split(/\r?\n/).forEach((l) => {
  const i = l.indexOf("=");
  if (i > 0 && !l.startsWith("#")) env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
});

let sessionCookie = null;
function postReq(apiPath, body) {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = crypto.createHash("md5").update(bodyStr, "utf8").digest("base64");
    const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${apiPath.replace(/^\/api/, "")}`;
    const sig = crypto.createHmac("sha1", "5704383536604a8bb94c83ebc059aa8c").update(signStr, "utf8").digest("base64");
    const headers = {
      "Content-Type": "application/json;charset=UTF-8",
      "Content-MD5": contentMd5,
      Authorization: `WEB 2424:${sig}`,
      Time: date,
      Language: "2",
      "X-Cloud-Platform": "GLY",
      Version: "5.3.001",
      Platform: "Web",
      "Content-Length": Buffer.byteLength(bodyStr),
    };
    if (sessionCookie) headers["Cookie"] = sessionCookie;
    const req = https.request("https://www.soliscloud.com" + apiPath, { method: "POST", headers, timeout: 15000 }, (res) => {
      const sc = res.headers["set-cookie"];
      if (sc) {
        const t = sc.find((c) => c.startsWith("token="));
        if (t) sessionCookie = t.split(";")[0];
      }
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => { try { resolve(JSON.parse(d)); } catch { resolve({ raw: d }); } });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

const INVERTERS = [
  { plant: "Menu Karachi Office", sn: "1053050258180057", label: "Menu Karachi INV1 (Master)" },
  { plant: "Menu Karachi Office", sn: "1053050258140015", label: "Menu Karachi INV2 (Slave)" },
  { plant: "OPL Residence", sn: "1053050258110159", label: "OPL Residence INV" },
  { plant: "36 Chenab", sn: "1053010259280019", label: "36 Chenab INV" },
  { plant: "Towfiq chinoy", sn: "1053050258180112", label: "Towfiq chinoy INV" },
  { plant: "P2G 50KW", sn: "1053050255210107", label: "P2G 50KW INV" },
  { plant: "P2G 1ST 6kw", sn: "1031731257050184", label: "P2G 1ST 6kw INV" },
  { plant: "P2G 20kw", sn: "1033161256090193", label: "P2G 20kw INV" },
  { plant: "P2G 15KW", sn: "1033320253150969", label: "P2G 15KW INV" },
];

(async () => {
  const passMd5 = crypto.createHash("md5").update("POWER2GO", "utf8").digest("hex");
  const login = await postReq("/api/user/login2", {
    userInfo: "Qasim Moosvi",
    passWord: passMd5,
    yingZhenType: 1,
    localTime: Date.now(),
    localTimeZone: 5,
    language: "2",
  });
  if (!login.success || (login.code && login.code !== "0")) {
    console.error("SolisCloud Login Failed:", login.code, login.msg);
    process.exit(1);
  }
  const rows = [];
  for (const inv of INVERTERS) {
    const res = await postReq("/api/inverter/detail", { sn: inv.sn });
    const d = res.data || {};
    rows.push({
      "Plant Name": inv.plant,
      "Inverter Label": inv.label,
      "Inverter SN": inv.sn,
      "Firmware / Version": d.version || d.softVersion || d.firmwareVersion || "N/A",
      "DSP Version": d.dspVersion || "N/A",
      "HMI / LCD Version": d.hmiVersion || d.lcdVersion || "N/A",
      "Model": d.model || "N/A",
      "Datalogger SN": d.dataloggerSn || "N/A",
    });
  }
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Inverter Firmware");
  XLSX.writeFile(wb, "SolisCloud_Inverters_Firmware.xlsx");
  console.table(rows);

  const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solis_inverter_firmware (
      inverter_sn TEXT PRIMARY KEY,
      plant_name TEXT NOT NULL,
      inverter_label TEXT NOT NULL,
      firmware_version TEXT NOT NULL,
      model TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  for (const r of rows) {
    await pool.query(
      `INSERT INTO solis_inverter_firmware (inverter_sn, plant_name, inverter_label, firmware_version, model, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (inverter_sn) DO UPDATE SET
         plant_name = EXCLUDED.plant_name,
         inverter_label = EXCLUDED.inverter_label,
         firmware_version = EXCLUDED.firmware_version,
         model = EXCLUDED.model,
         updated_at = NOW()`,
      [String(r["Inverter SN"]), r["Plant Name"], r["Inverter Label"], r["Firmware / Version"], String(r["Model"] || "")]
    );
  }
  console.log(`Saved ${rows.length} inverter firmware records to Supabase (solis_inverter_firmware).`);
  await pool.end();
})();
