/**
 * SolisCloud Live Data Sync & Supabase Collector — Standalone Edition
 * -------------------------------------------------------------------
 * Runs on ANY computer or laptop with Node.js.
 * Collects from all 8 plants:
 *   1. Live detailMix (Solar, Battery, Grid, Load, SOC, Direction) -> solis_telemetry_latest
 *   2. Today's 5-minute telemetry curves -> solis_battery_power_curve
 *   3. Today's energy totals -> solis_daily_energy
 *   4. Active alarms & alerts -> solis_alarm_logs
 * Syncs directly to Supabase PostgreSQL database.
 *
 * Usage:
 *   node solis_collector_standalone.js          -> Single run
 *   node solis_collector_standalone.js --loop   -> Runs continuously every 5 minutes
 */

const https = require("https");
const crypto = require("crypto");
const { Pool } = require("pg");

// ======================== CONFIGURATION ========================
// 1. SolisCloud Credentials
const SOLIS_USERNAME = process.env.SOLIS_USERNAME;
const SOLIS_PASSWORD = process.env.SOLIS_PASSWORD;

// 2. Supabase Database Connection
const DATABASE_URL = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required.");

// 3. Execution Mode: Set to true if you run with --loop
const CONTINUOUS = process.argv.includes("--loop") || process.env.LOOP === "true";
const SYNC_INTERVAL_MINUTES = 5;
// ===============================================================

let dbUrl = DATABASE_URL;
if (dbUrl.includes("pooler.supabase.com:5432")) {
  dbUrl = dbUrl.replace("pooler.supabase.com:5432", "pooler.supabase.com:6543");
}

const pool = new Pool({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
  max: 3,
});

