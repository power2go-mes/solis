"use strict";

const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Pool } = require("./dashboard/node_modules/pg");

const SOLIS_API_BASE = "https://www.soliscloud.com";
const TIME_ZONE = 5;
const LANGUAGE = "2";
const SOLIS_VERSION = "5.3.001";

const USERNAME = process.env.SOLIS_USERNAME || "najeebomar123";
const PASSWORD = process.env.SOLIS_PASSWORD || "maxgreen@123";
const PLANT_ID = "1298491919451011621";
const PLANT_NAME = "Najeeb omar";
const INVERTER_SN = "1033310268130488";
const START_DATE = "2026-11-17";
const INTERVAL_MS = 5 * 60 * 1000;

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    process.env.SUPABASE_DB_URL ||
    "postgresql://postgres.jimlvgbbgomrhaqrzllx:Abdul1367453390@aws-1-ap-south-1.pooler.supabase.com:6543/postgres",
  ssl: { rejectUnauthorized: false },
});

let sessionCookie = "";
let sessionToken = "";

function getFromCollector(varName) {
  const collectorPath = path.join(__dirname, "solis_collector_standalone.js");
  if (!fs.existsSync(collectorPath)) return "";
  const source = fs.readFileSync(collectorPath, "utf8");
  const match = source.match(new RegExp(`\\bconst\\s+${varName}\\s*=\\s*(["'])(.*?)\\1`));
  return match ? match[2] : "";
}

const API_KEY_ID = process.env.SOLIS_KEY_ID?.trim() || getFromCollector("SOLIS_KEY_ID");
const API_SECRET = process.env.SOLIS_HMAC_SECRET?.trim() || getFromCollector("SOLIS_HMAC_SECRET") || "68a2585113334900a08d07c5385e6a7c";

function md5Hex(v) {
  return crypto.createHash("md5").update(v, "utf8").digest("hex");
}
function md5Base64(v) {
  return crypto.createHash("md5").update(v, "utf8").digest("base64");
}
function getTodayPkt() {
  return new Date(Date.now() + TIME_ZONE * 3600 * 1000).toISOString().slice(0, 10);
}

function findSessionToken(value) {
  if (!value || typeof value !== "object") return "";
  const tokenKeys = new Set(["token", "accesstoken", "sessiontoken", "logintoken"]);
  for (const [k, v] of Object.entries(value)) {
    if (tokenKeys.has(k.toLowerCase().replace(/[_-]/g, "")) && typeof v === "string" && v) return v;
  }
  for (const v of Object.values(value)) {
    const t = findSessionToken(v);
    if (t) return t;
  }
  return "";
}

function postRequest(apiPath, body) {
  return new Promise((resolve, reject) => {
    const bodyString = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = md5Base64(bodyString);
    const signPath = apiPath.replace(/^\/api/, "");
    const signString = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
    const signature = crypto.createHmac("sha1", API_SECRET).update(signString, "utf8").digest("base64");
    const headers = {
      "Content-Type": "application/json;charset=UTF-8",
      "Content-MD5": contentMd5,
      Authorization: `WEB ${API_KEY_ID}:${signature}`,
      Time: date,
      Accept: "application/json, text/plain, */*",
      Language: LANGUAGE,
      "X-Cloud-Platform": "GLY",
      Version: SOLIS_VERSION,
      Platform: "Web",
      "Content-Length": Buffer.byteLength(bodyString),
    };
    if (sessionCookie) headers.Cookie = sessionCookie;
    if (sessionToken) headers.token = sessionToken;

    const req = https.request(
      { hostname: "www.soliscloud.com", port: 443, path: apiPath, method: "POST", headers, timeout: 25000 },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          for (const cookie of res.headers["set-cookie"] || []) {
            const pair = cookie.split(";")[0];
            const sep = pair.indexOf("=");
            if (sep < 0) continue;
            const name = pair.slice(0, sep).toLowerCase();
            if (name === "token") {
              sessionToken = pair.slice(sep + 1);
              sessionCookie = pair;
            } else if (name === "acw_tc") {
              sessionCookie = sessionCookie ? `${sessionCookie}; ${pair}` : pair;
            }
          }
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const tok = findSessionToken(json) || res.headers.token || "";
            if (tok) sessionToken = tok;
            resolve({ status: res.statusCode || 0, json });
          } catch {
            reject(new Error(`${apiPath} returned non-JSON (HTTP ${res.statusCode})`));
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`${apiPath} timed out`)));
    req.write(bodyString);
    req.end();
  });
}

