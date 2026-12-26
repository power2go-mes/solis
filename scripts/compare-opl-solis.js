const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Client } = require("pg");
const env = {};
for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.local"), "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].replace(/^"|"$/g, "");
}
const stationId = "1298491919450958553";
const month = "2026-12";
let sessionCookie = "";
function md5(value) { return crypto.createHash("md5").update(value).digest("base64"); }
function md5Hex(value) { return crypto.createHash("md5").update(value).digest("hex"); }
function hmac(value) { return crypto.createHmac("sha1", env.SOLIS_HMAC_SECRET || "").update(value).digest("base64"); }
async function solisPost(apiPath, body) {
  const payload = JSON.stringify(body);
  const date = new Date().toUTCString();
  const signature = hmac(`POST\n${md5(payload)}\napplication/json\n${date}\n${apiPath.replace(/^\/api/, "")}`);
  const headers = {
    "Content-Type": "application/json;charset=UTF-8", "Content-MD5": md5(payload),
    Authorization: `WEB ${env.SOLIS_KEY_ID}:${signature}`, Time: date, Accept: "application/json, text/plain, */*",
    Language: "2", "X-Cloud-Platform": "GLY", Version: "5.3.001", Platform: "Web",
  };
  if (sessionCookie) headers.Cookie = sessionCookie;
  const response = await fetch(`https://www.soliscloud.com${apiPath}`, { method: "POST", headers, body: payload });
  const cookie = response.headers.get("set-cookie");
  if (cookie) sessionCookie = cookie.split(",").map((part) => part.split(";")[0]).join("; ");
  return response.json();
}
const n = (value) => value == null || value === "" ? null : Number(value);
async function main() {
  const login = await solisPost("/api/user/login2", { userInfo: env.SOLIS_USERNAME, passWord: md5Hex(env.SOLIS_PASSWORD || ""), yingZhenType: 1, localTime: Date.now(), localTimeZone: 5, language: "2" });
  if (!login.success) throw new Error(`SolisCloud login failed: ${login.msg || login.code || "unknown"}`);
  const cloud = await solisPost("/api/chart/station/month", { id: stationId, time: month, month, timeZone: 5, money: "PKR" });
  console.log("SolisCloud response:", { success: cloud.success, code: cloud.code, msg: cloud.msg, dataType: Array.isArray(cloud.data) ? "array" : typeof cloud.data });
  const records = Array.isArray(cloud.data) ? cloud.data : [];
  const db = new Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const rows = await db.query(`SELECT energy_date::text date, solar_pv_kwh pv, house_load_kwh load, battery_charge_kwh charge, battery_discharge_kwh discharge, grid_purchased_kwh import, grid_sold_kwh export FROM solis_daily_energy WHERE station_id=$1 AND energy_date >= '2026-12-01' AND energy_date <= CURRENT_DATE ORDER BY energy_date`, [stationId]);
  const byDate = new Map(rows.rows.map((row) => [row.date, row]));
  const result = records.filter((row) => String(row.dateStr || row.date || "").startsWith("2026-12")).map((row) => {
    const date = String(row.dateStr || row.date);
    const local = byDate.get(date);
    const cloudValues = {
      pv: n(row.produceEnergy ?? row.energy ?? row.pvAndAcCoupledEnergy),
      load: n(row.consumeEnergy ?? row.homeLoadEnergy),
      charge: n(row.batteryChargeEnergy),
      discharge: n(row.batteryDischargeEnergy),
      import: n(row.gridPurchasedEnergy),
      export: n(row.gridSellEnergy),
    };
    return { date, cloud: cloudValues, database: local ? {pv:n(local.pv),load:n(local.load),charge:n(local.charge),discharge:n(local.discharge),import:n(local.import),export:n(local.export)} : null };
  });
  if (process.argv.includes("--write")) {
    await db.query("BEGIN");
    try {
      for (const item of result) {
        if (!item.cloud || Object.values(item.cloud).some((value) => value == null)) continue;
        await db.query(`
          UPDATE solis_daily_energy
          SET solar_pv_kwh=$1, house_load_kwh=$2, battery_charge_kwh=$3,
              battery_discharge_kwh=$4, grid_purchased_kwh=$5, grid_sold_kwh=$6,
              updated_at=NOW()
          WHERE station_id=$7 AND energy_date=$8::date
        `, [item.cloud.pv, item.cloud.load, item.cloud.charge, item.cloud.discharge, item.cloud.import, item.cloud.export, stationId, item.date]);
      }
      await db.query("COMMIT");
      console.log("Database daily energy updated from SolisCloud.");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  }
  console.log(JSON.stringify({ cloudRecords: records.length, comparison: result }, null, 2));
  await db.end();
}
main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
