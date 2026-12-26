/**
 * SolisCloud Live Data Collector — High-Performance Automated Sync Engine
 * Targets: 5 Active Client Plants
 * Collects live detailMix, latest 5-min curves, and today's energy totals,
 * then writes directly to Supabase solis_telemetry_latest, solis_battery_power_curve,
 * and solis_daily_energy using multi-row batch upserts.
 */

const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf8");
  const env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
      env[key] = val;
    }
  }
  return env;
}

const localEnv = {
  ...loadEnvFile(path.join(__dirname, ".env")),
  ...loadEnvFile(path.join(__dirname, ".env.local")),
  ...loadEnvFile(path.join(__dirname, ".env.test")),
  ...loadEnvFile(path.join(__dirname, "..", ".env")),
  ...loadEnvFile(path.join(__dirname, "..", ".env.local")),
  ...loadEnvFile(path.join(__dirname, "..", ".env.test")),
  ...loadEnvFile(path.join(process.cwd(), ".env")),
  ...loadEnvFile(path.join(process.cwd(), ".env.local")),
};

const solisUser = process.env.SOLIS_USERNAME || localEnv.SOLIS_USERNAME;
const solisPass = process.env.SOLIS_PASSWORD || localEnv.SOLIS_PASSWORD;
let dbUrl = process.env.DATABASE_URL || localEnv.DATABASE_URL || localEnv.SUPABASE_DB_URL;
if (dbUrl && dbUrl.includes("pooler.supabase.com:5432")) {
  dbUrl = dbUrl.replace("pooler.supabase.com:5432", "pooler.supabase.com:6543");
}

if (!solisUser || !solisPass || !dbUrl) {
  console.error("Missing required credentials (SOLIS_USERNAME, SOLIS_PASSWORD, or DATABASE_URL)");
  process.exit(1);
}

const pool = new Pool({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
  max: 3,
});

const SOLIS_API_BASE = "https://www.soliscloud.com";
const SOLIS_HMAC_SECRET = "5704383536604a8bb94c83ebc059aa8c";
const SOLIS_KEY_ID = "2424";

let sessionCookie = null;

function md5Base64(str) {
  return crypto.createHash("md5").update(str, "utf8").digest("base64");
}

function hmacSha1Base64(key, data) {
  return crypto.createHmac("sha1", key).update(data, "utf8").digest("base64");
}

function postRequest(apiPath, body) {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = md5Base64(bodyStr);
    const signPath = apiPath.replace(/^\/api/, "");
    const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
    const signature = hmacSha1Base64(SOLIS_HMAC_SECRET, signStr);

    const headers = {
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

    if (sessionCookie) {
      headers["Cookie"] = sessionCookie;
    }

    const url = new URL(SOLIS_API_BASE + apiPath);
    const options = {
      hostname: url.hostname,
      port: 443,
      path: apiPath,
      method: "POST",
      headers: headers,
      timeout: 25000,
    };

    const req = https.request(options, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => {
        const setCookie = res.headers["set-cookie"];
        if (setCookie) {
          const tokenCookie = setCookie.find((c) => c.startsWith("token="));
          if (tokenCookie) sessionCookie = tokenCookie.split(";")[0];
          const acwCookie = setCookie.find((c) => c.startsWith("acw_tc="));
          if (acwCookie) {
            const acwPart = acwCookie.split(";")[0];
            sessionCookie = sessionCookie ? `${sessionCookie}; ${acwPart}` : acwPart;
          }
        }
        try {
          resolve({ status: res.statusCode, json: JSON.parse(raw) });
        } catch (e) {
          resolve({ status: res.statusCode, rawText: raw.slice(0, 100) });
        }
      });
    });

    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.write(bodyStr);
    req.end();
  });
}

// All 9 Inverters (SN -> SolisCloud Inverter ID)
const INVERTER_ID_MAP = {
  "1053050258180057": "1308675217950425937", // Menu Karachi INV1
  "1053050258140015": "1308675217950425397", // Menu Karachi INV2
  "1053050258110159": "1308675217950440077", // OPL Residence INV
  "1053010259280019": "1308675217950513392", // 36 Chenab INV
  "1053050258180112": "1308675217950425926", // Towfiq chinoy INV
  "1053050255210107": "1308675217949880638", // P2G 50KW INV
  "1031731257050184": "1308675217950080058", // P2G 1ST 6kw INV
  "1033161256090193": "1308675217950003743", // P2G 20kw INV
  "1033320253150969": "1308675217949806488", // P2G 15KW INV
};

// All 8 authorized plants (including Towfiq chinoy and all other client plants)
const PLANTS = [
  { id: "1298491919451014032", name: "Towfiq chinoy", capacityKwp: 29.67, location: "Karachi, Pakistan" },
  { id: "1298491919450797504", name: "Menu Karachi Office", capacityKwp: 80.0, location: "Karachi, Pakistan" },
  { id: "1298491919450958553", name: "OPL Residence", capacityKwp: 55.5, location: "Gharo, Pakistan" },
  { id: "1298491919450873747", name: "36 Chenab", capacityKwp: 25.155, location: "Lahore, Pakistan" },
  { id: "1298491919450740581", name: "P2G 50KW", capacityKwp: 32.0, location: "Karachi, Pakistan" },
  { id: "1298491919450840394", name: "P2G 1ST 6kw", capacityKwp: 20.0, location: "Karachi, Pakistan" },
  { id: "1298491919450851319", name: "P2G 20kw", capacityKwp: 18.0, location: "Karachi, Pakistan" },
  { id: "1298491919450734544", name: "P2G 15KW", capacityKwp: 20.0, location: "Karachi, Pakistan" },
];