async function login() {
  sessionCookie = "";
  sessionToken = "";
  const res = await postRequest("/api/user/login2", {
    userInfo: USERNAME,
    passWord: md5Hex(PASSWORD),
    yingZhenType: 1,
    localTime: Date.now(),
    localTimeZone: TIME_ZONE,
    language: LANGUAGE,
  });
  if (res.status < 200 || res.status >= 300 || res.json?.success === false || !sessionToken) {
    throw new Error(`Login failed: ${res.json?.msg || res.status}`);
  }
  console.log(`[Auth] Logged in as ${USERNAME}`);
}

async function saveCurveForDate(dateStr) {
  const res = await postRequest("/api/chart/station/day/v2", {
    id: PLANT_ID,
    time: dateStr,
    timeZone: TIME_ZONE,
  });
  const d = res.json?.data;
  if (!d || !Array.isArray(d.time) || d.time.length === 0) return 0;

  const timeStr = Array.isArray(d.timeStr) ? d.timeStr : [];
  const solar = d.pvAndAcCoupledPowerList || d.powerList || [];
  const battery = d.batteryPower || [];
  const grid = d.psum || d.gridPowerList || [];
  const hasValues = (arr) => Array.isArray(arr) && arr.some((v) => v !== null && v !== undefined);
  const load = hasValues(d.totalAndSmartLoadPowerList)
    ? d.totalAndSmartLoadPowerList
    : hasValues(d.totalLoadPowerList)
      ? d.totalLoadPowerList
      : hasValues(d.familyLoadPowerList)
        ? d.familyLoadPowerList
        : hasValues(d.bypassLoadPowerList)
          ? d.bypassLoadPowerList
          : [];
  const soc = d.batteryCapacitySocList || [];

  let saved = 0;
  for (let i = 0; i < d.time.length; i++) {
    let epoch = Number(d.time[i]);
    if (epoch > 1000000000000) epoch = Math.floor(epoch / 1000);
    let t = timeStr[i] || new Date((epoch + TIME_ZONE * 3600) * 1000).toISOString().slice(11, 19);
    if (t.length === 5) t += ":00";
    const recordedAt = new Date(epoch * 1000).toISOString();

    const batW = Number(battery[i] ?? 0);
    const solW = Number(solar[i] ?? 0);
    const grdW = Number(grid[i] ?? 0);
    const ldW = load[i] != null ? Number(load[i]) : Math.max(0, solW - grdW - batW);
    const batState = batW > 50 ? "Charging" : batW < -50 ? "Discharging" : "Idle";

    await pool.query(
      `INSERT INTO solis_battery_power_curve
        (station_id, curve_date, timestamp_epoch, time_str,
         battery_power_w, battery_power_kw, battery_state,
         battery_soc, solar_power_w, solar_power_kw,
         grid_power_w, grid_power_kw, load_power_w, load_power_kw)
       VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (station_id, curve_date, time_str) DO UPDATE SET
         timestamp_epoch = EXCLUDED.timestamp_epoch,
         battery_power_w = EXCLUDED.battery_power_w,
         battery_power_kw = EXCLUDED.battery_power_kw,
         battery_state = EXCLUDED.battery_state,
         battery_soc = EXCLUDED.battery_soc,
         solar_power_w = EXCLUDED.solar_power_w,
         solar_power_kw = EXCLUDED.solar_power_kw,
         grid_power_w = EXCLUDED.grid_power_w,
         grid_power_kw = EXCLUDED.grid_power_kw,
         load_power_w = EXCLUDED.load_power_w,
         load_power_kw = EXCLUDED.load_power_kw
       WHERE (
         solis_battery_power_curve.solar_power_w,
         solis_battery_power_curve.battery_power_w,
         solis_battery_power_curve.grid_power_w,
         solis_battery_power_curve.load_power_w,
         solis_battery_power_curve.battery_soc
       ) IS DISTINCT FROM (
         EXCLUDED.solar_power_w,
         EXCLUDED.battery_power_w,
         EXCLUDED.grid_power_w,
         EXCLUDED.load_power_w,
         EXCLUDED.battery_soc
       )`,
      [
        PLANT_ID,
        dateStr,
        epoch,
        t,
        batW,
        batW / 1000,
        batState,
        Number(soc[i] ?? 0),
        solW,
        solW / 1000,
        grdW,
        grdW / 1000,
        ldW,
        ldW / 1000,
      ]
    );
    saved++;
  }
  return saved;
}

