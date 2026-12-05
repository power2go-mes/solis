"use strict";

const https = require("https");
const crypto = require("crypto");
const fs = require("node:fs");
const path = require("node:path");
for (const name of [".env.collector.local", ".env.local"]) {
  const file = path.join(__dirname, name);
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
let Pool;
try {
  ({ Pool } = require("pg"));
} catch {
  ({ Pool } = require("./dashboard/node_modules/pg"));
}

const SOLIS_KEY_ID = "2424";
const SOLIS_HMAC_SECRET = "5704383536604a8bb94c83ebc059aa8c";
const TIME_ZONE = 5;
const LANGUAGE = "2";
const SOLIS_VERSION = "5.3.001";
const INTERVAL_MS = 5 * 60 * 1000;

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required.");
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const ACCOUNTS = [
  {
    label: "MAIN",
    username: "qasim moosvi",
    password: "POWER2GO",
    plants: [
      { id: "1298491919451014032", name: "Towfiq chinoy", location: "Karachi, Pakistan", capacityKwp: 29.67, inverters: [{ sn: "1053050258180112", id: "1308675217950425926" }] },
      { id: "1298491919450797504", name: "Menu Karachi Office", location: "Karachi, Pakistan", capacityKwp: 80.0, inverters: [{ sn: "1053050258180057", id: "1308675217950425937" }, { sn: "1053050258140015", id: "1308675217950425397" }] },
      { id: "1298491919450873747", name: "36 Chenab", location: "Lahore, Pakistan", capacityKwp: 25.155, inverters: [{ sn: "1053010259280019", id: "1308675217950513392" }] },
      { id: "1298491919450958553", name: "OPL Residence", location: "Gharo, Pakistan", capacityKwp: 55.5, inverters: [{ sn: "1053050258110159", id: "1308675217950440077" }] },
      { id: "1298491919450740581", name: "P2G 50KW", location: "Karachi, Pakistan", capacityKwp: 32.0, inverters: [{ sn: "1053050255210107", id: "1308675217949880638" }] },
      { id: "1298491919450840394", name: "P2G 1ST 6kw", location: "Karachi, Pakistan", capacityKwp: 20.0, inverters: [{ sn: "1031731257050184", id: "1308675217950080058" }] },
      { id: "1298491919450851319", name: "P2G 20kw", location: "Karachi, Pakistan", capacityKwp: 18.0, inverters: [{ sn: "1033161256090193", id: "1308675217950003743" }] },
      { id: "1298491919450734544", name: "P2G 15KW", location: "Karachi, Pakistan", capacityKwp: 20.0, inverters: [{ sn: "1033320253150969", id: "1308675217949806488" }] },
    ],
  },
  {
    label: "NAJEEB",
    username: "najeebomar123",
    password: "maxgreen@123",
    plants: [
      { id: "1298491919451011621", name: "Najeeb omar", location: "Karachi, Pakistan", capacityKwp: 12.0, inverterSn: "1033310268130488" },
    ],
  },
];
const adnanUsername = process.env.SOLIS_ADNAN_USERNAME;
const adnanPassword = process.env.SOLIS_ADNAN_PASSWORD;
if (Boolean(adnanUsername) !== Boolean(adnanPassword)) {
  throw new Error("Set both SOLIS_ADNAN_USERNAME and SOLIS_ADNAN_PASSWORD.");
}
if (adnanUsername && adnanPassword) {
  ACCOUNTS.push({
    label: "ADNAN",
    username: adnanUsername,
    password: adnanPassword,
    plants: [{
      id: "1298491919450021639",
      name: "Adnan home",
      location: "Pakistan",
      capacityKwp: 46.2,
      readBatteryFromInverter: true,
      inverters: [{sn: "1053050256160016", id: "1308675217950224152"}],
    }],
  });
}

function md5Hex(v) {
  return crypto.createHash("md5").update(v, "utf8").digest("hex");
}
function md5Base64(v) {
  return crypto.createHash("md5").update(v, "utf8").digest("base64");
}
function getTodayPkt() {
  return new Date(Date.now() + TIME_ZONE * 3600 * 1000).toISOString().slice(0, 10);
}
function getYesterdayPkt() {
  return new Date(Date.now() + TIME_ZONE * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
}

let isFirstCycle = true;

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

function createSession(account) {
  let sessionCookie = "";
  let sessionToken = "";

  function post(apiPath, body) {
    return new Promise((resolve, reject) => {
      const bodyString = JSON.stringify(body);
      const date = new Date().toUTCString();
      const contentMd5 = md5Base64(bodyString);
      const signPath = apiPath.replace(/^\/api/, "");
      const signString = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
      const signature = crypto.createHmac("sha1", SOLIS_HMAC_SECRET).update(signString, "utf8").digest("base64");
      const headers = {
        "Content-Type": "application/json;charset=UTF-8",
        "Content-MD5": contentMd5,
        Authorization: `WEB ${SOLIS_KEY_ID}:${signature}`,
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
    const res = await post("/api/user/login2", {
      userInfo: account.username,
      passWord: md5Hex(account.password),
      yingZhenType: 1,
      localTime: Date.now(),
      localTimeZone: TIME_ZONE,
      language: LANGUAGE,
    });
    if (res.status < 200 || res.status >= 300 || res.json?.success === false || !sessionToken) {
      throw new Error(`[${account.label}] Login failed: ${res.json?.msg || res.status}`);
    }
    console.log(`[${account.label}] Authenticated as ${account.username}`);
  }

  return { post, login };
}

async function saveInverterBatteries(session, plant) {
  const numberOrNull = (value) =>
    value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  let saved = 0;
  for (const { sn } of plant.inverters) {
    const response = await session.post("/api/inverter/detail", { sn });
    const detail = response.json?.data;
    const at = numberOrNull(detail?.dataTimestamp);
    if (!at || !Array.isArray(detail?.batteryList) || !detail.batteryList.length) {
      throw new Error(`SolisCloud returned no timestamped battery readings (HTTP ${response.status})`);
    }
    for (const battery of detail.batteryList) {
      if (!battery.batterySn) continue;
      const powerW = numberOrNull(battery.batteryPowerBms);
      const minV = numberOrNull(battery.bmsMinU);
      const maxV = numberOrNull(battery.bmsMaxU);
      const result = await pool.query(
        `INSERT INTO solis_bms_telemetry (
           station_id, inverter_sn, battery_sn, recorded_at,
           soc_percent, soh_percent, battery_voltage, battery_current, bms_power_kw,
           min_cell_voltage, max_cell_voltage, cell_voltage_delta_mv,
           min_cell_location, max_cell_location, avg_temp_c, min_temp_c, max_temp_c,
           min_temp_location, max_temp_location, loop_cycles, battery_type, raw
         )
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
         WHERE NOT EXISTS (
           SELECT 1 FROM solis_bms_telemetry
           WHERE station_id = $1 AND inverter_sn = $2 AND battery_sn = $3 AND recorded_at = $4
         )`,
        [
          plant.id, sn, battery.batterySn, new Date(at),
          numberOrNull(battery.batteryCapacitySoc), numberOrNull(battery.batteryHealthSoh),
          numberOrNull(battery.storageBatteryVoltage ?? battery.batteryVoltage),
          numberOrNull(battery.bstteryCurrent ?? battery.storageBatteryCurrent),
          powerW == null ? null : powerW / 1000,
          minV, maxV, minV == null || maxV == null ? null : Math.round(Math.abs(maxV - minV) * 1000),
          battery.bmsMinuLocStr ?? null, battery.bmsMaxuLocStr ?? null,
          numberOrNull(battery.bmsTemp), numberOrNull(battery.bmsMinTemp), numberOrNull(battery.bmsMaxTemp),
          battery.bmsMintempLocStr ?? null, battery.bmsMaxtempLocStr ?? null,
          numberOrNull(battery.bmsLoopNum), battery.batteryTypeName ?? null, JSON.stringify(battery),
        ]
      );
      saved += result.rowCount;
    }
  }
  return saved;
}

function curveBatch(points) {
  const rows = [...points.values()];
  const width = rows[0].length;
  return {
    placeholders: rows.map((row, index) =>
      `(${row.map((_, column) => `$${index * width + column + 1}`).join(", ")})`
    ).join(", "),
    values: rows.flat(),
  };
}

async function syncPlant(session, plant) {
  const today = getTodayPkt();

  // 1. Live snapshot
  const liveRes = await session.post("/api/station/detailMix", {
    id: plant.id,
    localTime: Date.now(),
    localTimeZone: TIME_ZONE,
    language: LANGUAGE,
  });
  const d = liveRes.json?.data;
  if (!d) console.warn(`[WARN] detailMix ${plant.name}:`, liveRes.json?.msg || liveRes.status);
  if (d) {
    const batKw = Number(d.batteryPower || 0);
    const batDir = batKw > 0.05 ? "Charging" : batKw < -0.05 ? "Discharging" : "Idle";
    const loadKw = Number(d.totalAndSmartLoadPower ?? d.totalLoadPower ?? d.familyLoadPower ?? 0);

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
        plant.id,
        d.stationName || plant.name,
        plant.location,
        Number(d.capacity || plant.capacityKwp),
        Number(d.power || 0),
        Number(d.batteryPercent || 0),
        Math.abs(batKw),
        batDir,
        Number(d.psum || 0),
        loadKw,
        JSON.stringify({ dayEnergy: Number(d.dayEnergy || 0) }),
        JSON.stringify(d),
      ]
    );
  }

  // 2. Station 5-min curve (today + yesterday on startup to catch up overnight/12h gaps)
  const datesToSync = isFirstCycle ? [getYesterdayPkt(), today] : [today];
  let curveSaved = 0;
  for (const targetDate of datesToSync) {
    const curveRes = await session.post("/api/chart/station/day/v2", {
      id: plant.id,
      time: targetDate,
      timeZone: TIME_ZONE,
    });
    const cd = curveRes.json?.data;
    if (cd && Array.isArray(cd.time) && cd.time.length > 0) {
      const timeStr = Array.isArray(cd.timeStr) ? cd.timeStr : [];
      const solar = cd.pvAndAcCoupledPowerList || cd.powerList || [];
      const battery = cd.batteryPower || [];
      const grid = cd.psum || cd.gridPowerList || [];
      const hasValues = (arr) => Array.isArray(arr) && arr.some((v) => v !== null && v !== undefined);
      const load = hasValues(cd.totalAndSmartLoadPowerList)
        ? cd.totalAndSmartLoadPowerList
        : hasValues(cd.totalLoadPowerList)
          ? cd.totalLoadPowerList
          : hasValues(cd.familyLoadPowerList)
            ? cd.familyLoadPowerList
            : hasValues(cd.bypassLoadPowerList)
              ? cd.bypassLoadPowerList
              : [];
      const soc = cd.batteryCapacitySocList || [];

      const points = new Map();
      for (let i = 0; i < cd.time.length; i++) {
        let epoch = Number(cd.time[i]);
        if (epoch > 1000000000000) epoch = Math.floor(epoch / 1000);
        let t = timeStr[i] || new Date((epoch + TIME_ZONE * 3600) * 1000).toISOString().slice(11, 19);
        if (t.length === 5) t += ":00";
        const batW = Number(battery[i] ?? 0);
        const solW = Number(solar[i] ?? 0);
        const grdW = Number(grid[i] ?? 0);
        const ldW = load[i] != null ? Number(load[i]) : Math.max(0, solW - grdW - batW);
        const batState = batW > 50 ? "Charging" : batW < -50 ? "Discharging" : "Idle";

        points.set(t, [plant.id, targetDate, epoch, t, batW, batW / 1000, batState, Number(soc[i] ?? 0), solW, solW / 1000, grdW, grdW / 1000, ldW, ldW / 1000]);
      }
      if (points.size) {
        const batch = curveBatch(points);
        const result = await pool.query(
          `INSERT INTO solis_battery_power_curve
            (station_id, curve_date, timestamp_epoch, time_str,
             battery_power_w, battery_power_kw, battery_state,
             battery_soc, solar_power_w, solar_power_kw,
             grid_power_w, grid_power_kw, load_power_w, load_power_kw)
           VALUES ${batch.placeholders}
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
          batch.values
        );
        curveSaved += result.rowCount;
      }
    }
  }

  // 3. Monthly daily energy (current month + previous month on startup)
  const prevMonthDate = new Date(Date.now() + TIME_ZONE * 3600 * 1000);
  prevMonthDate.setUTCMonth(prevMonthDate.getUTCMonth() - 1);
  const prevMonth = prevMonthDate.toISOString().slice(0, 7);
  const monthsToSync = isFirstCycle ? [prevMonth, today.slice(0, 7)] : [today.slice(0, 7)];

  for (const targetMonth of monthsToSync) {
    const monthRes = await session.post("/api/chart/station/month", {
      id: plant.id,
      month: targetMonth,
      timeZone: TIME_ZONE,
      money: "PKR",
    });
    const mRows = Array.isArray(monthRes.json?.data) ? monthRes.json.data : [];
    for (const r of mRows) {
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
          plant.id,
          dateStr,
          Number(r.pvAndAcCoupledEnergy || r.energy || 0),
          Number(r.batteryChargeEnergy ?? 0),
          Number(r.batteryDischargeEnergy ?? 0),
          Number(r.totalAndSmartLoadEnergy ?? r.homeLoadEnergy ?? 0),
          Number(r.gridSellEnergy ?? 0),
          Number(r.gridPurchasedEnergy ?? 0),
        ]
      );
    }
  }

  // 4. BMS Telemetry (/api/battery/detailList + inverter fallback)
  let bmsSaved = 0;
  if (plant.readBatteryFromInverter) {
    bmsSaved = await saveInverterBatteries(session, plant);
  } else if (plant.hasBattery !== false) try {
    const bmsRes = await session.post("/api/battery/detailList", {
      pageNo: 1,
      pageSize: 100,
    });
    const allBmsRecords = bmsRes.json?.data?.records || bmsRes.json?.data?.page?.records || [];
    const records = allBmsRecords.filter((b) => !b.stationId || String(b.stationId) === plant.id);
    for (const b of records) {
      await pool.query(
        `INSERT INTO solis_bms_telemetry
          (station_id, inverter_sn, battery_sn, recorded_at, soc_percent, soh_percent, bms_state, battery_voltage, battery_current, bms_power_kw, raw)
         VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7, $8, $9, $10)`,
        [
          plant.id,
          b.inverterSn || plant.inverterSn || "",
          b.batterySn || b.sn || `${plant.id}-BAT`,
          Number(b.soc ?? b.batteryCapacitySoc ?? 0),
          Number(b.soh ?? b.batteryHealthSoh ?? 100),
          Number(b.power ?? 0) > 0.05 ? 1 : Number(b.power ?? 0) < -0.05 ? 2 : 0,
          Number(b.voltage ?? b.batteryVoltage ?? 0),
          Number(b.current ?? b.batteryCurrent ?? 0),
          Number(b.power ?? b.batteryPower ?? 0) / 1000,
          JSON.stringify(b),
        ]
      );
      bmsSaved++;
    }
    const fallbackInvSn = plant.inverterSn || plant.inverters?.[0]?.sn || "";
    if (bmsSaved === 0 && d && fallbackInvSn) {
      const batKw = Number(d.batteryPower || 0);
      await pool.query(
        `INSERT INTO solis_bms_telemetry
          (station_id, inverter_sn, battery_sn, recorded_at, soc_percent, soh_percent, bms_state, battery_voltage, battery_current, bms_power_kw, raw)
         VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7, $8, $9, $10)`,
        [
          plant.id,
          fallbackInvSn,
          `${fallbackInvSn}-INV-BAT`,
          Number(d.batteryPercent || 0),
          100,
          batKw > 0.05 ? 1 : batKw < -0.05 ? 2 : 0,
          0,
          0,
          batKw,
          JSON.stringify({ source: "inverter_fallback", batteryPercent: d.batteryPercent, batteryPower: d.batteryPower }),
        ]
      );
      bmsSaved = 1;
    }
  } catch (e) {
    console.warn(`[WARN] BMS ${plant.name}:`, e.message);
  }

  // 5. Inverter Day Curve (/api/chart/inverter/day)
  let invCurveSaved = 0;
  try {
    let invRecords = plant.inverters || [];
    if (invRecords.length === 0) {
      const invListRes = await session.post("/api/inverter/list", {
        pageNo: 1,
        pageSize: 20,
        stationId: plant.id,
      });
      invRecords = invListRes.json?.data?.page?.records || invListRes.json?.data?.records || [];
    }
    for (const inv of invRecords) {
      if (!inv?.sn) continue;
      const invDayRes = await session.post("/api/chart/inverter/day", {
        id: inv.id ? String(inv.id) : undefined,
        sn: inv.sn,
        time: today,
        timeZone: TIME_ZONE,
      });
      const invRows = Array.isArray(invDayRes.json?.data) ? invDayRes.json.data : [];
      const points = new Map();
      for (const r of invRows) {
        let t = r.timeStr || r.dataTimestampStr || "";
        if (!t && r.dataTimestamp) {
          t = new Date((Number(r.dataTimestamp) / 1000 + TIME_ZONE * 3600) * 1000).toISOString().slice(11, 19);
        }
        if (t.length === 5) t += ":00";
        if (!t) continue;
        points.set(t, [
          inv.sn,
          today,
          t,
          Number(r.pac ?? 0) / 1000,
          Number(r.batteryPower ?? 0) / 1000,
          Number(r.batteryCapacitySoc ?? 0),
          Number(r.batteryVoltage ?? 0),
          Number(r.inverterTemperature ?? 0),
          Number(r.eToday ?? 0),
          r.bypassLoadPower != null ? Number(r.bypassLoadPower) / 1000 : null,
          r.uAc1 != null ? Number(r.uAc1) : null,
          r.uAc2 != null ? Number(r.uAc2) : null,
          r.uAc3 != null ? Number(r.uAc3) : null,
          r.iAc1 != null ? Number(r.iAc1) : null,
          r.iAc2 != null ? Number(r.iAc2) : null,
          r.iAc3 != null ? Number(r.iAc3) : null,
        ]);
      }
      if (points.size) {
        const batch = curveBatch(points);
        const result = await pool.query(
          `INSERT INTO solis_inverter_day_curve (
             inverter_sn, curve_date, time_str, pac_kw,
             battery_power_kw, battery_soc, battery_voltage,
             inverter_temp_c, e_today,
             bypass_load_kw, u_ac1, u_ac2, u_ac3, i_ac1, i_ac2, i_ac3
           ) VALUES ${batch.placeholders}
           ON CONFLICT (inverter_sn, curve_date, time_str) DO UPDATE SET
             pac_kw = EXCLUDED.pac_kw,
             battery_power_kw = EXCLUDED.battery_power_kw,
             battery_soc = EXCLUDED.battery_soc,
             battery_voltage = EXCLUDED.battery_voltage,
             inverter_temp_c = EXCLUDED.inverter_temp_c,
             e_today = EXCLUDED.e_today,
             bypass_load_kw = EXCLUDED.bypass_load_kw,
             u_ac1 = EXCLUDED.u_ac1,
             u_ac2 = EXCLUDED.u_ac2,
             u_ac3 = EXCLUDED.u_ac3,
             i_ac1 = EXCLUDED.i_ac1,
             i_ac2 = EXCLUDED.i_ac2,
             i_ac3 = EXCLUDED.i_ac3
           WHERE (
             solis_inverter_day_curve.pac_kw,
             solis_inverter_day_curve.battery_power_kw,
             solis_inverter_day_curve.battery_soc,
             solis_inverter_day_curve.battery_voltage,
             solis_inverter_day_curve.inverter_temp_c,
             solis_inverter_day_curve.e_today,
             solis_inverter_day_curve.u_ac1,
             solis_inverter_day_curve.i_ac1
           ) IS DISTINCT FROM (
             EXCLUDED.pac_kw,
             EXCLUDED.battery_power_kw,
             EXCLUDED.battery_soc,
             EXCLUDED.battery_voltage,
             EXCLUDED.inverter_temp_c,
             EXCLUDED.e_today,
             EXCLUDED.u_ac1,
             EXCLUDED.i_ac1
           )`,
          batch.values
        );
        invCurveSaved += result.rowCount;
      }
    }
  } catch (e) {
    console.warn(`[WARN] InvCurve ${plant.name}:`, e.message);
  }

  console.log(`[${new Date().toLocaleTimeString()}] Synced ${plant.name}: PV ${d?.power ?? 0} kW, Curve ${curveSaved} pts, BMS ${bmsSaved}, InvCurve ${invCurveSaved}`);
}

async function runCycle(targetPlant) {
  let failed = false;
  for (const account of ACCOUNTS) {
    const plants = targetPlant ? account.plants.filter(plant => plant.id === targetPlant) : account.plants;
    if (!plants.length) continue;
    const session = createSession(account);
    try {
      await session.login();
      for (const plant of plants) {
        try {
          await syncPlant(session, plant);
        } catch (err) {
          failed = true;
          console.error(`[${account.label}] Error syncing ${plant.name}:`, err.message);
        }
      }
    } catch (err) {
      failed = true;
      console.error(`[${account.label}] Account error:`, err.message);
    }
  }
  isFirstCycle = false;
  return !failed;
}

async function main() {
  console.log("=================================================================");
  console.log("   POWER2GO NOC — STANDALONE ALL-PLANTS 5-MIN COLLECTOR");
  console.log("=================================================================");
  const plantArg = process.argv.find(arg => arg.startsWith("--plant="));
  const targetPlant = plantArg?.slice("--plant=".length);
  if (plantArg && !ACCOUNTS.some(account => account.plants.some(plant => plant.id === targetPlant))) {
    throw new Error("Plant is not configured in the collector.");
  }
  if (process.argv.includes("--once")) {
    try {
      if (!await runCycle(targetPlant)) process.exitCode = 1;
    } finally {
      await pool.end();
    }
    return;
  }
  while (true) {
    await runCycle(targetPlant);
    await new Promise(resolve => setTimeout(resolve, INTERVAL_MS));
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Fatal:", err.message);
    process.exit(1);
  });
}

module.exports = { ACCOUNTS, createSession, pool, getTodayPkt };
