import { Pool } from "pg";
import {
  PlantInfo,
  TelemetryLatest,
  PowerCurvePoint,
  DailyEnergyRecord,
  AlarmRecord,
  BmsTelemetry,
  InverterTelemetry,
  EnergyBreakdownSummary,
  EnergyBreakdownResult,
  SolisPlantOverviewItem,
  SolisOverviewSummary,
  SolisOverviewResponse,
} from "../contracts/types";

// Supabase Transaction Pooler (Port 6543) allows thousands of concurrent serverless requests without exhausting max connections
let connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

// Ensure serverless uses port 6543 for transaction pooling
if (connectionString?.includes("pooler.supabase.com:5432")) {
  connectionString = connectionString.replace("pooler.supabase.com:5432", "pooler.supabase.com:6543");
}

// Global database pool for Next.js server runtime
declare global {
  var _solisDbPool: Pool | undefined;
}

const pool =
  global._solisDbPool ||
  new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    max: 2, // Serverless lambdas should keep max 1-2 connections
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 5000,
  });

export { pool };

if (process.env.NODE_ENV !== "production") {
  global._solisDbPool = pool;
}

// 8 Authorized SolisCloud Plants Registry (Discovered Live on SolisCloud)
export const AUTHORIZED_PLANTS: PlantInfo[] = [
  {
    id: "1298491919451014032",
    name: "Towfiq chinoy",
    location: "Karachi, Pakistan",
    capacityKwp: 29.67,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "7A12580709004122",
    hasDataInDb: true,
  },
  {
    id: "1298491919450958553",
    name: "OPL Residence",
    location: "Gharo, Pakistan",
    capacityKwp: 55.5,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "7A1257240AE01C5A",
    hasDataInDb: true,
  },
  {
    id: "1298491919450873747",
    name: "36 Chenab",
    location: "Lahore, Pakistan",
    capacityKwp: 25.155,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "7A1259260A40120D",
    hasDataInDb: true,
  },
  {
    id: "1298491919450851319",
    name: "P2G 20kw",
    location: "Karachi, Pakistan",
    capacityKwp: 18.0,
    inverterCount: 1,
    batteryInstalled: false,
    dataloggerSn: "7A12532605C0A5DB",
    hasDataInDb: true,
  },
  {
    id: "1298491919450840394",
    name: "P2G 1ST 6kw",
    location: "Karachi, Pakistan",
    capacityKwp: 20.0,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "7A1256240B001722",
    hasDataInDb: true,
  },
  {
    id: "1298491919450797504",
    name: "Menu Karachi Office",
    location: "Karachi, Pakistan",
    capacityKwp: 80.0,
    inverterCount: 2,
    batteryInstalled: true,
    dataloggerSn: "7A12570303D040F0",
    hasDataInDb: true,
  },
  {
    id: "1298491919450740581",
    name: "P2G 50KW",
    location: "Karachi, Pakistan",
    capacityKwp: 32.0,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "7A12551308F022F8",
    hasDataInDb: true,
  },
  {
    id: "1298491919450734544",
    name: "P2G 15KW",
    location: "Karachi, Pakistan",
    capacityKwp: 20.0,
    inverterCount: 1,
    batteryInstalled: false,
    dataloggerSn: "7A12541606D04928",
    hasDataInDb: true,
  },
  {
    id: "1298491919451011621",
    name: "Najeeb omar",
    location: "Defence Housing Authority, Karachi, Pakistan",
    capacityKwp: 12.0,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "36404A",
    hasDataInDb: true,
  },
  {
    id: "1298491919450021639",
    name: "Adnan home",
    location: "Pakistan",
    capacityKwp: 46.2,
    inverterCount: 1,
    batteryInstalled: true,
    dataloggerSn: "",
    hasDataInDb: true,
  },
];

export async function getAuthorizedPlants(): Promise<PlantInfo[]> {
  try {
    const testOnly = Boolean(process.env.TEST_DATABASE_URL && process.env.DATABASE_URL === process.env.TEST_DATABASE_URL);
    const stationFilter = testOnly ? "WHERE station_id LIKE 'TEST-%'" : "";
    // Check which plants actually have telemetry records in Supabase and pull live status
    const res = await pool.query(`
      SELECT station_id, station_name, location, installed_capacity_kw,
             solar_power_kw, battery_soc, battery_power_kw, battery_direction, grid_power_kw, load_power_kw,
             updated_at
      FROM solis_telemetry_latest
      ${stationFilter}
    `);
    const dbStations = new Map<string, any>();
    res.rows.forEach((r) => dbStations.set(r.station_id, r));

    // A station can be re-created in SolisCloud with the same display name.
    // Keep the newest record for that name so consumers that identify plants
    // by name do not bind to an obsolete station id.
    const currentStations = new Map<string, [string, any]>();
    for (const [stationId, station] of dbStations.entries()) {
      const name = String(station.station_name || stationId).trim();
      const previous = currentStations.get(name);
      if (!previous || new Date(station.updated_at || 0).getTime() > new Date(previous[1].updated_at || 0).getTime()) {
        currentStations.set(name, [stationId, station]);
      }
    }

    // Also get the latest curve reading so the tile always matches the latest point on the graph
    const curveRes = await pool.query(`
      SELECT DISTINCT ON (station_id)
        station_id,
        curve_date::text as curve_date_str,
        time_str,
        solar_power_kw,
        battery_power_kw,
        battery_state,
        battery_soc,
        grid_power_kw,
        load_power_kw
      FROM solis_battery_power_curve
      ${testOnly ? "WHERE station_id LIKE 'TEST-%'" : ""}
      ORDER BY station_id, timestamp_epoch DESC
    `);
    const curveMap = new Map<string, any>();
    curveRes.rows.forEach((r) => curveMap.set(r.station_id, r));

    // Current date in PKT
    const todayPkt = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

    return Array.from(currentStations.values()).map(([stationId, match]) => {
      const p = AUTHORIZED_PLANTS.find((item) => item.id === stationId) || {
        id: stationId,
        name: match.station_name || stationId,
        location: match.location || "Pakistan",
        capacityKwp: Number(match.installed_capacity_kw) || 0,
        inverterCount: 1,
        batteryInstalled: true,
        dataloggerSn: match.datalogger_sn || "",
        hasDataInDb: true,
      };
      const curveMatch = curveMap.get(stationId);

      if (match || curveMatch) {
        // A plant is only online today if its latest curve record is from today
        const curveEpoch = curveMatch?.curve_date_str && curveMatch?.time_str
          ? Date.parse(`${curveMatch.curve_date_str}T${curveMatch.time_str.slice(0, 8)}+05:00`)
          : 0;
        const isCurveFresh = curveEpoch > 0 && (Date.now() - curveEpoch <= 15 * 60 * 1000);
        const isOnlineToday = curveMatch?.curve_date_str === todayPkt && isCurveFresh;
        const updatedTime = match ? new Date(match.updated_at).getTime() : 0;
        const isStale = !isOnlineToday || (updatedTime > 0 ? Date.now() - updatedTime > 45 * 60 * 1000 : false);

        let solarKw = 0;
        let rawBatKw = 0;
        let soc = Number(match?.battery_soc) || 0;
        let gridKw = 0;
        let loadKw = 0;
        let batState = "Idle";
        let invState = "2"; // 1 = Generating, 2 = Standby / Offline

        if (isOnlineToday && curveMatch) {
          solarKw = Number(curveMatch.solar_power_kw) || 0;
          rawBatKw = Number(curveMatch.battery_power_kw) || 0;
          soc = Number(curveMatch.battery_soc) > 0 ? Number(curveMatch.battery_soc) : (Number(match?.battery_soc) || 0);
          gridKw = Number(curveMatch.grid_power_kw) || 0;
          loadKw = Number(match?.load_power_kw) > 0 ? Number(match?.load_power_kw) : (Number(curveMatch.load_power_kw) || 0);
          batState = curveMatch.battery_state || "Idle";
          invState = solarKw > 0.5 ? "1" : "2";
        } else if (match && !isOnlineToday) {
          // Inverter has not communicated today (e.g. OPL Residence offline since yesterday)
          solarKw = 0;
          rawBatKw = 0;
          soc = Number(match?.battery_soc) || (curveMatch ? Number(curveMatch.battery_soc) : 0);
          gridKw = 0;
          loadKw = 0;
          batState = "Idle";
          invState = "2"; // Offline/Standby
        }

        let latestTime: string | undefined;
        let latestDate: string | undefined;
        if (curveMatch && curveMatch.time_str) {
          latestTime = curveMatch.time_str.slice(0, 5);
          latestDate = curveMatch.curve_date_str;
        } else if (match?.updated_at) {
          const d = new Date(match.updated_at);
          latestTime = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });
          latestDate = d.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
        }

        return {
          ...p,
          name: match?.station_name || p.name,
          location: match?.location || p.location,
          capacityKwp: Number(match?.installed_capacity_kw) || p.capacityKwp,
          hasDataInDb: true,
          liveSolarKw: solarKw,
          liveBatterySoc: soc,
          liveBatteryPowerKw: Math.abs(rawBatKw),
          liveBatteryState: batState,
          liveGridKw: gridKw,
          liveLoadKw: loadKw,
          inverterState: invState,
          defaultStatus: isOnlineToday ? ("Online" as const) : ("Offline" as const),
          isStale,
          isOnlineToday,
          latestDataTime: latestTime,
          latestDataDate: latestDate,
        };
      }
      return p;
    });
  } catch (err) {
    console.error("Error querying plant registry:", err);
    return AUTHORIZED_PLANTS;
  }
}