let INVERTER_ID = "";

async function saveInverterDayCurve(dateStr) {
  if (!INVERTER_ID) {
    const listRes = await postRequest("/api/inverter/list", {
      pageNo: 1,
      pageSize: 10,
      stationId: PLANT_ID,
    });
    const inv = (listRes.json?.data?.page?.records || listRes.json?.data?.records || [])[0];
    if (inv?.id) INVERTER_ID = String(inv.id);
  }

  const res = await postRequest("/api/chart/inverter/day", {
    id: INVERTER_ID || undefined,
    sn: INVERTER_SN,
    time: dateStr,
    timeZone: TIME_ZONE,
  });
  const rows = Array.isArray(res.json?.data) ? res.json.data : [];
  let saved = 0;
  for (const r of rows) {
    let t = r.timeStr || r.dataTimestampStr || "";
    if (!t && r.dataTimestamp) {
      t = new Date((Number(r.dataTimestamp) / 1000 + TIME_ZONE * 3600) * 1000).toISOString().slice(11, 19);
    }
    if (t.length === 5) t += ":00";
    if (!t) continue;
    await pool.query(
      `INSERT INTO solis_inverter_day_curve (
         inverter_sn, curve_date, time_str, pac_kw,
         battery_power_kw, battery_soc, battery_voltage,
         inverter_temp_c, e_today
       ) VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (inverter_sn, curve_date, time_str) DO UPDATE SET
         pac_kw = EXCLUDED.pac_kw,
         battery_power_kw = EXCLUDED.battery_power_kw,
         battery_soc = EXCLUDED.battery_soc,
         battery_voltage = EXCLUDED.battery_voltage,
         inverter_temp_c = EXCLUDED.inverter_temp_c,
         e_today = EXCLUDED.e_today
       WHERE (
         solis_inverter_day_curve.pac_kw,
         solis_inverter_day_curve.battery_power_kw,
         solis_inverter_day_curve.battery_soc,
         solis_inverter_day_curve.battery_voltage,
         solis_inverter_day_curve.inverter_temp_c,
         solis_inverter_day_curve.e_today
       ) IS DISTINCT FROM (
         EXCLUDED.pac_kw,
         EXCLUDED.battery_power_kw,
         EXCLUDED.battery_soc,
         EXCLUDED.battery_voltage,
         EXCLUDED.inverter_temp_c,
         EXCLUDED.e_today
       )`,
      [
        INVERTER_SN,
        dateStr,
        t,
        Number(r.pac ?? 0) / 1000,
        Number(r.batteryPower ?? 0) / 1000,
        Number(r.batteryCapacitySoc ?? 0),
        Number(r.batteryVoltage ?? 0),
        Number(r.inverterTemperature ?? 0),
        Number(r.eToday ?? 0),
      ]
    );
    saved++;
  }
  return saved;
}