const requestedBackfillPlants = new Set([
  "1298491919451011621", // Najeeb omar
  "1298491919450021639", // Adnan home
  "1298491919450958553", // OPL Residence
  "1298491919450797504", // Menu Karachi Office
  "1298491919450873747", // 36 Chenab
]);
if (process.argv.some((arg) => arg.startsWith("--backfill-selected"))) {
  PLANTS.splice(0, PLANTS.length,
    ...PLANTS.filter((plant) => requestedBackfillPlants.has(plant.id)),
    { id: "1298491919451011621", name: "Najeeb omar", capacityKwp: 12, location: "Karachi, Pakistan" },
    { id: "1298491919450021639", name: "Adnan home", capacityKwp: 46.2, location: "Pakistan" }
  );
}

function numOrNull(val) {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

function getPktDateStr() {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().slice(0, 10);
}

function getPktMonthStr() {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().slice(0, 7);
}

async function uploadCurveBatch(rows) {
  if (!rows || rows.length === 0) return 0;
  const batchSize = 50;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const valueClauses = [];
    const params = [];
    let pIdx = 1;

    for (const r of chunk) {
      valueClauses.push(
        `($${pIdx}, $${pIdx + 1}, $${pIdx + 2}, $${pIdx + 3}, $${pIdx + 4}, $${pIdx + 5}, $${pIdx + 6}, $${pIdx + 7}, $${pIdx + 8}, $${pIdx + 9}, $${pIdx + 10}, $${pIdx + 11}, $${pIdx + 12}, $${pIdx + 13})`
      );
      params.push(
        r.stationId,
        r.dateStr,
        r.epoch,
        r.tStr,
        r.bW,
        r.bKw,
        r.bState,
        r.soc,
        r.sW,
        r.sKw,
        r.gW,
        r.gKw,
        r.lW,
        r.lKw
      );
      pIdx += 14;
    }

    const batchSql = `
      INSERT INTO solis_battery_power_curve (
        station_id, curve_date, timestamp_epoch, time_str,
        battery_power_w, battery_power_kw, battery_state,
        battery_soc, solar_power_w, solar_power_kw,
        grid_power_w, grid_power_kw, load_power_w, load_power_kw
      ) VALUES ${valueClauses.join(", ")}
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
        solis_battery_power_curve.timestamp_epoch,
        solis_battery_power_curve.battery_power_w,
        solis_battery_power_curve.battery_power_kw,
        solis_battery_power_curve.battery_state,
        solis_battery_power_curve.battery_soc,
        solis_battery_power_curve.solar_power_w,
        solis_battery_power_curve.solar_power_kw,
        solis_battery_power_curve.grid_power_w,
        solis_battery_power_curve.grid_power_kw,
        solis_battery_power_curve.load_power_w,
        solis_battery_power_curve.load_power_kw
      ) IS DISTINCT FROM (
        EXCLUDED.timestamp_epoch,
        EXCLUDED.battery_power_w,
        EXCLUDED.battery_power_kw,
        EXCLUDED.battery_state,
        EXCLUDED.battery_soc,
        EXCLUDED.solar_power_w,
        EXCLUDED.solar_power_kw,
        EXCLUDED.grid_power_w,
        EXCLUDED.grid_power_kw,
        EXCLUDED.load_power_w,
        EXCLUDED.load_power_kw
      )
    `;

    await pool.query(batchSql, params);
  }
  return rows.length;
}