export async function getLatestTelemetry(
  stationId: string,
  dashboardOnly = false
): Promise<TelemetryLatest | null> {
  try {
    const res = await pool.query(
      `SELECT ${dashboardOnly ? `station_id, station_name, updated_at, solar_power_kw,
        battery_soc, battery_power_kw, battery_direction, grid_power_kw, load_power_kw,
        jsonb_build_object(
          'batteryPercent', battery_soc,
          'dataTimestamp', data_timestamp,
          'psum', grid_power_kw,
          'totalLoadPower', load_power_kw
        ) AS raw_data,
        jsonb_build_object(
          'solar', jsonb_build_object('activePowerKw', solar_power_kw),
          'battery', jsonb_build_object('socPercent', battery_soc, 'powerKw', battery_power_kw, 'direction', battery_direction),
          'grid', jsonb_build_object('activePowerKw', grid_power_kw),
          'load', jsonb_build_object('totalPowerKw', load_power_kw)
        ) AS summary` : `station_id, station_name, location, installed_capacity_kw,
        inverter_sn, inverter_model, datalogger_sn, data_timestamp,
        battery_soc, battery_soh, battery_power_kw, battery_direction,
        solar_power_kw, grid_power_kw, grid_direction, load_power_kw,
        updated_at,
        jsonb_build_object(
          'batteryPercent', battery_soc,
          'dataTimestamp', data_timestamp,
          'psum', grid_power_kw,
          'totalLoadPower', load_power_kw
        ) AS raw_data,
        jsonb_build_object(
          'solar', jsonb_build_object('activePowerKw', solar_power_kw),
          'battery', jsonb_build_object('socPercent', battery_soc, 'powerKw', battery_power_kw, 'direction', battery_direction),
          'grid', jsonb_build_object('activePowerKw', grid_power_kw),
          'load', jsonb_build_object('totalPowerKw', load_power_kw)
        ) AS summary`}
        FROM solis_telemetry_latest WHERE station_id = $1 LIMIT 1`,
      [stationId]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];

    // Determine staleness: older than 30 minutes is marked stale
    const updatedTime = new Date(row.updated_at).getTime();
    const isStale = Date.now() - updatedTime > 30 * 60 * 1000;

    return {
      station_id: row.station_id,
      updated_at: row.updated_at.toISOString(),
      station_name: row.station_name || "Unknown Plant",
      location: row.location || "Pakistan",
      installed_capacity_kw: Number(row.installed_capacity_kw) || 0,
      inverter_sn: row.inverter_sn || "",
      inverter_model: row.inverter_model || "",
      datalogger_sn: row.datalogger_sn || "",
      data_timestamp: row.data_timestamp || "",
      battery_soc: Number(row.battery_soc) || 0,
      battery_soh: Number(row.battery_soh) || 0,
      battery_power_kw: Number(row.battery_power_kw) || 0,
      battery_direction: row.battery_direction || "Idle",
      solar_power_kw: Number(row.solar_power_kw) || 0,
      grid_power_kw: Number(row.grid_power_kw) || 0,
      grid_direction: row.grid_direction || "Normal",
      load_power_kw: Number(row.load_power_kw) || 0,
      summary: row.summary || {},
      raw_data: row.raw_data || {},
      is_stale: isStale,
    };
  } catch (err) {
    console.error("Error in getLatestTelemetry:", err);
    return null;
  }
}

export interface ChartSeriesData {
  timeLabels: string[];
  pvData: (number | null)[];
  gridData: (number | null)[];
  batteryData: (number | null)[];
  loadData: (number | null)[];
  socData: (number | null)[];
  purchaseTariffData?: (number | null)[];
  feedInTariffData?: (number | null)[];
  unit: string;
  socUnit: string;
  tariffUnit: string;
  rangeType: "day" | "week" | "month" | "year" | "custom";
  currentNowIndex?: number;
  resolutionMinutes?: number;
  sampleCounts?: number[];
}