async function saveMonthEnergy(monthStr) {
  const res = await postRequest("/api/chart/station/month", {
    id: PLANT_ID,
    month: monthStr,
    timeZone: TIME_ZONE,
    money: "PKR",
  });
  const rows = Array.isArray(res.json?.data) ? res.json.data : [];
  let saved = 0;
  for (const r of rows) {
    const dateStr = r.dateStr || r.date;
    if (!dateStr) continue;
    await pool.query(
      `INSERT INTO solis_daily_energy
        (station_id, energy_date, solar_pv_kwh, battery_charge_kwh, battery_discharge_kwh, house_load_kwh, grid_sold_kwh, grid_purchased_kwh)
       VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (station_id, energy_date) DO UPDATE SET
         solar_pv_kwh = EXCLUDED.solar_pv_kwh,
         battery_charge_kwh = EXCLUDED.battery_charge_kwh,
         battery_discharge_kwh = EXCLUDED.battery_discharge_kwh,
         house_load_kwh = EXCLUDED.house_load_kwh,
         grid_sold_kwh = EXCLUDED.grid_sold_kwh,
         grid_purchased_kwh = EXCLUDED.grid_purchased_kwh`,
      [
        PLANT_ID,
        dateStr,
        Number(r.pvAndAcCoupledEnergy ?? r.energy ?? 0),
        Number(r.batteryChargeEnergy ?? 0),
        Number(r.batteryDischargeEnergy ?? 0),
        Number(r.totalAndSmartLoadEnergy ?? r.homeLoadEnergy ?? 0),
        Number(r.gridSellEnergy ?? 0),
        Number(r.gridPurchasedEnergy ?? 0),
      ]
    );
    saved++;
  }
  return saved;
}

