const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Client } = require("pg");
const env = {};
for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.local"), "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].replace(/^"|"$/g, "");
}
const plants = [
  ["1298491919450797504", "P2G 20kw"], ["1298491919450849994", "P2G 1ST 6kw"],
  ["1298491919450917639", "Menu Karachi Office"], ["1298491919450965315", "P2G 50KW"],
  ["1298491919451014032", "Towfiq chinoy"], ["1298491919451065126", "OPL Residence"],
  ["1298491919451108253", "36 Chenab"], ["1298491919451187428", "P2G 15KW"],
];
let cookie = "";
const md5 = (v, enc = "base64") => crypto.createHash("md5").update(v).digest(enc);
async function solisPost(apiPath, body) {
  const payload = JSON.stringify(body), date = new Date().toUTCString();
  const sign = crypto.createHmac("sha1", env.SOLIS_HMAC_SECRET || "").update(`POST\n${md5(payload)}\napplication/json\n${date}\n${apiPath.replace(/^\/api/, "")}`).digest("base64");
  const headers = {"Content-Type":"application/json;charset=UTF-8","Content-MD5":md5(payload),Authorization:`WEB ${env.SOLIS_KEY_ID}:${sign}`,Time:date,Accept:"application/json, text/plain, */*",Language:"2","X-Cloud-Platform":"GLY",Version:"5.3.001",Platform:"Web"};
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`https://www.soliscloud.com${apiPath}`, {method:"POST",headers,body:payload});
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(",").map((v) => v.split(";")[0]).join("; ");
  return response.json();
}
const num = (v) => v == null || v === "" ? null : Number(v);
async function main() {
  const login = await solisPost("/api/user/login2", {userInfo:env.SOLIS_USERNAME,passWord:md5(env.SOLIS_PASSWORD || "", "hex"),yingZhenType:1,localTime:Date.now(),localTimeZone:5,language:"2"});
  if (!login.success) throw new Error(`SolisCloud login failed: ${login.msg || login.code}`);
  const db = new Client({connectionString:env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
  await db.connect();
  const dbRows = await db.query(`SELECT station_id, energy_date::text date, solar_pv_kwh pv, house_load_kwh load, battery_charge_kwh charge, battery_discharge_kwh discharge, grid_purchased_kwh import, grid_sold_kwh export FROM solis_daily_energy WHERE energy_date >= CURRENT_DATE - INTERVAL '29 days' AND energy_date <= CURRENT_DATE`);
  const dbMap = new Map(dbRows.rows.map((r) => [`${r.station_id}:${r.date}`, r]));
  const summary = [];
  const changes = [];
  for (const [stationId, name] of plants) {
    let cloudRows = [];
    for (const month of ["2026-11", "2026-12"]) {
      const response = await solisPost("/api/chart/station/month", {id:stationId,time:month,month,timeZone:5,money:"PKR"});
      if (Array.isArray(response.data)) cloudRows.push(...response.data);
    }
    const last30 = cloudRows.filter((r) => { const d = String(r.dateStr || r.date || ""); return d >= "2026-11-18" && d <= "2026-12-17"; });
    let changedDays = 0, missingDb = 0, totalAbs = {pv:0,load:0,charge:0,discharge:0,import:0,export:0};
    for (const row of last30) {
      const date = String(row.dateStr || row.date);
      const cloud = {pv:num(row.produceEnergy ?? row.energy ?? row.pvAndAcCoupledEnergy),load:num(row.consumeEnergy ?? row.homeLoadEnergy),charge:num(row.batteryChargeEnergy),discharge:num(row.batteryDischargeEnergy),import:num(row.gridPurchasedEnergy),export:num(row.gridSellEnergy)};
      const local = dbMap.get(`${stationId}:${date}`);
      if (!local) { missingDb++; changes.push({plant:name,date,type:"MISSING_DB_ROW"}); continue; }
      const diff = {};
      for (const key of Object.keys(totalAbs)) { const delta = Number((cloud[key] ?? 0) - (Number(local[key]) || 0)); totalAbs[key] += Math.abs(delta); if (Math.abs(delta) >= 0.1) diff[key] = Number(delta.toFixed(2)); }
      if (Object.keys(diff).length) { changedDays++; changes.push({plant:name,date,...diff}); }
    }
    summary.push({plant:name,cloudDays:last30.length,changedDays,missingDb,totalAbs:Object.fromEntries(Object.entries(totalAbs).map(([k,v])=>[k,Number(v.toFixed(2))]))});
  }
  console.log("SUMMARY"); console.table(summary);
  console.log("CHANGES"); console.table(changes);
  await db.end();
}
main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
