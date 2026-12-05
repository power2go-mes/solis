"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ACCOUNTS, createSession, pool, getTodayPkt } = require("./collect_all_plants");

const dayMs = 86_400_000;
const intervalMs = 300_000;
const karachiOffsetMs = 5 * 3_600_000;
const stateDir = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, "Power2Go", "BatteryHistory")
  : path.join(__dirname, ".battery-history");
const stateFile = path.join(stateDir, "cursor.json");
const fields = [
  "batteryCapacitySoc", "batteryHealthSoh", "batteryPowerBms", "storageBatteryVoltage",
  "bstteryCurrent", "bmsTemp", "bmsMinTemp", "bmsMaxTemp", "bmsMinU", "bmsMaxU",
];
const isoDay = epoch => new Date(epoch).toISOString().slice(0, 10);
const numberOrNull = value => value != null && value !== "" && Number.isFinite(Number(value))
  ? Number(value) : null;

async function solisData(session, endpoint, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await session.post(endpoint, body);
      if (response.status !== 200 || String(response.json?.code) !== "0") {
        throw new Error(endpoint + " returned " + (response.json?.code ?? response.status));
      }
      return response.json.data;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
}

async function fillDate(session, stationId, battery, inverterSn, date) {
  const history = await solisData(session, "/api/battery/pile/history/list", {
    batteryId: battery.batteryIndex, inverterSn, timeZone: 5,
    time: date, period: date, searchInfo: fields.join(","),
  });
  const points = new Map();
  const now = Date.now();
  for (const [i, value] of (history?.data_timestamp ?? []).entries()) {
    const epoch = numberOrNull(value);
    if (!epoch || epoch > now || isoDay(epoch + karachiOffsetMs) !== date) continue;
    const [soc, soh, watts, volts, amps, avgTemp, minTemp, maxTemp, minV, maxV] =
      fields.map(field => numberOrNull(history[field]?.[i]));
    if (soc === null && watts === null && volts === null) continue;
    const slot = Math.floor(epoch / intervalMs);
    if (points.has(slot) && (soc === null || epoch < points.get(slot).epoch)) continue;
    points.set(slot, {
      epoch, at: new Date(epoch), soc, soh, power_kw: watts === null ? null : watts / 1000,
      volts, amps, avg_temp: avgTemp, min_temp: minTemp, max_temp: maxTemp, min_v: minV, max_v: maxV,
      delta_mv: minV === null || maxV === null ? null : Math.round(Math.abs(maxV - minV) * 1000),
    });
  }
  if (!points.size) return { available: 0, filled: 0 };

  const result = await pool.query(`
    INSERT INTO solis_bms_telemetry (
      station_id, inverter_sn, battery_sn, recorded_at, soc_percent, soh_percent,
      bms_power_kw, battery_voltage, battery_current, avg_temp_c, min_temp_c, max_temp_c,
      min_cell_voltage, max_cell_voltage, cell_voltage_delta_mv, raw
    )
    SELECT $1,$2,$3,q.at,q.soc,q.soh,q.power_kw,q.volts,q.amps,q.avg_temp,q.min_temp,q.max_temp,
      q.min_v,q.max_v,q.delta_mv,'{"source":"soliscloud_battery_history"}'::jsonb
    FROM jsonb_to_recordset($4::jsonb) AS q(
      at timestamptz,soc numeric,soh numeric,power_kw numeric,volts numeric,amps numeric,
      avg_temp numeric,min_temp numeric,max_temp numeric,min_v numeric,max_v numeric,delta_mv numeric
    )
    WHERE NOT EXISTS (
      SELECT 1 FROM solis_bms_telemetry b
      WHERE b.station_id=$1 AND b.inverter_sn=$2 AND b.battery_sn=$3
        AND b.recorded_at >= date_bin(interval '5 minutes',q.at,timestamptz '2000-01-01')
        AND b.recorded_at < date_bin(interval '5 minutes',q.at,timestamptz '2000-01-01') + interval '5 minutes'
        AND (b.recorded_at=q.at OR b.soc_percent IS NOT NULL)
    )
  `, [stationId, inverterSn, battery.sn, JSON.stringify([...points.values()])]);
  return { available: points.size, filled: result.rowCount };
}