async function syncLive() {
  const res = await postRequest("/api/station/detailMix", {
    id: PLANT_ID,
    localTime: Date.now(),
    localTimeZone: TIME_ZONE,
    language: LANGUAGE,
  });
  const d = res.json?.data;
  if (!d) return;

  const batKw = Number(d.batteryPower || 0);
  const batDir = batKw > 0.05 ? "Charging" : batKw < -0.05 ? "Discharging" : "Idle";
  await pool.query(
    `INSERT INTO solis_telemetry_latest
      (station_id, station_name, location, installed_capacity_kw, solar_power_kw, battery_soc, battery_power_kw, battery_direction, grid_power_kw, load_power_kw, summary, raw_data, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
     ON CONFLICT (station_id) DO UPDATE SET
       station_name = EXCLUDED.station_name,
       installed_capacity_kw = EXCLUDED.installed_capacity_kw,
       solar_power_kw = EXCLUDED.solar_power_kw,
       battery_soc = EXCLUDED.battery_soc,
       battery_power_kw = EXCLUDED.battery_power_kw,
       battery_direction = EXCLUDED.battery_direction,
       grid_power_kw = EXCLUDED.grid_power_kw,
       load_power_kw = EXCLUDED.load_power_kw,
       summary = EXCLUDED.summary,
       raw_data = EXCLUDED.raw_data,
       updated_at = NOW()`,
    [
      PLANT_ID,
      d.stationName || PLANT_NAME,
      "Karachi, Pakistan",
      Number(d.capacity || 12),
      Number(d.power || 0),
      Number(d.batteryPercent || 0),
      Math.abs(batKw),
      batDir,
      Number(d.psum || 0),
      Number(d.totalAndSmartLoadPower ?? d.totalLoadPower ?? d.familyLoadPower ?? 0),
      JSON.stringify({ dayEnergy: Number(d.dayEnergy || 0) }),
      JSON.stringify(d),
    ]
  );

  const today = getTodayPkt();
  const curveCount = await saveCurveForDate(today);
  const invCurveCount = await saveInverterDayCurve(today);
  const energyCount = await saveMonthEnergy(today.slice(0, 7));

  let bmsCount = 0;
  try {
    const bmsRes = await postRequest("/api/battery/detailList", {
      pageNo: 1,
      pageSize: 50,
      stationId: PLANT_ID,
    });
    const records = bmsRes.json?.data?.records || bmsRes.json?.data?.page?.records || [];
    for (const b of records) {
      await pool.query(
        `INSERT INTO solis_bms_telemetry
          (station_id, inverter_sn, battery_sn, soc, soh, voltage_v, current_a, power_w, temp_c, raw_data, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
        [
          PLANT_ID,
          b.inverterSn || INVERTER_SN,
          b.batterySn || b.sn || `${INVERTER_SN}-BAT`,
          Number(b.soc ?? b.batteryCapacitySoc ?? 0),
          Number(b.soh ?? b.batteryHealthSoh ?? 100),
          Number(b.voltage ?? b.batteryVoltage ?? 0),
          Number(b.current ?? b.batteryCurrent ?? 0),
          Number(b.power ?? b.batteryPower ?? 0),
          Number(b.temp ?? b.batteryTemp ?? 0),
          JSON.stringify(b),
        ]
      );
      bmsCount++;
    }
    if (bmsCount === 0) {
      await pool.query(
        `INSERT INTO solis_bms_telemetry
          (station_id, inverter_sn, battery_sn, recorded_at, soc_percent, soh_percent, bms_state, battery_voltage, battery_current, bms_power_kw, raw)
         VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7, $8, $9, $10)`,
        [
          PLANT_ID,
          INVERTER_SN,
          `${INVERTER_SN}-INV-BAT`,
          Number(d.batteryPercent || 0),
          100,
          batKw > 0.05 ? 1 : batKw < -0.05 ? 2 : 0,
          0,
          0,
          batKw,
          JSON.stringify({ source: "inverter_fallback", batteryPercent: d.batteryPercent, batteryPower: d.batteryPower }),
        ]
      );
      bmsCount = 1;
    }
  } catch (e) {
    console.error("[BMS Fetch Error]", e.message);
  }

  console.log(`[${new Date().toLocaleTimeString()}] Synced ${PLANT_NAME}: PV ${d.power} kW, Yield ${d.dayEnergy} kWh, Curve ${curveCount} pts, Month ${energyCount} days, BMS ${bmsCount} packs`);
}

async function backfillAll() {
  console.log(`[Backfill] Pulling all historical data from ${START_DATE} to ${getTodayPkt()}...`);
  const end = new Date(getTodayPkt() + "T00:00:00Z");
  const cur = new Date(START_DATE + "T00:00:00Z");
  const months = new Set();

  while (cur <= end) {
    const dateStr = cur.toISOString().slice(0, 10);
    months.add(dateStr.slice(0, 7));
    const n = await saveCurveForDate(dateStr);
    const invN = await saveInverterDayCurve(dateStr);
    console.log(`  -> ${dateStr}: ${n} station curve + ${invN} inverter curve intervals saved`);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  for (const m of months) {
    const n = await saveMonthEnergy(m);
    console.log(`  -> Month ${m}: ${n} daily energy rows saved`);
  }
}

async function main() {
  const isBackfillOnly = process.argv.includes("--backfill-only");
  await login();
  await syncLive();

  if (process.argv.includes("--backfill") || isBackfillOnly) {
    await backfillAll();
  }

  if (isBackfillOnly) {
    await pool.end();
    return;
  }

  console.log(`[Daemon] Polling ${PLANT_NAME} (${PLANT_ID}) every 5 minutes...`);
  setInterval(async () => {
    try {
      await syncLive();
    } catch (err) {
      console.error("[Sync Error]", err.message);
      try {
        await login();
      } catch (e) {
        console.error("[Re-login Error]", e.message);
      }
    }
  }, INTERVAL_MS);
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