async function run() {
  const cycleRecordedAt = new Date(Math.floor(Date.now() / 300000) * 300000);
  const todayDateStr = getPktDateStr();
  const todayMonthStr = getPktMonthStr();

  console.log("=================================================================");
  console.log("   SOLISCLOUD — HIGH SPEED LIVE SYNC (BATCH MODE)");
  console.log(`   PKT Timestamp: ${new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("Z", "+05:00")}`);
  console.log(`   Sync Date: ${todayDateStr} (Month: ${todayMonthStr})`);
  console.log("   Target Plants: 5 Active Client Plants");
  console.log("=================================================================\n");

  try {
    // Step 1: Login (with 24-hour local session cache to avoid SolisCloud HTTP 429 rate-limits)
    const sessionFile = path.join(__dirname, ".solis_session.json");
    let usedCachedSession = false;
    if (fs.existsSync(sessionFile)) {
      try {
        const cached = JSON.parse(fs.readFileSync(sessionFile, "utf8"));
        if (cached.cookie && cached.savedAt && Date.now() - cached.savedAt < 24 * 3600 * 1000) {
          sessionCookie = cached.cookie;
          usedCachedSession = true;
          console.log("[1/3] Reusing cached SolisCloud session (valid for 24h)...\n");
        }
      } catch {}
    }

    if (!usedCachedSession) {
      console.log("[1/3] Authenticating to SolisCloud...");
      const passMd5 = crypto.createHash("md5").update(solisPass, "utf8").digest("hex");
      const loginRes = await postRequest("/api/user/login2", {
        userInfo: solisUser,
        passWord: passMd5,
        yingZhenType: 1,
        localTime: Date.now(),
        localTimeZone: 5,
        language: "2",
      });

      if (!loginRes.json?.success || (loginRes.json?.code && loginRes.json.code !== "0")) {
        console.error("Login failed:", loginRes.json?.msg || `HTTP ${loginRes.status}`, loginRes.rawText || loginRes.json || "");
        if (process.argv.includes("--once")) process.exit(1);
        return;
      }
      if (!sessionCookie || !sessionCookie.includes("token=")) {
        const bodyToken = loginRes.json?.data?.token || loginRes.json?.csrfToken;
        if (bodyToken) {
          sessionCookie = sessionCookie ? `token=${bodyToken}; ${sessionCookie}` : `token=${bodyToken}`;
        }
      }
      if (sessionCookie && sessionCookie.includes("token=")) {
        try {
          fs.writeFileSync(sessionFile, JSON.stringify({ cookie: sessionCookie, savedAt: Date.now() }), "utf8");
        } catch {}
      }
      console.log("[OK] Authentication successful! Session established.\n");
    }

    for (let i = 0; i < PLANTS.length; i++) {
      const p = PLANTS[i];
      console.log(`>>> [${i + 1}/5] Updating Plant: ${p.name} (${p.id})...`);

      try {
        // 1. Fetch live snapshot from /api/station/detailMix
        const mixRes = await postRequest("/api/station/detailMix", {
          id: p.id,
          localTime: Date.now(),
          localTimeZone: 5,
          language: "2",
        });
        const mix = mixRes.json?.data || {};

        // 2. Fetch full day curve for today up to current minute
        const curveRes = await postRequest("/api/chart/station/day/v2", {
          id: p.id,
          time: todayDateStr,
          timeZone: 5,
        });
        const dayData = curveRes.json?.data || {};

        const timeArray = dayData.time || [];
        const timeStrArray = dayData.timeStr || [];
        const solarPowerArray = dayData.pvAndAcCoupledPowerList || dayData.powerList || [];
        const batteryPowerArray = dayData.batteryPower || [];
        const gridPowerArray = dayData.psum || dayData.gridPowerList || [];
        const loadPowerArray =
          (dayData.totalAndSmartLoadPowerList && dayData.totalAndSmartLoadPowerList.length > 0)
            ? dayData.totalAndSmartLoadPowerList
            : (dayData.familyLoadPowerList && dayData.familyLoadPowerList.length > 0)
            ? dayData.familyLoadPowerList
            : (dayData.homeLoadPowerList && dayData.homeLoadPowerList.length > 0)
            ? dayData.homeLoadPowerList
            : dayData.bypassLoadPowerList || [];
        const socArray = dayData.batteryCapacitySocList || [];

        const curveRows = [];
        let latestCurvePoint = null;

        for (let idx = 0; idx < timeArray.length; idx++) {
          let epoch = Number(timeArray[idx]);
          if (epoch > 1000000000000) epoch = Math.floor(epoch / 1000);
          let tStr = timeStrArray[idx];
          if (!tStr && epoch) {
            tStr = new Date((epoch + 5 * 3600) * 1000).toISOString().slice(11, 19);
          }
          if (!tStr) continue;
          if (tStr.length === 5) tStr += ":00";

          const curveValue = (value) => Number(value?.data ?? value ?? 0);
          const sW = curveValue(solarPowerArray[idx]);
          const bW = curveValue(batteryPowerArray[idx]);
          const gW = curveValue(gridPowerArray[idx]);
          let lW = curveValue(loadPowerArray[idx]);
          const sc = curveValue(socArray[idx]);

          const sKw = sW / 1000;
          const bKw = bW / 1000;
          const gKw = gW / 1000;
          let lKw = lW / 1000;

          let bState = "Idle";
          if (bKw > 0.05) bState = "Charging";
          else if (bKw < -0.05) bState = "Discharging";

          const mixLoadKw = Number(mix.totalLoadPower || mix.familyLoadPower || mix.totalAndSmartLoadPower || 0);

          // If load array is empty or 0, calculate from power balance or mix snapshot without truncation:
          // Power Balance: Load = Solar + Battery Discharging (or - Battery Charging) - Grid Export (or + Grid Import)
          if (lKw <= 0) {
            const calculatedLoadKw = sKw - bKw - gKw;
            if (calculatedLoadKw > 0) {
              lKw = calculatedLoadKw;
              lW = calculatedLoadKw * 1000;
            } else if (idx === timeArray.length - 1 && mixLoadKw > 0) {
              lKw = mixLoadKw;
              lW = mixLoadKw * 1000;
            }
          }

          curveRows.push({
            stationId: p.id,
            dateStr: todayDateStr,
            epoch,
            tStr,
            bW,
            bKw,
            bState,
            soc: sc,
            sW,
            sKw,
            gW,
            gKw,
            lW,
            lKw,
          });

          latestCurvePoint = {
            timeStr: tStr,
            solarKw: sKw,
            batKw: bKw,
            batState: bState,
            soc: sc,
            gridKw: gKw,
            loadKw: lKw,
          };
        }

        // Fast batch upload
        await uploadCurveBatch(curveRows);
        console.log(`    -> Curve: Batch saved ${curveRows.length} intervals (Latest: ${latestCurvePoint?.timeStr || 'N/A'}, PV: ${latestCurvePoint?.solarKw ?? 0} kW, Bat: ${latestCurvePoint?.batKw ?? 0} kW ${latestCurvePoint?.batState ?? 'Idle'}, SOC: ${latestCurvePoint?.soc ?? 0}%, Load: ${latestCurvePoint?.loadKw ?? 0} kW)`);

        // 3. Update solis_telemetry_latest with matching real-time numbers (skip if both curve & detailMix failed/empty)
        const isOnline = latestCurvePoint !== null;
        if (!isOnline && (!mixRes.json?.success || !mixRes.json?.data)) {
          console.log(`    -> Telemetry Latest: Skipped (SolisCloud returned empty/unauthorized, keeping last valid DB values).`);
          continue;
        }
        const liveSolarKw = isOnline ? latestCurvePoint.solarKw : Number(mix.power || 0);

        // Battery SOC fallback: curve SOC -> mix.batteryCapacitySoc -> mix.batteryPercent
        let liveSoc = isOnline && latestCurvePoint.soc > 0 ? latestCurvePoint.soc : Number(mix.batteryCapacitySoc || mix.batteryPercent || 0);
        if (liveSoc === 0 && Number(mix.batteryPercent || 0) > 0) {
          liveSoc = Number(mix.batteryPercent);
        }

        const liveBatKw = isOnline ? Math.abs(latestCurvePoint.batKw) : Number(mix.batteryPower || 0);
        // Solis API: mix.batteryDirection (1 = Charging, 2 = Discharging, 3 = Idle)
        const solisBatDir = mix.batteryDirection === 1 ? "Charging" : mix.batteryDirection === 2 ? "Discharging" : (mix.batteryDirection === 3 ? "Idle" : null);
        const liveBatState = solisBatDir || (isOnline ? latestCurvePoint.batState : (mix.batteryState || "Idle"));

        // Grid Power: check curve -> mix.gridPower -> mix.psum / mix.psumV2 (negative = import, positive = export)
        let liveGridKw = 0;
        if (isOnline && latestCurvePoint.gridKw !== 0) {
          liveGridKw = latestCurvePoint.gridKw;
        } else if (mix.gridPower !== undefined && Number(mix.gridPower) !== 0) {
          liveGridKw = Number(mix.gridPower);
        } else if (mix.psum !== undefined && Number(mix.psum) !== 0) {
          liveGridKw = Number(mix.psum);
        } else if (mix.psumV2 !== undefined && Number(mix.psumV2) !== 0) {
          liveGridKw = Number(mix.psumV2);
        }
        
        // Resolve true live load power from mix (totalLoadPower, familyLoadPower, or power balance)
        const mixLoadKw = Number(mix.totalLoadPower || mix.familyLoadPower || mix.totalAndSmartLoadPower || 0);
        const liveLoadKw = mixLoadKw > 0 
          ? mixLoadKw 
          : (latestCurvePoint && latestCurvePoint.loadKw > 0 ? latestCurvePoint.loadKw : Math.max(0, liveSolarKw + (liveBatState === "Discharging" ? liveBatKw : -liveBatKw) - liveGridKw));

        const telemetryLatestUpsertSql = `
          INSERT INTO solis_telemetry_latest (
            station_id, station_name, location, installed_capacity_kw,
            solar_power_kw, battery_soc, battery_power_kw, battery_direction,
            grid_power_kw, load_power_kw, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW()
          ) ON CONFLICT (station_id) DO UPDATE SET
            station_name = EXCLUDED.station_name,
            location = EXCLUDED.location,
            installed_capacity_kw = EXCLUDED.installed_capacity_kw,
            solar_power_kw = EXCLUDED.solar_power_kw,
            battery_soc = EXCLUDED.battery_soc,
            battery_power_kw = EXCLUDED.battery_power_kw,
            battery_direction = EXCLUDED.battery_direction,
            grid_power_kw = EXCLUDED.grid_power_kw,
            load_power_kw = EXCLUDED.load_power_kw,
            updated_at = NOW();
        `;


        await pool.query(telemetryLatestUpsertSql, [
          p.id,
          p.name,
          p.location,
          p.capacityKwp,
          liveSolarKw,
          liveSoc,
          liveBatKw,
          liveBatState,
          liveGridKw,
          liveLoadKw,
        ]);

        console.log(`    -> Telemetry Latest: Synced (PV: ${liveSolarKw} kW | SOC: ${liveSoc}% | Bat: ${liveBatState} ${liveBatKw} kW | Grid: ${liveGridKw} kW)`);

        // 4. Update today's energy in solis_daily_energy from /api/chart/station/month
        let monthlyDays = [];
        try {
          const monthRes = await postRequest("/api/chart/station/month", {
            id: p.id,
            time: todayMonthStr,
            month: todayMonthStr,
            timeZone: 5,
            money: "PKR",
          });
          monthlyDays = monthRes.json?.data || [];
        } catch (mErr) {
          console.warn(`    -> Warning fetching month data for ${p.name}:`, mErr.message);
        }

        const todayRecord = Array.isArray(monthlyDays) ? monthlyDays.find(d => (d.dateStr || d.date) === todayDateStr) : null;

        // Also fallback to detailMix energy values if month chart has not updated yet or returns 0
        const rawDayYield = numOrNull(todayRecord?.produceEnergy ?? todayRecord?.energy ?? todayRecord?.pvAndAcCoupledEnergy);
        const mixDayYield = numOrNull(mix.dayEnergy ?? mix.doubleAmmeterStorageDayEnergy ?? mix.dayEnergyStorage);
        const todayYieldKwh = (rawDayYield !== null && rawDayYield > 0) ? rawDayYield : (mixDayYield !== null ? mixDayYield : rawDayYield);

        const rawDayLoad = numOrNull(todayRecord?.consumeEnergy ?? todayRecord?.homeLoadEnergy);
        const mixDayLoad = numOrNull(mix.homeLoadTodayEnergy ?? mix.homeLoadEnergy);
        const todayLoadKwh = (rawDayLoad !== null && rawDayLoad > 0) ? rawDayLoad : (mixDayLoad !== null ? mixDayLoad : rawDayLoad);

        const rawDayCharge = numOrNull(todayRecord?.batteryChargeEnergy);
        const mixDayCharge = numOrNull(mix.batteryTodayChargeEnergy ?? mix.batteryChargeEnergy);
        const todayChargeKwh = (rawDayCharge !== null && rawDayCharge > 0) ? rawDayCharge : (mixDayCharge !== null ? mixDayCharge : rawDayCharge);

        const rawDayDischarge = numOrNull(todayRecord?.batteryDischargeEnergy);
        const mixDayDischarge = numOrNull(mix.batteryTodayDischargeEnergy ?? mix.batteryDischargeEnergy);
        const todayDischargeKwh = (rawDayDischarge !== null && rawDayDischarge > 0) ? rawDayDischarge : (mixDayDischarge !== null ? mixDayDischarge : rawDayDischarge);

        const rawGridBuy = numOrNull(todayRecord?.gridPurchasedEnergy);
        const mixGridBuy = numOrNull(mix.gridPurchasedDayEnergy);
        const todayGridBuyKwh = (rawGridBuy !== null && rawGridBuy > 0) ? rawGridBuy : (mixGridBuy !== null ? mixGridBuy : rawGridBuy);

        const rawGridSell = numOrNull(todayRecord?.gridSellEnergy);
        const mixGridSell = numOrNull(mix.gridSellDayEnergy ?? mix.gridSellEnergy);
        const todayGridSellKwh = (rawGridSell !== null && rawGridSell > 0) ? rawGridSell : (mixGridSell !== null ? mixGridSell : rawGridSell);

        const dailyUpsertSql = `
          INSERT INTO solis_daily_energy (
            station_id, energy_date, solar_pv_kwh, house_load_kwh,
            battery_charge_kwh, battery_discharge_kwh,
            grid_purchased_kwh, grid_sold_kwh, backup_load_kwh,
            self_consumption_kwh, peak_sun_hours, currency, raw, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW()
          ) ON CONFLICT (station_id, energy_date) DO UPDATE SET
            solar_pv_kwh = GREATEST(COALESCE(EXCLUDED.solar_pv_kwh, 0), COALESCE(solis_daily_energy.solar_pv_kwh, 0)),
            house_load_kwh = GREATEST(COALESCE(EXCLUDED.house_load_kwh, 0), COALESCE(solis_daily_energy.house_load_kwh, 0)),
            battery_charge_kwh = GREATEST(COALESCE(EXCLUDED.battery_charge_kwh, 0), COALESCE(solis_daily_energy.battery_charge_kwh, 0)),
            battery_discharge_kwh = GREATEST(COALESCE(EXCLUDED.battery_discharge_kwh, 0), COALESCE(solis_daily_energy.battery_discharge_kwh, 0)),
            grid_purchased_kwh = GREATEST(COALESCE(EXCLUDED.grid_purchased_kwh, 0), COALESCE(solis_daily_energy.grid_purchased_kwh, 0)),
            grid_sold_kwh = GREATEST(COALESCE(EXCLUDED.grid_sold_kwh, 0), COALESCE(solis_daily_energy.grid_sold_kwh, 0)),
            backup_load_kwh = GREATEST(COALESCE(EXCLUDED.backup_load_kwh, 0), COALESCE(solis_daily_energy.backup_load_kwh, 0)),
            self_consumption_kwh = GREATEST(COALESCE(EXCLUDED.self_consumption_kwh, 0), COALESCE(solis_daily_energy.self_consumption_kwh, 0)),
            peak_sun_hours = GREATEST(COALESCE(EXCLUDED.peak_sun_hours, 0), COALESCE(solis_daily_energy.peak_sun_hours, 0)),
            currency = EXCLUDED.currency,
            raw = EXCLUDED.raw,
            updated_at = NOW();
        `;
        await pool.query(dailyUpsertSql, [
          p.id,
          todayDateStr,
          todayYieldKwh,
          todayLoadKwh,
          todayChargeKwh,
          todayDischargeKwh,
          todayGridBuyKwh,
          todayGridSellKwh,
          numOrNull(todayRecord?.backUpEnergy),
          numOrNull(todayRecord?.oneSelf ?? mix.oneSelf),
          numOrNull(todayRecord?.fullHour ?? mix.fullHour),
          String(todayRecord?.moneyStr || mix.money || "PKR"),
          JSON.stringify(todayRecord || mix),
        ]);
        console.log(`    -> Daily Energy Today: Yield ${todayYieldKwh ?? 0} kWh, Load ${todayLoadKwh ?? 0} kWh, Charge ${todayChargeKwh ?? 0} kWh.`);

        // 5. Query and sync Alarms & Alerts (/api/alarm/list) directly into solis_alarm_logs
        try {
          const alarmRes = await postRequest("/api/alarm/list", {
            pageNo: 1,
            pageSize: 100,
            stationId: p.id,
          });
          const alarmRecords = alarmRes.json?.data?.page?.records || [];
          if (Array.isArray(alarmRecords) && alarmRecords.length > 0) {
            let savedAlarms = 0;
            for (const a of alarmRecords) {
              const alarmSql = `
                INSERT INTO solis_alarm_logs (
                  station_id, station_name, device_sn, alarm_code,
                  alarm_msg, alarm_level, alarm_begin_time, alarm_begin_time_str,
                  alarm_end_time, alarm_end_time_str, alarm_duration_str,
                  state, state_str, advice, protection_category, raw, updated_at
                ) VALUES (
                  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW()
                ) ON CONFLICT (station_id, device_sn, alarm_code, alarm_begin_time) DO UPDATE SET
                  state = EXCLUDED.state,
                  state_str = EXCLUDED.state_str,
                  alarm_end_time = EXCLUDED.alarm_end_time,
                  alarm_end_time_str = EXCLUDED.alarm_end_time_str,
                  alarm_duration_str = EXCLUDED.alarm_duration_str,
                  advice = EXCLUDED.advice,
                  updated_at = NOW();
              `;
              const beginDate = a.alarmBeginTime ? new Date(Number(a.alarmBeginTime)) : null;
              const endDate = a.alarmEndTime ? new Date(Number(a.alarmEndTime)) : null;

              await pool.query(alarmSql, [
                p.id,
                p.name,
                a.sn || a.deviceSn || p.id,
                String(a.alarmCode || a.code || "ALARM"),
                a.alarmMsg || a.msg || "System Notice",
                String(a.alarmLevel || a.level || "Warning"),
                beginDate,
                a.alarmBeginTimeStr || (beginDate ? beginDate.toISOString() : null),
                endDate,
                a.alarmEndTimeStr || (endDate ? endDate.toISOString() : null),
                a.alarmDurationStr || a.durationStr || "",
                String(a.state ?? "1"),
                a.stateStr || (a.state === "2" ? "Recovered" : "Active"),
                a.advice || a.handlingSuggestion || "",
                a.protectionCategory || a.category || "Alarm",
                JSON.stringify(a),
              ]).catch(() => null);
              savedAlarms++;
            }
            console.log(`    -> Alarms & Alerts: Synced ${savedAlarms} records.`);
          } else {
            console.log(`    -> Alarms & Alerts: 0 active alarms for ${p.name}.`);
          }
        } catch (alarmErr) {
          console.warn(`    -> Warning syncing alarms for ${p.name}:`, alarmErr.message);
        }

      } catch (err) {
        console.error(`Error on plant ${p.name}:`, err.message);
      }
    }

    // 5b. Sync Inverter Day Curves (/api/chart/inverter/day) for all 9 inverters into solis_inverter_day_curve
    console.log("[Inverter Curves] Syncing 5-min inverter day curves for all 9 inverters...");
    await pool.query(`
      ALTER TABLE solis_inverter_day_curve
        ADD COLUMN IF NOT EXISTS bypass_load_kw DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS u_ac1 DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS u_ac2 DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS u_ac3 DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS i_ac1 DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS i_ac2 DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS i_ac3 DOUBLE PRECISION
    `).catch(() => null);

    for (const [invSn, invId] of Object.entries(INVERTER_ID_MAP)) {
      try {
        const invRes = await postRequest("/api/chart/inverter/day", { id: invId, time: todayDateStr, timeZone: 5 });
        const rows = invRes.json?.data;
        if (Array.isArray(rows) && rows.length > 0) {
          const values = [];
          const params = [];
          const seenTimes = new Set();
          let pIdx = 1;
          for (const item of rows) {
            let timeStr = "00:00:00";
            if (item.time) {
              const parts = item.time.split(":");
              if (parts.length >= 2) {
                const h = parseInt(parts[0], 10) - 3;
                if (h < 0) continue;
                timeStr = `${String(h).padStart(2, "0")}:${parts[1]}:${parts[2] || "00"}`;
              }
            } else if (item.dataTimestamp) {
              const ts = Number(item.dataTimestamp);
              if (!isNaN(ts) && ts > 0) {
                timeStr = new Date(ts).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour12: false });
              }
            }
            if (seenTimes.has(timeStr)) continue;
            seenTimes.add(timeStr);
            values.push(`($${pIdx}, $${pIdx + 1}, $${pIdx + 2}, $${pIdx + 3}, $${pIdx + 4}, $${pIdx + 5}, $${pIdx + 6}, $${pIdx + 7}, $${pIdx + 8}, $${pIdx + 9}, $${pIdx + 10}, $${pIdx + 11}, $${pIdx + 12}, $${pIdx + 13}, $${pIdx + 14}, $${pIdx + 15})`);
            params.push(
              invSn,
              todayDateStr,
              timeStr,
              Number((Number(item.pac || 0) / 1000).toFixed(2)),
              Number((Number(item.batteryPower || 0) / 1000).toFixed(2)),
              Math.round(Number(item.batteryCapacitySoc || 0)),
              Number(item.batteryVoltage || item.storageBatteryVoltage || 0),
              Number(item.inverterTemperature || 0),
              Number(item.eToday || 0),
              item.bypassLoadPower != null && item.bypassLoadPower !== "" ? Number((Number(item.bypassLoadPower) / 1000).toFixed(3)) : null,
              numOrNull(item.uAc1),
              numOrNull(item.uAc2),
              numOrNull(item.uAc3),
              numOrNull(item.iAc1),
              numOrNull(item.iAc2),
              numOrNull(item.iAc3)
            );
            pIdx += 16;
          }
          if (values.length > 0) {
            await pool.query(
              `INSERT INTO solis_inverter_day_curve (
                inverter_sn, curve_date, time_str, pac_kw,
                battery_power_kw, battery_soc, battery_voltage,
                inverter_temp_c, e_today,
                bypass_load_kw, u_ac1, u_ac2, u_ac3, i_ac1, i_ac2, i_ac3
              ) VALUES ${values.join(", ")}
              ON CONFLICT (inverter_sn, curve_date, time_str) DO UPDATE SET
                pac_kw = EXCLUDED.pac_kw,
                battery_power_kw = EXCLUDED.battery_power_kw,
                battery_soc = EXCLUDED.battery_soc,
                battery_voltage = EXCLUDED.battery_voltage,
                inverter_temp_c = EXCLUDED.inverter_temp_c,
                e_today = EXCLUDED.e_today,
                bypass_load_kw = COALESCE(EXCLUDED.bypass_load_kw, solis_inverter_day_curve.bypass_load_kw),
                u_ac1 = COALESCE(EXCLUDED.u_ac1, solis_inverter_day_curve.u_ac1),
                u_ac2 = COALESCE(EXCLUDED.u_ac2, solis_inverter_day_curve.u_ac2),
                u_ac3 = COALESCE(EXCLUDED.u_ac3, solis_inverter_day_curve.u_ac3),
                i_ac1 = COALESCE(EXCLUDED.i_ac1, solis_inverter_day_curve.i_ac1),
                i_ac2 = COALESCE(EXCLUDED.i_ac2, solis_inverter_day_curve.i_ac2),
                i_ac3 = COALESCE(EXCLUDED.i_ac3, solis_inverter_day_curve.i_ac3)`,
              params
            );
          }
        }
      } catch (invErr) {
        console.warn(`    -> [Inverter Curve] Warning for ${invSn}:`, invErr.message);
      }
    }
    console.log("    -> Inverter Day Curves synced.\n");

    // 5c. Sync BMS Cell & Rack Telemetry (/api/inverter/detail) into solis_bms_telemetry
    const INVERTER_TO_STATION = {
      "1053050258180057": "1298491919450797504",
      "1053050258140015": "1298491919450797504",
      "1053050258110159": "1298491919450958553",
      "1053010259280019": "1298491919450873747",
      "1053050258180112": "1298491919451014032",
      "1053050255210107": "1298491919450740581",
      "1031731257050184": "1298491919450840394",
      "1033161256090193": "1298491919450851319",
      "1033320253150969": "1298491919450734544",
    };
    console.log("[BMS Telemetry] Syncing battery cell & rack telemetry for all 9 inverters...");
    let bmsRacksSynced = 0;
    for (const [sn, stationId] of Object.entries(INVERTER_TO_STATION)) {
      try {
        const invRes = await postRequest("/api/inverter/detail", { sn });
        const bList = invRes.json?.data?.batteryList || [];
        for (const b of bList) {
          const minV = b.bmsMinU !== undefined ? Number(b.bmsMinU) : null;
          const maxV = b.bmsMaxU !== undefined ? Number(b.bmsMaxU) : null;
          const deltaMv = (minV !== null && maxV !== null) ? Math.round((maxV - minV) * 1000) : null;
          await pool.query(
            `INSERT INTO solis_bms_telemetry (
              station_id, inverter_sn, battery_sn,
              soc_percent, soh_percent, bms_state, bms_alarm,
              failure_info_01, failure_info_02, loop_cycles,
              battery_voltage, battery_current, bms_power_kw,
              charging_voltage_target, charge_current_limit,
              discharge_current_limit, discharge_cutoff_voltage,
              min_cell_voltage, max_cell_voltage, cell_voltage_delta_mv,
              min_cell_location, max_cell_location,
              avg_temp_c, min_temp_c, max_temp_c,
              min_temp_location, max_temp_location,
              module_count, string_count, capacity_ah, rated_kwh,
              battery_type, discharge_cutoff_soc, charge_reserve_soc,
              uvp_protection_v, ovp_protection_v, fcv_float_v, acv_absorption_v,
              raw, recorded_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
              $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
              $31, $32, $33, $34, $35, $36, $37, $38, $39, $40
            ) ON CONFLICT (station_id, inverter_sn, battery_sn, recorded_at) DO NOTHING`,
            [
              stationId,
              sn,
              b.batterySn || `${sn}BAT01`,
              b.batteryCapacitySoc ?? 0,
              b.batteryHealthSoh ?? 100,
              b.bmsBmsState ?? b.bmsState ?? 0,
              Number(b.batteryAlarm ?? 0),
              String(b.batteryFailureInformation01 ?? "0"),
              String(b.batteryFailureInformation02 ?? "0"),
              b.bmsLoopNum ?? 0,
              b.storageBatteryVoltage || b.batteryVoltage || 0,
              b.bstteryCurrent || b.storageBatteryCurrent || 0,
              b.batteryPowerBms !== undefined ? (Number(b.batteryPowerBms) / 1000) : 0,
              b.batteryChargingVoltage ?? 0,
              b.batteryChargingCurrent ?? 0,
              b.batteryDischargeLimiting ?? 0,
              b.bmsDischargeU ?? 0,
              minV,
              maxV,
              deltaMv,
              b.bmsMinuLocStr || "0-0-0",
              b.bmsMaxuLocStr || "0-0-0",
              b.bmsTemp ?? null,
              b.bmsMinTemp ?? null,
              b.bmsMaxTemp ?? null,
              b.bmsMintempLocStr || "0-0-0",
              b.bmsMaxtempLocStr || "0-0-0",
              b.bmsModuleNum ?? 0,
              b.bmsStringNum ?? 0,
              b.bmsCapacity ?? 100,
              b.bmsRatedEnergy ?? 0,
              b.batteryType || "PYLON_HV",
              b.bmsDischargeSoc ?? 10,
              b.bmsChargeSoc ?? 20,
              b.bmsUvp ?? 0,
              b.bmsOvp ?? 0,
              b.bmsFcv ?? 0,
              b.bmsAcv ?? 0,
              null,
              cycleRecordedAt,
            ]
          ).catch(() => null);
          bmsRacksSynced++;
        }
      } catch (bmsErr) {
        console.warn(`    -> [BMS Telemetry] Warning for ${sn}:`, bmsErr.message);
      }
    }
    console.log(`    -> BMS Cell Telemetry synced (${bmsRacksSynced} battery racks).\n`);

    // 6. Auto-detect and backfill missing historical data (yesterday & past N days)
    const backfillArg = process.argv.find((a) => a.startsWith("--backfill"));
    const backfillDays = backfillArg ? (Number(backfillArg.split("=")[1]) || 7) : 2;
    console.log(`[Backfill Audit] Checking past ${backfillDays} day(s) for missing 5-min intervals...`);
    for (let d = 1; d <= backfillDays; d++) {
      const targetDate = new Date(Date.now() + 5 * 3600 * 1000 - d * 86400 * 1000).toISOString().slice(0, 10);
      for (const p of PLANTS) {
        try {
          const countRes = await pool.query(
            `SELECT COUNT(*)::int AS cnt,
                    COUNT(*) FILTER (WHERE battery_power_kw <> 0)::int AS battery_points,
                    COUNT(*) FILTER (WHERE load_power_kw <> 0)::int AS load_points
             FROM solis_battery_power_curve WHERE station_id = $1 AND curve_date = $2`,
            [p.id, targetDate]
          );
          const cnt = countRes.rows[0]?.cnt || 0;
          const batteryPoints = countRes.rows[0]?.battery_points || 0;
          const loadPoints = countRes.rows[0]?.load_points || 0;
          // A day can have 280+ rows but still be unusable when an earlier
          // collector wrote zero-filled battery/load columns. Re-fetch those
          // days from SolisCloud instead of treating row count as completeness.
          const emptyFlow = cnt >= 280 && (batteryPoints === 0 || loadPoints === 0);
          if (cnt < 280 || emptyFlow) {
            console.log(`    -> [Backfill] ${p.name} on ${targetDate} has ${cnt}/288 intervals. Fetching missing data...`);
            const histCurveRes = await postRequest("/api/chart/station/day/v2", { id: p.id, time: targetDate, timeZone: 5 });
            const hc = histCurveRes.json?.data;
            if (hc && Array.isArray(hc.timeStr)) {
              const histRows = [];
              const historicalValue = (value) => {
                const n = Number(value?.data ?? value);
                return Number.isFinite(n) ? n : 0;
              };
              for (let idx = 0; idx < hc.timeStr.length; idx++) {
                const tStr = hc.timeStr[idx];
                const epoch = hc.time ? historicalValue(hc.time[idx]) : 0;
                if (!tStr || !epoch) continue;
                const bW = historicalValue(hc.batteryPower?.[idx] ?? hc.batteryPowerList?.[idx]);
                const soc = historicalValue(hc.batteryCapacitySocList?.[idx]);
                const sW = historicalValue(hc.pvAndAcCoupledPowerList?.[idx] ?? hc.powerList?.[idx]);
                const gW = historicalValue(hc.psum?.[idx] ?? hc.gridPowerList?.[idx] ?? hc.gridPurchasedPowerList?.[idx]);
                const explicitLoad = hc.totalAndSmartLoadPowerList?.[idx] ?? hc.familyLoadPowerList?.[idx] ?? hc.homeLoadPowerList?.[idx] ?? hc.bypassLoadPowerList?.[idx] ?? hc.loadPowerList?.[idx];
                const lW = explicitLoad === undefined
                  ? Math.max(0, sW - bW - gW)
                  : historicalValue(explicitLoad);
                histRows.push({
                  stationId: p.id,
                  dateStr: targetDate,
                  epoch,
                  tStr,
                  bW,
                  bKw: bW / 1000,
                  bState: bW > 10 ? "Charging" : bW < -10 ? "Discharging" : "Idle",
                  soc,
                  sW,
                  sKw: sW / 1000,
                  gW,
                  gKw: gW / 1000,
                  lW,
                  lKw: lW / 1000,
                });
              }
              if (histRows.length > 0) {
                await uploadCurveBatch(histRows);
                console.log(`       Saved ${histRows.length} intervals for ${p.name} (${targetDate}).`);
              }
            }
          }
        } catch (bfErr) {
          console.warn(`    -> [Backfill] Warning for ${p.name} (${targetDate}):`, bfErr.message);
        }
      }
    }

    console.log("=================================================================");
    console.log("   SYNC COMPLETE! Current Live Telemetry & Curve Points Updated.");
    console.log("=================================================================\n");

  } catch (err) {
    console.error("Sync cycle error:", err.message);
  }
}

const runOnce = process.argv.includes("--once");
let isCycleRunning = false;

process.on("unhandledRejection", (err) => {
  console.error("⚠️ Unhandled rejection (daemon kept alive):", err?.message || err);
});
process.on("uncaughtException", (err) => {
  console.error("⚠️ Uncaught exception (daemon kept alive):", err?.message || err);
});

async function safeRun() {
  if (isCycleRunning) {
    console.log("⏳ Previous cycle still running, skipping this tick...");
    return;
  }
  isCycleRunning = true;
  try {
    await run();
  } finally {
    isCycleRunning = false;
  }
}

async function main() {
  await safeRun();
  if (runOnce) {
    await pool.end();
    process.exit(0);
  }
  console.log("⏳ Auto-sync active: Next collection in 5 minutes... (Press Ctrl+C to stop)\n");
  setInterval(async () => {
    await safeRun();
    console.log("⏳ Auto-sync active: Next collection in 5 minutes...\n");
  }, 5 * 60 * 1000);
}

main().catch((err) => {
  console.error("Fatal error during sync:", err);
  process.exit(1);
});