async function repairBattery(session, plant, battery, today, installedDay, cursors) {
  const inverterSn = battery.inverter?.sn;
  if (!battery.sn || !inverterSn || Number(battery.batteryIndex) < 1 || !battery.batteryIndex) {
    throw new Error("Battery identity is incomplete");
  }
  const { rows } = await pool.query(`
    SELECT (recorded_at AT TIME ZONE 'Asia/Karachi')::date::text AS day,
      COUNT(DISTINCT date_bin(interval '5 minutes', recorded_at, timestamptz '2000-01-01'))
        FILTER (WHERE soc_percent IS NOT NULL)::int AS slots
    FROM solis_bms_telemetry WHERE station_id=$1 AND inverter_sn=$2 AND battery_sn=$3
    GROUP BY 1
  `, [plant.id, inverterSn, battery.sn]);
  const counts = new Map(rows.map(row => [row.day, row.slots]));
  const todayMs = Date.parse(today);
  const yesterday = isoDay(todayMs - dayMs);
  const todaySlots = Math.floor((Date.now() + karachiOffsetMs - todayMs) / intervalMs);
  const dates = [];
  if ((counts.get(today) ?? 0) < todaySlots) dates.push(today);
  if ((counts.get(yesterday) ?? 0) < 288) dates.push(yesterday);

  const latestPast = todayMs - 2 * dayMs;
  const candidates = [installedDay, ...counts.keys()].map(Date.parse).filter(Number.isFinite);
  const first = candidates.length ? Math.min(...candidates) : latestPast;
  const key = JSON.stringify([plant.id, battery.sn]);
  let cursor = Date.parse(cursors[key]);
  if (!Number.isFinite(cursor) || cursor < first || cursor > latestPast) cursor = latestPast;
  let olderDate;
  if (first <= latestPast) {
    const days = Math.floor((latestPast - first) / dayMs) + 1;
    for (let i = 0; i < days; i++) {
      const day = isoDay(cursor);
      cursor = cursor <= first ? latestPast : cursor - dayMs;
      if ((counts.get(day) ?? 0) < 288) {
        olderDate = day;
        dates.push(day);
        break;
      }
    }
  }

  const result = { filled: 0, unavailableDates: 0, failed: 0 };
  for (const date of dates) {
    try {
      const { filled, available } = await fillDate(session, plant.id, battery, inverterSn, date);
      result.filled += filled;
      result.unavailableDates += Number(available === 0);
      if (date === olderDate) cursors[key] = isoDay(cursor);
    } catch (error) {
      result.failed++;
      console.error(plant.name, battery.sn, date, error.message);
      if (date === olderDate) cursors[key] = isoDay(cursor);
    }
  }
  return result;
}

async function main() {
  const database = new URL(pool.options.connectionString);
  if (!decodeURIComponent(database.username).endsWith(".cmtlpvtbqsdgtjwjqbhm") &&
      database.hostname !== "db.cmtlpvtbqsdgtjwjqbhm.supabase.co") {
    throw new Error("Battery history repair requires the p2g-noc database.");
  }
  fs.mkdirSync(stateDir, { recursive: true });
  const cursors = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
  const today = getTodayPkt();
  let failures = 0;
  console.log(new Date().toISOString(), "Starting battery history check");
  for (const account of ACCOUNTS) {
    const session = createSession(account);
    try {
      await session.login();
      for (const plant of account.plants) {
        try {
          const list = await solisData(session, "/api/battery/list", { stationId: plant.id, pageNo: 1, pageSize: 100 });
          const packs = list?.page?.records ?? list?.records ?? [];
          let installedDay;
          if (packs.length) {
            const station = await solisData(session, "/api/station/detailMix", { id: plant.id, localTime: Date.now(), localTimeZone: 5, language: "2" });
            const installed = numberOrNull(station?.createDate);
            if (installed) installedDay = isoDay(installed + karachiOffsetMs);
          }
          for (const pack of packs) {
            try {
              const result = await repairBattery(session, plant, pack, today, installedDay, cursors);
              failures += result.failed;
              console.log(plant.name, pack.sn, result);
            } catch (error) {
              failures++;
              console.error(plant.name, pack.sn, error.message);
            }
          }
        } catch (error) {
          failures++;
          console.error(plant.name, error.message);
        }
      }
    } catch (error) {
      failures++;
      console.error(account.label, error.message);
    }
  }
  fs.writeFileSync(stateFile + ".tmp", JSON.stringify(cursors, null, 2));
  fs.renameSync(stateFile + ".tmp", stateFile);
  console.log(new Date().toISOString(), "Battery history check finished", { failures });
  if (failures) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