export async function getPlantPowerCurve(
  stationId: string,
  dateStr?: string,
  includeEmptyBaseline = true,
  fromTime?: string
): Promise<PowerCurvePoint[]> {
  try {
    let targetDate = dateStr;
    if (!targetDate) {
      const latestDateRes = await pool.query(
        `SELECT MAX(curve_date)::text as latest_date FROM solis_battery_power_curve WHERE station_id = $1`,
        [stationId]
      );
      targetDate = latestDateRes.rows[0]?.latest_date;
    }

    if (!targetDate) {
      // Check any station's latest date as fallback
      const fallbackDateRes = await pool.query(
        `SELECT MAX(curve_date)::text as latest_date FROM solis_battery_power_curve`
      );
      targetDate = fallbackDateRes.rows[0]?.latest_date || new Date().toISOString().slice(0, 10);
    }

    const res = await pool.query(
      `SELECT id, station_id, curve_date::text, timestamp_epoch, time_str,
              battery_power_kw, battery_state, battery_soc,
              solar_power_kw, grid_power_kw, load_power_kw,
              (to_jsonb(curve)->>'resolution_minutes')::int AS resolution_minutes,
              (to_jsonb(curve)->>'sample_count')::int AS sample_count,
              (SELECT NOT EXISTS (
                 SELECT 1 FROM solis_battery_power_curve
                 WHERE station_id = $1 AND curve_date = $2 AND load_power_kw <> 0
               ) AND EXISTS (
                 SELECT 1 FROM solis_battery_power_curve
                 WHERE station_id = $1 AND curve_date = $2 AND solar_power_kw > 0
               )) AS load_missing_for_day
       FROM solis_battery_power_curve AS curve
       WHERE station_id = $1 AND curve_date = $2
         AND ($3::text IS NULL OR time_str >= $3)
       ORDER BY time_str ASC`,
      [stationId, targetDate, fromTime ?? null]
    );

    if (res.rows.length > 0) {
      // Raw telemetry can fill individual missing slots even when another
      // slot in the same day already has a curve load value.
      // Zero is a normal night-time reading. Do not scan the large raw
      // telemetry table merely because a few slots are zero; only use the
      // fallback when the entire stored load series is absent/zero.
      const missingLoadSeries = res.rows.length > 0 && res.rows.every(
        (row) => row.load_power_kw == null || Number(row.load_power_kw) === 0
      );
      // Some production records after 12 Dec have load_power_kw = 0 in the
      // derived curve, while the collector still stored totalLoadPower in the
      // raw telemetry payload. Rebuild the 5-minute load series from that
      // source before declaring load unavailable.
      const rawLoadBySlot = new Map<number, number>();
      if (missingLoadSeries) {
        const rawLoadRes = await pool.query(`
          SELECT FLOOR(EXTRACT(EPOCH FROM ((recorded_at AT TIME ZONE 'Asia/Karachi')::time)) / 300)::int AS slot,
                 AVG(load_power_kw)::float AS load_kw
          FROM solis_telemetry
          WHERE station_id = $1
            AND recorded_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Karachi')
            AND recorded_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
            AND load_power_kw IS NOT NULL
          GROUP BY slot
        `, [stationId, targetDate]);
        rawLoadRes.rows.forEach((row) => {
          const value = Number(row.load_kw);
          if (Number.isFinite(value)) rawLoadBySlot.set(Number(row.slot), value);
        });
      }
      const today = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Karachi"}).format(new Date());
      const live = targetDate === today ? await getLatestTelemetry(stationId) : null;
      const measured = live?.load_power_kw;
      const liveKw = measured == null ? NaN : Number(measured);
      const epoch = Number(live?.data_timestamp);
      const liveBucket = Number.isFinite(epoch) && epoch > 0
        ? new Date(Math.floor((epoch > 1e12 ? epoch : epoch * 1000) / 300000) * 300000 + 18000000)
            .toISOString().slice(0, 16).replace("T", " ")
        : "";
      return res.rows.map((r) => {
        const useLiveLoad = Number.isFinite(liveKw) && liveKw >= 0
          && liveBucket === `${r.curve_date} ${r.time_str.slice(0, 5)}`;
        const [hours, minutes] = r.time_str.split(":").map(Number);
        const rawLoad = rawLoadBySlot.get(hours * 12 + Math.floor(minutes / 5));
        // Zero is a valid measured load. Only NULL means the curve has no
        // stored load value; do not convert zero into "missing".
        const storedLoad = r.load_power_kw == null ? null : Number(r.load_power_kw);
        // The raw SolisCloud telemetry is the authoritative value whenever a
        // slot exists in it.  Some collector runs wrote a zero into the
        // derived curve before the load field was parsed, so preferring the
        // derived zero hides valid 15-minute readings from the graph.
        const rawOrStored = useLiveLoad
          ? liveKw
          : (rawLoad != null ? rawLoad : (storedLoad ?? null));
        const balancedLoad = Math.max(
          0,
          Math.round(((Number(r.solar_power_kw) || 0) - (Number(r.battery_power_kw) || 0) - (Number(r.grid_power_kw) || 0)) * 100) / 100
        );
        const resolvedLoad = rawOrStored == null
          ? balancedLoad
          : Math.max(rawOrStored, balancedLoad);
        return {
          id: Number(r.id),
          station_id: r.station_id,
          curve_date: r.curve_date,
          timestamp_epoch: Number(r.timestamp_epoch),
          time_str: r.time_str,
          battery_power_kw: Number(r.battery_power_kw) || 0,
          battery_state: r.battery_state || "Idle",
          battery_soc: Number(r.battery_soc) || 0,
          solar_power_kw: Number(r.solar_power_kw) || 0,
          grid_power_kw: Number(r.grid_power_kw) || 0,
          load_power_kw: resolvedLoad ?? 0,
          load_unavailable: resolvedLoad == null,
          load_from_live: useLiveLoad || rawLoad != null,
          resolution_minutes: Number(r.resolution_minutes) || 5,
          sample_count: Number(r.sample_count) || 1,
        };
      });
    }

    if (!includeEmptyBaseline) return [];
    // If this specific station doesn't have curve records for this date, return empty 24h baseline intervals
    const baselinePoints: PowerCurvePoint[] = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 15) {
        const hh = String(h).padStart(2, "0");
        const mm = String(m).padStart(2, "0");
        baselinePoints.push({
          id: baselinePoints.length + 1,
          station_id: stationId,
          curve_date: targetDate!,
          timestamp_epoch: Math.floor(new Date(`${targetDate}T${hh}:${mm}:00Z`).getTime() / 1000),
          time_str: `${hh}:${mm}:00`,
          battery_power_kw: 0,
          battery_state: "Idle",
          battery_soc: 0,
          solar_power_kw: 0,
          grid_power_kw: 0,
          load_power_kw: 0,
        });
      }
    }
    return baselinePoints;

  } catch (err) {
    if (!includeEmptyBaseline) throw err;
    console.error("Error in getPlantPowerCurve:", err);
    return [];
  }
}

export async function getAggregatedChartData(
  stationId: string,
  range: "day" | "week" | "month" | "year" | "custom",
  dateStr?: string,
  startDate?: string,
  endDate?: string,
  fromTime?: string
): Promise<ChartSeriesData> {
  const defaultTariffPurchase = 4.5;
  const defaultTariffFeedIn = 2.2;

  if (range === "day") {
    const points = await getPlantPowerCurve(stationId, dateStr, !fromTime, fromTime);
    const times: string[] = [];
    const pv: (number | null)[] = [];
    const grid: (number | null)[] = [];
    const battery: (number | null)[] = [];
    const load: (number | null)[] = [];
    const soc: (number | null)[] = [];
    const purchaseTariff: number[] = [];
    const feedInTariff: number[] = [];

    // Current time in PKT (UTC+5)
    const nowPkt = new Date(Date.now() + 5 * 3600 * 1000);
    const nowHour = nowPkt.getUTCHours();
    const nowMinute = nowPkt.getUTCMinutes();
    const currentMinutesOfDay = nowHour * 60 + nowMinute;
    const todayPktStr = nowPkt.toISOString().slice(0, 10);
    const isToday = !dateStr || dateStr === todayPktStr;

    let currentNowIndex = -1;

    points.forEach((p, index) => {
      // Simplify time string to HH:mm
      const t = p.time_str.slice(0, 5);
      times.push(t);
      pv.push(p.solar_power_kw);
      grid.push(p.grid_power_kw);
      battery.push(p.battery_power_kw);
      load.push(p.load_unavailable ? null : p.load_power_kw);
      soc.push(p.battery_soc);
      purchaseTariff.push(defaultTariffPurchase);
      feedInTariff.push(defaultTariffFeedIn);

      if (isToday) {
        const [h, m] = t.split(":").map(Number);
        if (h * 60 + m <= currentMinutesOfDay) {
          currentNowIndex = index;
        }
      }
    });

    return {
      timeLabels: times,
      pvData: pv,
      gridData: grid,
      batteryData: battery,
      loadData: load,
      socData: soc,
      purchaseTariffData: purchaseTariff,
      feedInTariffData: feedInTariff,
      unit: "kW",
      socUnit: "%",
      tariffUnit: "PKR/kWh",
      rangeType: "day",
      resolutionMinutes: Math.max(5, ...points.map(point => point.resolution_minutes ?? 5)),
      sampleCounts: points.map(point => point.sample_count ?? 1),
      currentNowIndex: isToday ? (currentNowIndex >= 0 ? currentNowIndex : times.length - 1) : -1,
    };
  }

  // Week, Month, Year, or Custom from solis_daily_energy
  try {
    let query = `
      SELECT energy_date::text as date_str,
             solar_pv_kwh, house_load_kwh,
             battery_charge_kwh, battery_discharge_kwh,
             grid_purchased_kwh, grid_sold_kwh
      FROM solis_daily_energy
      WHERE station_id = $1
    `;
    const params: any[] = [stationId];

    if (range === "month") {
      if (dateStr && dateStr.length >= 7) {
        const monthPrefix = dateStr.slice(0, 7);
        params.push(`${monthPrefix}%`);
        query += ` AND energy_date::text LIKE $${params.length} ORDER BY energy_date ASC`;
      } else {
        query += ` AND energy_date >= (CURRENT_DATE - INTERVAL '29 days') ORDER BY energy_date ASC`;
      }
    } else if (range === "week") {
      query += ` AND energy_date >= (CURRENT_DATE - INTERVAL '6 days') ORDER BY energy_date ASC`;
    } else if (range === "year") {
      query = `
        SELECT TO_CHAR(energy_date, 'YYYY-MM') as date_str,
               SUM(solar_pv_kwh) as solar_pv_kwh,
               SUM(house_load_kwh) as house_load_kwh,
               SUM(battery_charge_kwh) as battery_charge_kwh,
               SUM(battery_discharge_kwh) as battery_discharge_kwh,
               SUM(grid_purchased_kwh) as grid_purchased_kwh,
               SUM(grid_sold_kwh) as grid_sold_kwh
        FROM solis_daily_energy
        WHERE station_id = $1 AND energy_date >= (CURRENT_DATE - INTERVAL '365 days')
        GROUP BY TO_CHAR(energy_date, 'YYYY-MM')
        ORDER BY date_str ASC
      `;
    } else if (range === "custom" && startDate && endDate) {
      params.push(startDate, endDate);
      query += ` AND energy_date BETWEEN $2 AND $3 ORDER BY energy_date ASC`;
    } else {
      query += ` ORDER BY energy_date DESC LIMIT 7`;
    }

    const res = await pool.query(query, params);
    const rows = res.rows;

    const timeLabels: string[] = [];
    const pvData: number[] = [];
    const gridData: number[] = [];
    const batteryData: number[] = [];
    const loadData: number[] = [];
    const socData: number[] = [];
    const purchaseTariff: number[] = [];
    const feedInTariff: number[] = [];

    rows.forEach((r) => {
      timeLabels.push(r.date_str);
      const pvKwh = Number(r.solar_pv_kwh) || 0;
      const loadKwh = Number(r.house_load_kwh) || 0;
      const chgKwh = Number(r.battery_charge_kwh) || 0;
      const dischgKwh = Number(r.battery_discharge_kwh) || 0;
      const soldKwh = Number(r.grid_sold_kwh) || 0;
      const boughtKwh = Number(r.grid_purchased_kwh) || 0;

      pvData.push(Number(pvKwh.toFixed(1)));
      // Net grid: positive = export, negative = import
      gridData.push(Number((soldKwh - boughtKwh).toFixed(1)));
      // Net battery: charge - discharge
      batteryData.push(Number((chgKwh - dischgKwh).toFixed(1)));
      loadData.push(Number(loadKwh.toFixed(1)));
      // Average daily SOC estimate ~ 80-95%
      socData.push(Math.min(100, Math.max(50, Math.round(75 + (pvKwh / (loadKwh || 1)) * 10))));
      purchaseTariff.push(defaultTariffPurchase);
      feedInTariff.push(defaultTariffFeedIn);
    });

    return {
      timeLabels,
      pvData,
      gridData,
      batteryData,
      loadData,
      socData,
      purchaseTariffData: purchaseTariff,
      feedInTariffData: feedInTariff,
      unit: "kWh",
      socUnit: "%",
      tariffUnit: "PKR/kWh",
      rangeType: range,
    };
  } catch (err) {
    console.error("Error in getAggregatedChartData:", err);
    return {
      timeLabels: [],
      pvData: [],
      gridData: [],
      batteryData: [],
      loadData: [],
      socData: [],
      unit: "kW",
      socUnit: "%",
      tariffUnit: "PKR/kWh",
      rangeType: range,
    };
  }
}