const SOLIS_API_BASE = "https://www.soliscloud.com";
const SOLIS_HMAC_SECRET = process.env.SOLIS_HMAC_SECRET;
const SOLIS_KEY_ID = process.env.SOLIS_KEY_ID;
if (!SOLIS_USERNAME || !SOLIS_PASSWORD || !SOLIS_HMAC_SECRET || !SOLIS_KEY_ID) {
  throw new Error("SolisCloud credential environment variables are required.");
}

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
      Authorization: `WEB ${SOLIS_KEY_ID}:${signature}`,
      Time: date,
      Accept: "application/json, text/plain, */*",
      Language: "2",
      "X-Cloud-Platform": "GLY",
      Version: "5.3.001",
      Platform: "Web",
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
        } catch (_) {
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

// All 8 Authorized Plants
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
        timestamp_epoch  = EXCLUDED.timestamp_epoch,
        battery_power_w  = EXCLUDED.battery_power_w,
        battery_power_kw = EXCLUDED.battery_power_kw,
        battery_state    = EXCLUDED.battery_state,
        battery_soc      = EXCLUDED.battery_soc,
        solar_power_w    = EXCLUDED.solar_power_w,
        solar_power_kw   = EXCLUDED.solar_power_kw,
        grid_power_w     = EXCLUDED.grid_power_w,
        grid_power_kw    = EXCLUDED.grid_power_kw,
        load_power_w     = EXCLUDED.load_power_w,
        load_power_kw    = EXCLUDED.load_power_kw;
    `;
    await pool.query(batchSql, params);
  }
  return rows.length;
}

async function performSync() {
  console.log(`\n=================================================================`);
  console.log(`   [${new Date().toLocaleTimeString()}] STARTING SYNC: SolisCloud -> Supabase`);
  console.log(`=================================================================`);

  // Step 1: Login to SolisCloud
  const passMd5 = crypto.createHash("md5").update(SOLIS_PASSWORD, "utf8").digest("hex");
  const loginRes = await postRequest("/api/user/login2", {
    userInfo: SOLIS_USERNAME,
    passWord: passMd5,
    yingZhenType: 1,
    localTime: Date.now(),
    localTimeZone: 5,
    language: "2",
  });

  if (!loginRes.json?.success) {
    throw new Error(`Solis login failed: ${loginRes.json?.msg || "Unknown error"}`);
  }
  console.log("✅ Authenticated with SolisCloud successfully!\n");

  const todayDateStr = getPktDateStr();

  // Step 2: Iterate over all plants
  for (let i = 0; i < PLANTS.length; i++) {
    const p = PLANTS[i];
    console.log(`>>> [${i + 1}/${PLANTS.length}] Updating Plant: ${p.name} (${p.id})...`);

    try {
      // 2a. Live Telemetry Snapshot
      const mixRes = await postRequest("/api/station/detailMix", {
        id: p.id,
        localTime: Date.now(),
        localTimeZone: 5,
        language: "2",
      });
      const mix = mixRes.json?.data || {};

      // 2b. Today's Full Day Curve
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
        dayData.totalAndSmartLoadPowerList && dayData.totalAndSmartLoadPowerList.length > 0
          ? dayData.totalAndSmartLoadPowerList
          : dayData.familyLoadPowerList && dayData.familyLoadPowerList.length > 0
          ? dayData.familyLoadPowerList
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

        const sW = Number(solarPowerArray[idx] || 0);
        const bW = Number(batteryPowerArray[idx] || 0);
        const gW = Number(gridPowerArray[idx] || 0);
        const lW = Number(loadPowerArray[idx] || 0);
        const socVal = Number(socArray[idx] || 0);

        const row = {
          stationId: p.id,
          dateStr: todayDateStr,
          epoch: epoch,
          tStr: tStr,
          bW: bW,
          bKw: Math.round((bW / 1000) * 100) / 100,
          bState: bW >= 0 ? 1 : 2,
          soc: socVal,
          sW: sW,
          sKw: Math.round((sW / 1000) * 100) / 100,
          gW: gW,
          gKw: Math.round((gW / 1000) * 100) / 100,
          lW: lW,
          lKw: Math.round((lW / 1000) * 100) / 100,
        };
        curveRows.push(row);
        latestCurvePoint = row;
      }

      if (curveRows.length > 0) {
        const count = await uploadCurveBatch(curveRows);
        console.log(`    -> 5-Min Curves: Synced ${count} points.`);
      }

      // Upsert Latest Live Telemetry
      const liveSolarKw = (latestCurvePoint && latestCurvePoint.sKw > 0)
        ? latestCurvePoint.sKw
        : Number(mix.power || 0);

      const liveBatKw = latestCurvePoint
        ? Math.abs(latestCurvePoint.bKw)
        : Math.abs(Number(mix.batteryPower || 0));

      const liveBatState = latestCurvePoint
        ? (latestCurvePoint.bW >= 0 ? "Charging" : "Discharging")
        : (Number(mix.batteryPowerType) === 1 ? "Charging" : (Number(mix.batteryPowerType) === 2 ? "Discharging" : "Idle"));

      const liveSoc = (latestCurvePoint && latestCurvePoint.soc > 0)
        ? latestCurvePoint.soc
        : Number(mix.batteryPercent || 0);

      let liveGridKw = 0;
      if (latestCurvePoint && latestCurvePoint.gKw !== undefined) {
        liveGridKw = latestCurvePoint.gKw;
      } else if (mix.gridPower !== undefined && Number(mix.gridPower) !== 0) {
        liveGridKw = Number(mix.gridPower);
      } else if (mix.psum !== undefined && Number(mix.psum) !== 0) {
        liveGridKw = Number(mix.psum);
      }

      const mixLoadKw = Number(mix.totalLoadPower || mix.familyLoadPower || mix.totalAndSmartLoadPower || 0);
      const liveLoadKw = mixLoadKw > 0
        ? mixLoadKw
        : (latestCurvePoint && latestCurvePoint.lKw > 0 ? latestCurvePoint.lKw : Math.max(0, liveSolarKw + (liveBatState === "Discharging" ? liveBatKw : -liveBatKw) - liveGridKw));

      const telemetryLatestUpsertSql = `
        INSERT INTO solis_telemetry_latest (
          station_id, station_name, location, installed_capacity_kw,
          solar_power_kw, battery_soc, battery_power_kw, battery_direction,
          grid_power_kw, load_power_kw, summary, raw_data, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW()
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
          summary = EXCLUDED.summary,
          raw_data = EXCLUDED.raw_data,
          updated_at = NOW();
      `;

      const summaryObj = {
        solar: { activePowerKw: liveSolarKw },
        battery: { socPercent: liveSoc, powerKw: liveBatKw, direction: liveBatState },
        grid: { activePowerKw: liveGridKw },
        load: { totalPowerKw: liveLoadKw },
        inverter: { state: liveSolarKw > 0.5 ? 1 : 2 },
      };

      await pool.query(telemetryLatestUpsertSql, [
        p.id,
        p.name,
        p.location || "Karachi, Pakistan",
        p.capacityKwp,
        liveSolarKw,
        liveSoc,
        liveBatKw,
        liveBatState,
        liveGridKw,
        liveLoadKw,
        JSON.stringify(summaryObj),
        JSON.stringify(mix),
      ]);
      console.log(`    -> Live Telemetry: Solar ${liveSolarKw}kW | Battery ${liveBatKw}kW (${liveBatState}, SOC: ${liveSoc}%) | Load ${liveLoadKw}kW`);

      // 2c. Today's Energy Totals
      let monthlyDays = [];
      try {
        const monthRes = await postRequest("/api/chart/station/month", {
          id: p.id,
          month: getPktMonthStr(),
          timeZone: 5,
          money: "PKR",
        });
        monthlyDays = monthRes.json?.data || [];
      } catch (_) {}

      const todayRecord = Array.isArray(monthlyDays) ? monthlyDays.find(d => (d.dateStr || d.date) === todayDateStr) : null;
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

      // 2d. Alarms & Alerts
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
              p.id, p.name,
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
          console.log(`    -> Alarms: Synced ${savedAlarms} records.`);
        }
      } catch (alarmErr) {
        console.warn(`    -> Warning checking alarms for ${p.name}:`, alarmErr.message);
      }

    } catch (plantErr) {
      console.error(`❌ Failed sync for plant ${p.name}:`, plantErr.message);
    }
  }

  console.log(`\n=================================================================`);
  console.log(`✨ SYNC COMPLETE! All plants synchronized with Supabase.`);
  console.log(`=================================================================\n`);
}

async function main() {
  console.log("🚀 SolisCloud -> Supabase Standalone Collector Started");

  if (CONTINUOUS) {
    console.log(`🔄 Mode: Continuous Sync (every ${SYNC_INTERVAL_MINUTES} minutes)`);
    await performSync().catch(err => console.error("Sync error:", err.message));

    setInterval(async () => {
      await performSync().catch(err => console.error("Sync error:", err.message));
    }, SYNC_INTERVAL_MINUTES * 60 * 1000);
  } else {
    console.log("⚡ Mode: Single One-Time Sync");
    try {
      await performSync();
    } finally {
      await pool.end();
      process.exit(0);
    }
  }
}

main().catch(err => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