export async function getDailyEnergy(
  stationId: string,
  startDate?: string,
  endDate?: string
): Promise<DailyEnergyRecord[]> {
  try {
    let query = `
      SELECT id, station_id, energy_date::text,
             solar_pv_kwh, house_load_kwh,
             battery_charge_kwh, battery_discharge_kwh,
             grid_purchased_kwh, grid_sold_kwh,
             backup_load_kwh, self_consumption_kwh,
             peak_sun_hours, currency
      FROM solis_daily_energy
      WHERE station_id = $1
    `;
    const params: any[] = [stationId];

    if (startDate && endDate) {
      params.push(startDate, endDate);
      query += ` AND energy_date BETWEEN $2 AND $3`;
    }

    query += ` ORDER BY energy_date ASC`;

    const res = await pool.query(query, params);
    return res.rows.map((r) => ({
      id: Number(r.id),
      station_id: r.station_id,
      energy_date: r.energy_date,
      solar_pv_kwh: Number(r.solar_pv_kwh) || 0,
      house_load_kwh: Number(r.house_load_kwh) || 0,
      battery_charge_kwh: Number(r.battery_charge_kwh) || 0,
      battery_discharge_kwh: Number(r.battery_discharge_kwh) || 0,
      grid_purchased_kwh: Number(r.grid_purchased_kwh) || 0,
      grid_sold_kwh: Number(r.grid_sold_kwh) || 0,
      backup_load_kwh: Number(r.backup_load_kwh) || 0,
      self_consumption_kwh: Number(r.self_consumption_kwh) || 0,
      peak_sun_hours: Number(r.peak_sun_hours) || 0,
      currency: r.currency || "PKR",
    }));
  } catch (err) {
    console.error("Error in getDailyEnergy:", err);
    return [];
  }
}

export async function getAlarmLogs(
  stationId: string,
  options?: {
    severity?: string;
    state?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ records: AlarmRecord[]; total: number }> {
  try {
    let whereClauses = [`station_id = $1`];
    let params: any[] = [stationId];

    if (options?.severity) {
      params.push(options.severity);
      whereClauses.push(`alarm_level = $${params.length}`);
    }

    if (options?.state !== undefined && options?.state !== "ALL") {
      params.push(options.state);
      whereClauses.push(`state = $${params.length}`);
    }

    if (options?.search) {
      params.push(`%${options.search}%`);
      whereClauses.push(
        `(alarm_code ILIKE $${params.length} OR alarm_msg ILIKE $${params.length} OR protection_desc ILIKE $${params.length})`
      );
    }

    const whereStr = whereClauses.join(" AND ");

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM solis_alarm_logs WHERE ${whereStr}`,
      params
    );
    const total = Number(countRes.rows[0]?.count || 0);

    const limit = options?.limit || 50;
    const offset = options?.offset || 0;
    params.push(limit, offset);

    const dataRes = await pool.query(
      `SELECT * FROM solis_alarm_logs 
       WHERE ${whereStr} 
       ORDER BY alarm_begin_time DESC NULLS LAST, id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    const records: AlarmRecord[] = dataRes.rows.map((r) => ({
      id: Number(r.id),
      station_id: r.station_id,
      station_name: r.station_name,
      alarm_pk: r.alarm_pk,
      device_sn: r.device_sn,
      alarm_code: r.alarm_code,
      alarm_msg: r.alarm_msg,
      alarm_level: r.alarm_level,
      protection_category: r.protection_category,
      protection_desc: r.protection_desc,
      alarm_begin_time: r.alarm_begin_time
        ? r.alarm_begin_time.toISOString()
        : "",
      alarm_begin_time_str: r.alarm_begin_time_str || "",
      alarm_end_time: r.alarm_end_time ? r.alarm_end_time.toISOString() : null,
      alarm_end_time_str: r.alarm_end_time_str || null,
      alarm_duration_str: r.alarm_duration_str || "Active",
      state: r.state,
      state_str: r.state_str,
      advice: r.advice,
      raw: r.raw,
      updated_at: r.updated_at.toISOString(),
    }));

    return { records, total };
  } catch (err) {
    console.error("Error in getAlarmLogs:", err);
    return { records: [], total: 0 };
  }
}

export async function getBmsTelemetry(
  stationId: string,
  inverterSn?: string
): Promise<BmsTelemetry | null> {
  try {
    let query = `SELECT * FROM solis_bms_telemetry WHERE station_id = $1`;
    const params: any[] = [stationId];

    if (inverterSn) {
      params.push(inverterSn);
      query += ` AND inverter_sn = $2`;
    }

    query += ` ORDER BY recorded_at DESC LIMIT 1`;

    const res = await pool.query(query, params);
    if (res.rows.length === 0) return null;
    const r = res.rows[0];

    return {
      id: Number(r.id),
      station_id: r.station_id,
      inverter_sn: r.inverter_sn,
      battery_sn: r.battery_sn || "N/A",
      recorded_at: r.recorded_at.toISOString(),
      soc_percent: Number(r.soc_percent) || 0,
      soh_percent: Number(r.soh_percent) || 0,
      bms_state: Number(r.bms_state) || 0,
      bms_alarm: Number(r.bms_alarm) || 0,
      alarm_hex: r.alarm_hex || "0x0000",
      failure_info_01: r.failure_info_01 || "0",
      fail01_hex: r.fail01_hex || "0x0000",
      failure_info_02: r.failure_info_02 || "0",
      fail02_hex: r.fail02_hex || "0x0000",
      decoded_summary: r.decoded_summary || "Normal",
      decoded_faults: r.decoded_faults || [],
      loop_cycles: Number(r.loop_cycles) || 0,
      battery_voltage: Number(r.battery_voltage) || 0,
      battery_current: Number(r.battery_current) || 0,
      bms_power_kw: Number(r.bms_power_kw) || 0,
      charging_voltage_target: Number(r.charging_voltage_target) || 0,
      charge_current_limit: Number(r.charge_current_limit) || 0,
      discharge_current_limit: Number(r.discharge_current_limit) || 0,
      discharge_cutoff_voltage: Number(r.discharge_cutoff_voltage) || 0,
      min_cell_voltage: Number(r.min_cell_voltage) || 0,
      max_cell_voltage: Number(r.max_cell_voltage) || 0,
      cell_voltage_delta_mv: Number(r.cell_voltage_delta_mv) || 0,
      min_cell_location: r.min_cell_location || "N/A",
      max_cell_location: r.max_cell_location || "N/A",
      avg_temp_c: Number(r.avg_temp_c) || 0,
      min_temp_c: Number(r.min_temp_c) || 0,
      max_temp_c: Number(r.max_temp_c) || 0,
      min_temp_location: r.min_temp_location || "N/A",
      max_temp_location: r.max_temp_location || "N/A",
      module_count: Number(r.module_count) || 0,
      string_count: Number(r.string_count) || 0,
      capacity_ah: Number(r.capacity_ah) || 0,
      rated_kwh: Number(r.rated_kwh) || 0,
      battery_type: r.battery_type || "Lithium-Ion HV",
      discharge_cutoff_soc: Number(r.discharge_cutoff_soc) || 0,
      charge_reserve_soc: Number(r.charge_reserve_soc) || 0,
      uvp_protection_v: Number(r.uvp_protection_v) || 0,
      ovp_protection_v: Number(r.ovp_protection_v) || 0,
      fcv_float_v: Number(r.fcv_float_v) || 0,
      acv_absorption_v: Number(r.acv_absorption_v) || 0,
      raw: r.raw || {},
    };
  } catch (err) {
    console.error("Error in getBmsTelemetry:", err);
    return null;
  }
}

export async function getInverterTelemetries(
  stationId: string
): Promise<InverterTelemetry[]> {
  try {
    // Get latest telemetry records per inverter for this plant
    const res = await pool.query(
      `SELECT DISTINCT ON (inverter_sn) 
              inverter_sn, inverter_model, inverter_temp_c, inverter_dc_bus_voltage,
              inverter_pac_output_kw, inverter_state, inverter_alarm_state,
              pv1_voltage, pv1_current, pv1_power_w,
              pv2_voltage, pv2_current, pv2_power_w,
              pv3_voltage, pv3_current, pv3_power_w,
              pv4_voltage, pv4_current, pv4_power_w,
              phase_a_voltage, phase_a_current, phase_a_power_kw,
              phase_b_voltage, phase_b_current, phase_b_power_kw,
              phase_c_voltage, phase_c_current, phase_c_power_kw,
              grid_frequency_hz, grid_power_factor, grid_reactive_power_kvar, grid_apparent_power_kva,
              solar_power_kw, grid_power_kw, load_power_kw, battery_power_kw, battery_soc,
              data_timestamp, recorded_at
       FROM solis_telemetry
       WHERE station_id = $1 AND inverter_sn IS NOT NULL
       ORDER BY inverter_sn, recorded_at DESC`,
      [stationId]
    );

    return res.rows.map((r) => ({
      inverter_sn: r.inverter_sn,
      inverter_model: r.inverter_model || "S6-EH3P50K-H",
      inverter_temp_c: Number(r.inverter_temp_c) || 0,
      inverter_dc_bus_voltage: Number(r.inverter_dc_bus_voltage) || 0,
      inverter_pac_output_kw: Number(r.inverter_pac_output_kw) || 0,
      inverter_state: r.inverter_state || "Normal",
      inverter_alarm_state: r.inverter_alarm_state || "0",
      pv1_voltage: Number(r.pv1_voltage) || 0,
      pv1_current: Number(r.pv1_current) || 0,
      pv1_power_w: Number(r.pv1_power_w) || 0,
      pv2_voltage: Number(r.pv2_voltage) || 0,
      pv2_current: Number(r.pv2_current) || 0,
      pv2_power_w: Number(r.pv2_power_w) || 0,
      pv3_voltage: Number(r.pv3_voltage) || 0,
      pv3_current: Number(r.pv3_current) || 0,
      pv3_power_w: Number(r.pv3_power_w) || 0,
      pv4_voltage: Number(r.pv4_voltage) || 0,
      pv4_current: Number(r.pv4_current) || 0,
      pv4_power_w: Number(r.pv4_power_w) || 0,
      phase_a_voltage: Number(r.phase_a_voltage) || 0,
      phase_a_current: Number(r.phase_a_current) || 0,
      phase_a_power_kw: Number(r.phase_a_power_kw) || 0,
      phase_b_voltage: Number(r.phase_b_voltage) || 0,
      phase_b_current: Number(r.phase_b_current) || 0,
      phase_b_power_kw: Number(r.phase_b_power_kw) || 0,
      phase_c_voltage: Number(r.phase_c_voltage) || 0,
      phase_c_current: Number(r.phase_c_current) || 0,
      phase_c_power_kw: Number(r.phase_c_power_kw) || 0,
      grid_frequency_hz: Number(r.grid_frequency_hz) || 50.0,
      grid_power_factor: Number(r.grid_power_factor) || 1.0,
      grid_reactive_power_kvar: Number(r.grid_reactive_power_kvar) || 0,
      grid_apparent_power_kva: Number(r.grid_apparent_power_kva) || 0,
      solar_power_kw: Number(r.solar_power_kw) || 0,
      grid_power_kw: Number(r.grid_power_kw) || 0,
      load_power_kw: Number(r.load_power_kw) || 0,
      battery_power_kw: Number(r.battery_power_kw) || 0,
      battery_soc: Number(r.battery_soc) || 0,
      data_timestamp: r.data_timestamp || "",
      recorded_at: r.recorded_at.toISOString(),
    }));
  } catch (err) {
    console.error("Error in getInverterTelemetries:", err);
    return [];
  }
}

export async function getMonthlyEnergyBreakdown(
  stationId: string,
  monthStr?: string
): Promise<EnergyBreakdownResult> {
  const targetMonth = monthStr || new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7);
  const [yearNum, monthNum] = targetMonth.split("-").map(Number);
  const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const startDate = `${yearNum}-${String(monthNum).padStart(2, "0")}-01`;
  const endDate = `${yearNum}-${String(monthNum).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
  const todayPkt = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

  try {
    const res = await pool.query(
      `SELECT 
         energy_date::text as date_str,
         solar_pv_kwh, house_load_kwh, backup_load_kwh,
         grid_purchased_kwh, grid_sold_kwh,
         battery_charge_kwh, battery_discharge_kwh
       FROM solis_daily_energy
       WHERE station_id = $1 AND energy_date >= $2 AND energy_date <= $3
       ORDER BY energy_date ASC`,
      [stationId, startDate, endDate]
    );

    const map = new Map<string, any>();
    res.rows.forEach((r) => map.set(r.date_str, r));

    const labels: string[] = [];
    const tooltipDates: string[] = [];
    const pvData: (number | null)[] = [];
    const importData: (number | null)[] = [];
    const exportData: (number | null)[] = [];
    const chargeData: (number | null)[] = [];
    const dischargeData: (number | null)[] = [];
    const consumptionData: (number | null)[] = [];

    let totalPv = 0;
    let totalConsumption = 0;
    let totalBackupLoad = 0;
    let totalImport = 0;
    let totalExport = 0;
    let totalCharge = 0;
    let totalDischarge = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dayStr = String(d).padStart(2, "0");
      labels.push(dayStr);
      const fullDate = `${yearNum}-${String(monthNum).padStart(2, "0")}-${dayStr}`;
      tooltipDates.push(`${dayStr}/${String(monthNum).padStart(2, "0")}/${yearNum}`);

      const row = map.get(fullDate);
      if (row) {
        const pv = Number(Number(row.solar_pv_kwh || 0).toFixed(1));
        const imp = Number(Number(row.grid_purchased_kwh || 0).toFixed(1));
        const exp = Number(Number(row.grid_sold_kwh || 0).toFixed(1));
        const chg = Number(Number(row.battery_charge_kwh || 0).toFixed(1));
        const dis = Number(Number(row.battery_discharge_kwh || 0).toFixed(1));
        const cons = Number(Number(row.house_load_kwh || 0).toFixed(1));

        pvData.push(pv);
        importData.push(imp);
        exportData.push(exp);
        chargeData.push(chg);
        dischargeData.push(dis);
        consumptionData.push(cons);

        totalPv += Number(row.solar_pv_kwh) || 0;
        totalConsumption += Number(row.house_load_kwh) || 0;
        totalBackupLoad += Number(row.backup_load_kwh) || 0;
        totalImport += Number(row.grid_purchased_kwh) || 0;
        totalExport += Number(row.grid_sold_kwh) || 0;
        totalCharge += Number(row.battery_charge_kwh) || 0;
        totalDischarge += Number(row.battery_discharge_kwh) || 0;
      } else {
        if (fullDate > todayPkt) {
          pvData.push(null);
          importData.push(null);
          exportData.push(null);
          chargeData.push(null);
          dischargeData.push(null);
          consumptionData.push(null);
        } else {
          pvData.push(0);
          importData.push(0);
          exportData.push(0);
          chargeData.push(0);
          dischargeData.push(0);
          consumptionData.push(0);
        }
      }
    }

    const gridLoadConsumption = Math.max(0, totalConsumption - totalBackupLoad);

    return {
      period: "month",
      periodValue: targetMonth,
      labels,
      tooltipDates,
      pvData,
      importData,
      exportData,
      chargeData,
      dischargeData,
      consumptionData,
      totals: {
        pv: Number(totalPv.toFixed(1)),
        inverter: Number(totalPv.toFixed(1)),
        acCoupled: 0,
        consumption: Number(totalConsumption.toFixed(1)),
        gridLoadConsumption: Number(gridLoadConsumption.toFixed(1)),
        backupLoad: Number(totalBackupLoad.toFixed(1)),
        smartLoad: 0,
        import: Number(totalImport.toFixed(1)),
        export: Number(totalExport.toFixed(1)),
        charge: Number(totalCharge.toFixed(1)),
        discharge: Number(totalDischarge.toFixed(1)),
      },
    };
  } catch (err) {
    console.error("Error in getMonthlyEnergyBreakdown:", err);
    return {
      period: "month",
      periodValue: targetMonth,
      labels: [],
      tooltipDates: [],
      pvData: [],
      importData: [],
      exportData: [],
      chargeData: [],
      dischargeData: [],
      consumptionData: [],
      totals: {
        pv: 0,
        inverter: 0,
        acCoupled: 0,
        consumption: 0,
        gridLoadConsumption: 0,
        backupLoad: 0,
        smartLoad: 0,
        import: 0,
        export: 0,
        charge: 0,
        discharge: 0,
      },
    };
  }
}

export async function getAnnualEnergyBreakdown(
  stationId: string,
  yearStr?: string
): Promise<EnergyBreakdownResult> {
  const targetYear = yearStr || new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 4);
  const startDate = `${targetYear}-01-01`;
  const endDate = `${targetYear}-12-31`;
  const currentMonthPkt = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7);
  const currentYearPkt = currentMonthPkt.slice(0, 4);
  const currentMonthNum = Number(currentMonthPkt.slice(5, 7));

  try {
    const res = await pool.query(
      `SELECT 
         TO_CHAR(energy_date, 'MM') as month_num_str,
         ROUND(SUM(solar_pv_kwh)::numeric, 1) as pv,
         ROUND(SUM(grid_purchased_kwh)::numeric, 1) as import,
         ROUND(SUM(grid_sold_kwh)::numeric, 1) as export,
         ROUND(SUM(battery_charge_kwh)::numeric, 1) as charge,
         ROUND(SUM(battery_discharge_kwh)::numeric, 1) as discharge,
         ROUND(SUM(house_load_kwh)::numeric, 1) as consumption,
         ROUND(SUM(backup_load_kwh)::numeric, 1) as backup_load
       FROM solis_daily_energy
       WHERE station_id = $1 AND energy_date >= $2 AND energy_date <= $3
       GROUP BY TO_CHAR(energy_date, 'MM')
       ORDER BY month_num_str ASC`,
      [stationId, startDate, endDate]
    );

    const map = new Map<string, any>();
    res.rows.forEach((r) => map.set(r.month_num_str, r));

    const labels: string[] = [];
    const tooltipDates: string[] = [];
    const pvData: (number | null)[] = [];
    const importData: (number | null)[] = [];
    const exportData: (number | null)[] = [];
    const chargeData: (number | null)[] = [];
    const dischargeData: (number | null)[] = [];
    const consumptionData: (number | null)[] = [];

    let totalPv = 0;
    let totalConsumption = 0;
    let totalBackupLoad = 0;
    let totalImport = 0;
    let totalExport = 0;
    let totalCharge = 0;
    let totalDischarge = 0;

    for (let m = 1; m <= 12; m++) {
      const monthKey = String(m).padStart(2, "0");
      labels.push(monthKey);
      tooltipDates.push(`${monthKey}/${targetYear}`);

      const row = map.get(monthKey);
      if (row) {
        const pv = Number(row.pv) || 0;
        const imp = Number(row.import) || 0;
        const exp = Number(row.export) || 0;
        const chg = Number(row.charge) || 0;
        const dis = Number(row.discharge) || 0;
        const cons = Number(row.consumption) || 0;
        const back = Number(row.backup_load) || 0;

        pvData.push(pv);
        importData.push(imp);
        exportData.push(exp);
        chargeData.push(chg);
        dischargeData.push(dis);
        consumptionData.push(cons);

        totalPv += pv;
        totalConsumption += cons;
        totalBackupLoad += back;
        totalImport += imp;
        totalExport += exp;
        totalCharge += chg;
        totalDischarge += dis;
      } else {
        if (targetYear === currentYearPkt && m > currentMonthNum) {
          pvData.push(null);
          importData.push(null);
          exportData.push(null);
          chargeData.push(null);
          dischargeData.push(null);
          consumptionData.push(null);
        } else {
          pvData.push(0);
          importData.push(0);
          exportData.push(0);
          chargeData.push(0);
          dischargeData.push(0);
          consumptionData.push(0);
        }
      }
    }

    const gridLoadConsumption = Math.max(0, totalConsumption - totalBackupLoad);

    return {
      period: "year",
      periodValue: targetYear,
      labels,
      tooltipDates,
      pvData,
      importData,
      exportData,
      chargeData,
      dischargeData,
      consumptionData,
      totals: {
        pv: Number(totalPv.toFixed(1)),
        inverter: Number(totalPv.toFixed(1)),
        acCoupled: 0,
        consumption: Number(totalConsumption.toFixed(1)),
        gridLoadConsumption: Number(gridLoadConsumption.toFixed(1)),
        backupLoad: Number(totalBackupLoad.toFixed(1)),
        smartLoad: 0,
        import: Number(totalImport.toFixed(1)),
        export: Number(totalExport.toFixed(1)),
        charge: Number(totalCharge.toFixed(1)),
        discharge: Number(totalDischarge.toFixed(1)),
      },
    };
  } catch (err) {
    console.error("Error in getAnnualEnergyBreakdown:", err);
    return {
      period: "year",
      periodValue: targetYear,
      labels: [],
      tooltipDates: [],
      pvData: [],
      importData: [],
      exportData: [],
      chargeData: [],
      dischargeData: [],
      consumptionData: [],
      totals: {
        pv: 0,
        inverter: 0,
        acCoupled: 0,
        consumption: 0,
        gridLoadConsumption: 0,
        backupLoad: 0,
        smartLoad: 0,
        import: 0,
        export: 0,
        charge: 0,
        discharge: 0,
      },
    };
  }
}

export async function getLifetimeEnergyBreakdown(
  stationId: string
): Promise<EnergyBreakdownResult> {
  try {
    const res = await pool.query(
      `SELECT 
         TO_CHAR(energy_date, 'YYYY') as year_str,
         ROUND(SUM(solar_pv_kwh)::numeric, 1) as pv,
         ROUND(SUM(grid_purchased_kwh)::numeric, 1) as import,
         ROUND(SUM(grid_sold_kwh)::numeric, 1) as export,
         ROUND(SUM(battery_charge_kwh)::numeric, 1) as charge,
         ROUND(SUM(battery_discharge_kwh)::numeric, 1) as discharge,
         ROUND(SUM(house_load_kwh)::numeric, 1) as consumption,
         ROUND(SUM(backup_load_kwh)::numeric, 1) as backup_load
       FROM solis_daily_energy
       WHERE station_id = $1
       GROUP BY TO_CHAR(energy_date, 'YYYY')
       ORDER BY year_str ASC`,
      [stationId]
    );

    const labels: string[] = [];
    const tooltipDates: string[] = [];
    const pvData: (number | null)[] = [];
    const importData: (number | null)[] = [];
    const exportData: (number | null)[] = [];
    const chargeData: (number | null)[] = [];
    const dischargeData: (number | null)[] = [];
    const consumptionData: (number | null)[] = [];

    let totalPv = 0;
    let totalConsumption = 0;
    let totalBackupLoad = 0;
    let totalImport = 0;
    let totalExport = 0;
    let totalCharge = 0;
    let totalDischarge = 0;

    res.rows.forEach((row) => {
      labels.push(row.year_str);
      tooltipDates.push(row.year_str);

      const pv = Number(row.pv) || 0;
      const imp = Number(row.import) || 0;
      const exp = Number(row.export) || 0;
      const chg = Number(row.charge) || 0;
      const dis = Number(row.discharge) || 0;
      const cons = Number(row.consumption) || 0;
      const back = Number(row.backup_load) || 0;

      pvData.push(pv);
      importData.push(imp);
      exportData.push(exp);
      chargeData.push(chg);
      dischargeData.push(dis);
      consumptionData.push(cons);

      totalPv += pv;
      totalConsumption += cons;
      totalBackupLoad += back;
      totalImport += imp;
      totalExport += exp;
      totalCharge += chg;
      totalDischarge += dis;
    });

    const gridLoadConsumption = Math.max(0, totalConsumption - totalBackupLoad);

    return {
      period: "lifetime",
      periodValue: "Lifetime",
      labels,
      tooltipDates,
      pvData,
      importData,
      exportData,
      chargeData,
      dischargeData,
      consumptionData,
      totals: {
        pv: Number(totalPv.toFixed(1)),
        inverter: Number(totalPv.toFixed(1)),
        acCoupled: 0,
        consumption: Number(totalConsumption.toFixed(1)),
        gridLoadConsumption: Number(gridLoadConsumption.toFixed(1)),
        backupLoad: Number(totalBackupLoad.toFixed(1)),
        smartLoad: 0,
        import: Number(totalImport.toFixed(1)),
        export: Number(totalExport.toFixed(1)),
        charge: Number(totalCharge.toFixed(1)),
        discharge: Number(totalDischarge.toFixed(1)),
      },
    };
  } catch (err) {
    console.error("Error in getLifetimeEnergyBreakdown:", err);
    return {
      period: "lifetime",
      periodValue: "Lifetime",
      labels: [],
      tooltipDates: [],
      pvData: [],
      importData: [],
      exportData: [],
      chargeData: [],
      dischargeData: [],
      consumptionData: [],
      totals: {
        pv: 0,
        inverter: 0,
        acCoupled: 0,
        consumption: 0,
        gridLoadConsumption: 0,
        backupLoad: 0,
        smartLoad: 0,
        import: 0,
        export: 0,
        charge: 0,
        discharge: 0,
      },
    };
  }
}

// 8 SolisCloud Plants matching account overview
export const ALL_SOLIS_OVERVIEW_PLANTS = [
  {
    id: "1298491919451014032",
    name: "Towfiq chinoy",
    address: "Karachi, Sindh, Pakistan",
    defaultCapacity: 29.67,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "Towfiq chinoy",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "Sunhancee",
    installerContact: "support@sunhancee.com",
    plantType: "Residential",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450958553",
    name: "OPL Residence",
    address: "5.6 KM, Sindh Coastal Highway, Gharo, Thatta",
    defaultCapacity: 55.5,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "O&M Supervisor",
    ownerContact: "onmsuperviser@opl50.com",
    installer: "Powerup Solution",
    installerContact: "sheralahore@hotmail.com",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450873747",
    name: "36 Chenab",
    address: "Plot 36, Green Forts 2, Canal Road, Lahore",
    defaultCapacity: 25.155,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "--",
    ownerContact: "--",
    installer: "Powerup Solution",
    installerContact: "sheralahore@hotmail.com",
    plantType: "Residential",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450851319",
    name: "P2G 20KW",
    address: "Ahbab Street, Korangi Industrial Area, Karachi",
    defaultCapacity: 18.0,
    inverterTotal: 1,
    defaultStatus: "Offline" as const,
    owner: "Qasim Moosvi",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "Powerup Solution",
    installerContact: "sheralahore@hotmail.com",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450840394",
    name: "P2G 1ST 6kw",
    address: "Ahbab Street, Korangi Industrial Area, Karachi",
    defaultCapacity: 20.0,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "Qasim Moosvi",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "--",
    installerContact: "--",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450797504",
    name: "Menu Karachi Office",
    address: "Menu karachi DC office, Napier Quarter, Karachi",
    defaultCapacity: 80.0,
    inverterTotal: 2,
    defaultStatus: "Online" as const,
    owner: "Qasim Moosvi",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "Sunhancee",
    installerContact: "support@sunhancee.com",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450740581",
    name: "P2G 50KW",
    address: "Ahbab Street, Korangi Industrial Area, Karachi",
    defaultCapacity: 32.0,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "Qasim Moosvi",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "Powerup Solution",
    installerContact: "sheralahore@hotmail.com",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450734544",
    name: "P2G 15KW",
    address: "1D-203, Ahbab Street, Korangi, Karachi",
    defaultCapacity: 15.0,
    inverterTotal: 1,
    defaultStatus: "Offline" as const,
    owner: "Qasim Moosvi",
    ownerContact: "qasim.moosvi@gmail.com",
    installer: "--",
    installerContact: "--",
    plantType: "Commercial & Industrial",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919451011621",
    name: "Najeeb omar",
    address: "4, Sunset Commercial Street #1, DHA, Karachi",
    defaultCapacity: 12.0,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "Najeebomar123",
    ownerContact: "najeebomar001@hotmail.com",
    installer: "Maxgreen Energy",
    installerContact: "--",
    plantType: "Residential",
    investmentType: "Self-owned",
  },
  {
    id: "1298491919450021639",
    name: "Adnan home",
    address: "Pakistan",
    defaultCapacity: 46.2,
    inverterTotal: 1,
    defaultStatus: "Online" as const,
    owner: "—",
    ownerContact: "—",
    installer: "—",
    installerContact: "—",
    plantType: "Residential",
    investmentType: "Self-owned",
  },
];

export async function getPlantOverviewData(): Promise<SolisOverviewResponse> {
  const productionPlantIds = new Set([
    "1298491919451014032", // Towfiq Chinoy
    "1298491919450958553", // OPL Residence
    "1298491919450873747", // 36 Chenab
    "1298491919450797504", // Menu Karachi Office
    "1298491919451011621", // Najeeb Omar
    "1298491919450021639", // Adnan Home
  ]);

  try {
    if (!connectionString) throw new Error("Database connection is not configured.");
    const latestRes = await pool.query(
      `SELECT station_id, station_name, location, installed_capacity_kw, solar_power_kw, battery_soc, updated_at, raw_data FROM solis_telemetry_latest`
    );
    const latestMap = new Map<string, any>();
    latestRes.rows.forEach((r) => latestMap.set(r.station_id, r));
    const energyRes = await pool.query(`
      SELECT station_id,
        COALESCE(SUM(solar_pv_kwh) FILTER (WHERE energy_date = CURRENT_DATE), 0) AS daily_pv,
        COALESCE(SUM(battery_charge_kwh) FILTER (WHERE energy_date = CURRENT_DATE), 0) AS daily_charge,
        COALESCE(SUM(battery_discharge_kwh) FILTER (WHERE energy_date = CURRENT_DATE), 0) AS daily_discharge,
        COALESCE(SUM(battery_charge_kwh) FILTER (WHERE energy_date >= CURRENT_DATE - INTERVAL '29 days'), 0) AS month_charge,
        COALESCE(SUM(battery_discharge_kwh) FILTER (WHERE energy_date >= CURRENT_DATE - INTERVAL '29 days'), 0) AS month_discharge,
        COALESCE(SUM(solar_pv_kwh), 0) AS total_pv,
        COALESCE(SUM(battery_charge_kwh), 0) AS total_charge,
        COALESCE(SUM(battery_discharge_kwh), 0) AS total_discharge
      FROM solis_daily_energy
      GROUP BY station_id
    `);
    const energyMap = new Map<string, any>();
    energyRes.rows.forEach((r) => energyMap.set(r.station_id, r));

    const curveRes = await pool.query(`
      SELECT latest.*
      FROM unnest($1::text[]) AS plants(station_id)
      CROSS JOIN LATERAL (
        SELECT station_id, curve_date::text AS curve_date_str, time_str,
               solar_power_kw, battery_power_kw, battery_state, battery_soc
        FROM solis_battery_power_curve
        WHERE station_id = plants.station_id
        ORDER BY timestamp_epoch DESC
        LIMIT 1
      ) latest
    `, [latestRes.rows.map((plant) => plant.station_id)]);
    const curveMap = new Map<string, any>();
    curveRes.rows.forEach((r) => curveMap.set(r.station_id, r));

    const todayPkt = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

    let totalPowerKw = 0;
    let totalCapacityKwp = 0;
    let totalDailyCharge = 0;
    let totalDailyDischarge = 0;
    let totalMonthlyCharge = 0;
    let totalMonthlyDischarge = 0;
    let totalAllCharge = 0;
    let totalAllDischarge = 0;

    let onlineCount = 0;
    let offlineCount = 0;
    let alarmCount = 0;

    const plants: SolisPlantOverviewItem[] = latestRes.rows.map((dbRow) => {
      const p = ALL_SOLIS_OVERVIEW_PLANTS.find((item) => item.id === dbRow.station_id) || {
        id: dbRow.station_id,
        name: dbRow.station_name || dbRow.station_id,
        address: dbRow.location || "Pakistan",
        defaultCapacity: Number(dbRow.installed_capacity_kw) || 0,
        inverterTotal: 1,
        defaultStatus: "Online" as const,
        owner: "—",
        ownerContact: "—",
        installer: "—",
        installerContact: "—",
        plantType: "Test Plant",
        investmentType: "Synthetic",
      };
      const curveRow = curveMap.get(p.id);
      const energy = energyMap.get(p.id) || {};
      const raw = dbRow?.raw_data || {};

      let status: "Online" | "Offline" | "Alarm" = p.defaultStatus;
      let invOnline = 0;
      const invTotal = p.inverterTotal;

      if (p.defaultStatus === "Offline") {
        status = "Offline";
        invOnline = 0;
        offlineCount++;
      } else {
        const isOnlineToday = curveRow?.curve_date_str === todayPkt;
        const updatedTime = dbRow ? new Date(dbRow.updated_at).getTime() : 0;
        const isRecent = updatedTime > 0 ? (Date.now() - updatedTime) < 3 * 3600 * 1000 : false;

        if (isOnlineToday || isRecent) {
          status = "Online";
          invOnline = invTotal;
          onlineCount++;
        } else {
          status = "Offline";
          invOnline = 0;
          offlineCount++;
        }
      }

      const livePower = status === "Online" ? (Number(curveRow?.solar_power_kw) || Number(dbRow?.solar_power_kw) || 0) : 0;
      const capacity = Number(dbRow?.installed_capacity_kw) || p.defaultCapacity;

      const dailyYield = Number(energy.daily_pv) || Number(raw.dayEnergy) || 0;
      const dailyCharge = Number(energy.daily_charge) || Number(raw.batteryTodayChargeEnergy) || 0;
      const dailyDischarge = Number(energy.daily_discharge) || Number(raw.batteryTodayDischargeEnergy) || 0;

      let totalYieldVal = Number(energy.total_pv) || Number(raw.allEnergy) || 0;
      let totalYieldStr = raw.allEnergyStr
        ? `${totalYieldVal}${raw.allEnergyStr}`
        : totalYieldVal >= 1000
          ? `${(totalYieldVal / 1000).toFixed(3)}MWh`
          : `${totalYieldVal.toFixed(1)}kWh`;

      let totalChargeVal = Number(energy.total_charge) || Number(raw.batteryChargeTotalEnergy) || 0;
      let totalChargeStr = raw.batteryChargeTotalEnergyStr
        ? `${totalChargeVal}${raw.batteryChargeTotalEnergyStr}`
        : totalChargeVal >= 1000
          ? `${(totalChargeVal / 1000).toFixed(3)}MWh`
          : `${totalChargeVal.toFixed(0)}kWh`;

      // Convert monthly kWh to MWh if unit is kWh
      const monthChargeRaw = Number(energy.month_charge) || Number(raw.batteryChargeMonthEnergy) || 0;
      const mChargeMwh = raw.batteryChargeMonthEnergyStr === "kWh" || monthChargeRaw > 100 ? monthChargeRaw / 1000 : monthChargeRaw;

      const monthDischargeRaw = Number(energy.month_discharge) || Number(raw.batteryDischargeMonthEnergy) || 0;
      const mDischargeMwh = raw.batteryDischargeMonthEnergyStr === "kWh" || monthDischargeRaw > 100 ? monthDischargeRaw / 1000 : monthDischargeRaw;

      // Convert total charge/discharge to MWh
      const allChargeRaw = Number(energy.total_charge) || Number(raw.batteryChargeTotalEnergy) || 0;
      const aChargeMwh = raw.batteryChargeTotalEnergyStr === "kWh" || allChargeRaw > 100 ? allChargeRaw / 1000 : allChargeRaw;

      const allDischargeRaw = Number(energy.total_discharge) || Number(raw.batteryDischargeTotalEnergy) || 0;
      const aDischargeMwh = raw.batteryDischargeTotalEnergyStr === "kWh" || allDischargeRaw > 100 ? allDischargeRaw / 1000 : allDischargeRaw;

      totalPowerKw += livePower;
      totalCapacityKwp += capacity;
      totalDailyCharge += dailyCharge;
      totalDailyDischarge += dailyDischarge;
      totalMonthlyCharge += mChargeMwh;
      totalMonthlyDischarge += mDischargeMwh;
      totalAllCharge += aChargeMwh;
      totalAllDischarge += aDischargeMwh;

      const ownerName = (raw.userName && raw.userName !== "O**") ? raw.userName : p.owner;
      const ownerEmail = (raw.userEmail && !raw.userEmail.includes("****")) ? raw.userEmail : p.ownerContact;

      return {
        id: p.id,
        name: dbRow?.station_name || p.name,
        address: p.address,
        status,
        weather: raw.condTxtD || "—",
        weatherCondition: raw.condTxtD || "Clear",
        owner: ownerName,
        ownerContact: ownerEmail,
        inverterOnline: invOnline,
        inverterTotal: invTotal,
        installer: raw.installer || p.installer,
        installerContact: p.installerContact,
        dailyYieldKwh: dailyYield,
        dailyChargeKwh: dailyCharge,
        dailyDischargeKwh: dailyDischarge,
        totalYieldKwh: totalYieldVal,
        totalYieldStr,
        totalChargeKwh: totalChargeVal,
        totalChargeStr,
        capacityKwp: capacity,
        powerKw: livePower,
        batterySoc: Number(curveRow?.battery_soc) || Number(dbRow?.battery_soc) || 0,
        batteryState: curveRow?.battery_state || "Idle",
        plantType: p.plantType,
        investmentType: p.investmentType,
        latestDataTime: curveRow?.time_str ? curveRow.time_str.slice(0, 5) : undefined,
        latestTime: curveRow?.time_str ? curveRow.time_str.slice(0, 5) : (dbRow?.updated_at ? new Date(dbRow.updated_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }) : undefined),
      };
    });

    let storageDailyCharge = 0;
    let storageDailyDischarge = 0;
    let storageMonthlyCharge = 0;
    let storageMonthlyDischarge = 0;
    let storageTotalCharge = 0;
    let storageTotalDischarge = 0;

    plants.forEach((p) => {
      storageDailyCharge += p.dailyChargeKwh;
      storageDailyDischarge += p.dailyDischargeKwh;
    });

    const summary: SolisOverviewSummary = {
      currentPowerKw: Number(totalPowerKw.toFixed(2)),
      installedCapacityKwp: Number(totalCapacityKwp.toFixed(2)),
      dailyChargeKwh: Number(storageDailyCharge.toFixed(2)),
      dailyDischargeKwh: Number(storageDailyDischarge.toFixed(2)),
      monthlyChargeMwh: Number(totalMonthlyCharge.toFixed(2)),
      monthlyDischargeMwh: Number(totalMonthlyDischarge.toFixed(2)),
      totalChargeMwh: Number(totalAllCharge.toFixed(2)),
      totalDischargeMwh: Number(totalAllDischarge.toFixed(2)),
      plantCounts: {
        total: plants.length,
        online: onlineCount,
        alarm: alarmCount,
        offline: offlineCount,
      },
    };

    return {
      success: true,
      summary,
      plants,
    };
  } catch (err: any) {
    console.error("Error in getPlantOverviewData:", err);
    return {
      success: false,
      summary: {
        currentPowerKw: 0, installedCapacityKwp: 0, dailyChargeKwh: 0,
        dailyDischargeKwh: 0, monthlyChargeMwh: 0, monthlyDischargeMwh: 0,
        totalChargeMwh: 0, totalDischargeMwh: 0,
        plantCounts: { total: 0, online: 0, alarm: 0, offline: 0 },
      },
      plants: [],
    };
  }
}


