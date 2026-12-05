import { NextRequest, NextResponse } from "next/server";
import { getPlantPowerCurve, pool } from "@/lib/db";
import { directionJoin, inverterDirections, packPower } from "@/lib/batteryReportPower";
import { fetchInverterDayCurve, fetchPlantDayCurve } from "@/lib/inverterCurveFetcher";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MENU_KARACHI_STATION = "1298491919450797504";
const MENU_KARACHI_INVERTERS = ["1053050258180057", "1053050258140015"];
const LIVE_CURVE_BUDGET_MS = 4_000;

function createLiveCurveBudget() {
  const deadline = Date.now() + LIVE_CURVE_BUDGET_MS;
  return async function readLiveCurve<T>(fetchCurve: () => Promise<T>): Promise<T | null> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fetchCurve(),
        new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), remaining); }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  };
}

function localCurveStamp(date: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(?:(\d{4}-\d{2}-\d{2})[ T])?((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  if (!match || (match[1] && match[1] !== date)) return null;
  return `${date} ${match[2]}:${match[3] ?? "00"}`;
}

async function readInverterCurves(
  inverters: string[], from: string, to: string, type: "phase" | "bypass"
) {
  const grouped = new Map<string, Record<string, unknown>[]>();
  if (!inverters.length) return grouped;
  const phase = type === "phase";
  try {
    const { rows } = await pool.query(
      `SELECT inverter_sn, curve_date::text AS day, time_str,
              ${phase ? "u_ac1, u_ac2, u_ac3, i_ac1, i_ac2, i_ac3" : "bypass_load_kw"}
       FROM solis_inverter_day_curve
       WHERE inverter_sn = ANY($1::text[]) AND curve_date BETWEEN $2::date AND $3::date
         AND ${phase ? "(u_ac1 IS NOT NULL OR i_ac1 IS NOT NULL)" : "bypass_load_kw IS NOT NULL"}
       ORDER BY inverter_sn, curve_date, time_str`,
      [inverters, from, to]
    );
    for (const row of rows) {
      const key = row.inverter_sn + ":" + row.day;
      const points = grouped.get(key);
      if (points) points.push(row);
      else grouped.set(key, [row]);
    }
  } catch (error) {
    console.warn("Stored inverter curve lookup failed:", error instanceof Error ? error.message : String(error));
  }
  return grouped;
}

async function getPhaseLoadSamples(inverter: string, date: string, readLiveCurve: ReturnType<typeof createLiveCurveBudget>, rows: Record<string, unknown>[] = []) {
  // Map of stamp -> { u1, u2, u3, i1, i2, i3, l1, l2, l3 }
  const samples = new Map<string, {
    u1: number; u2: number; u3: number;
    i1: number; i2: number; i3: number;
    l1: number; l2: number; l3: number;
  }>();

  for (const row of rows) {
    const stamp = localCurveStamp(date, row.time_str);
    if (!stamp) continue;
    const u1 = Math.round(Number(row.u_ac1 || 0) * 10) / 10;
    const i1 = Math.round(Number(row.i_ac1 || 0) * 100) / 100;
    const u2 = Math.round(Number(row.u_ac2 || 0) * 10) / 10;
    const i2 = Math.round(Number(row.i_ac2 || 0) * 100) / 100;
    const u3 = Math.round(Number(row.u_ac3 || 0) * 10) / 10;
    const i3 = Math.round(Number(row.i_ac3 || 0) * 100) / 100;
    const pL1 = Math.round((u1 * i1 / 1000) * 100) / 100;
    const pL2 = Math.round((u2 * i2 / 1000) * 100) / 100;
    const pL3 = Math.round((u3 * i3 / 1000) * 100) / 100;
    samples.set(stamp, { u1, u2, u3, i1, i2, i3, l1: pL1, l2: pL2, l3: pL3 });
  }
  if (samples.size > 0) return samples;

  // 2. Fallback to live SolisCloud API if DB has no rows
  const curve = await readLiveCurve(() => fetchInverterDayCurve(inverter, date)).catch(error => {
    console.warn("Unable to refresh inverter phase curves:", error.message);
    return null;
  });
  for (const point of curve ?? []) {
    const epoch = Number(point.dataTimestamp);
    const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(point.time ?? "");
    const hour = clock ? Number(clock[1]) - 3 : -1;
    const stamp = Number.isFinite(epoch) && epoch > 0
      ? new Date((epoch > 1e12 ? epoch : epoch * 1000) + 5 * 3600000).toISOString().slice(0, 19).replace("T", " ")
      : clock && hour >= 0 && hour < 21
        ? `${date} ${String(hour).padStart(2, "0")}:${clock[2]}:${clock[3] ?? "00"}`
        : null;
    if (stamp?.startsWith(date)) {
      // 6 AC parameters: AC Voltage L1/L2/L3 (V) and AC Current L1/L2/L3 (A)
      const u1 = Math.round(Number(point.uAc1 || 0) * 10) / 10;
      const i1 = Math.round(Number(point.iAc1 || 0) * 100) / 100;
      const u2 = Math.round(Number(point.uAc2 || 0) * 10) / 10;
      const i2 = Math.round(Number(point.iAc2 || 0) * 100) / 100;
      const u3 = Math.round(Number(point.uAc3 || 0) * 10) / 10;
      const i3 = Math.round(Number(point.iAc3 || 0) * 100) / 100;

      const pL1 = Math.round((u1 * i1 / 1000) * 100) / 100;
      const pL2 = Math.round((u2 * i2 / 1000) * 100) / 100;
      const pL3 = Math.round((u3 * i3 / 1000) * 100) / 100;

      samples.set(stamp, { u1, u2, u3, i1, i2, i3, l1: pL1, l2: pL2, l3: pL3 });
    }
  }
  return samples;
}

async function getBypassSamples(inverter: string, date: string, readLiveCurve: ReturnType<typeof createLiveCurveBudget>, rows: Record<string, unknown>[] = []) {
  const samples = new Map<string, number>();

  for (const row of rows) {
    const stamp = localCurveStamp(date, row.time_str);
    if (!stamp) continue;
    samples.set(stamp, Number(row.bypass_load_kw));
  }
  if (samples.size > 0) return samples;

  // 2. Fallback to live SolisCloud API if DB has no rows
  const curve = await readLiveCurve(() => fetchInverterDayCurve(inverter, date)).catch(error => {
    console.warn("Unable to refresh inverter bypass load:", error.message);
    return null;
  });
  for (const point of curve ?? []) {
    const watts = point.bypassLoadPower;
    if (watts == null || watts === "" || !Number.isFinite(Number(watts))) continue;
    const epoch = Number(point.dataTimestamp);
    const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(point.time ?? "");
    const hour = clock ? Number(clock[1]) - 3 : -1;
    const stamp = Number.isFinite(epoch) && epoch > 0
      ? new Date((epoch > 1e12 ? epoch : epoch * 1000) + 5 * 3600000).toISOString().slice(0, 19).replace("T", " ")
      : clock && hour >= 0 && hour < 21
        ? `${date} ${String(hour).padStart(2, "0")}:${clock[2]}:${clock[3] ?? "00"}`
        : null;
    if (stamp?.startsWith(date)) samples.set(stamp, Number(watts) / 1000);
  }
  return samples;
}

export async function GET(request: NextRequest) {
  const readLiveCurve = createLiveCurveBudget();
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId");
    const inverterSn = searchParams.get("inverterSn");
    const batterySn = searchParams.get("batterySn");
    const dateFrom = searchParams.get("dateFrom"); // ISO date string, e.g. "2026-11-18"
    const dateTo = searchParams.get("dateTo");     // ISO date string, e.g. "2026-11-25"
    const granularity = searchParams.get("granularity") || "5min"; // "5min" | "hourly" | "daily"

    const source = searchParams.get("source");
    if (source === "soc-profile") {
      if (!dateFrom || !dateTo || dateFrom > dateTo) {
        return NextResponse.json({ success: false, error: "Invalid date range" }, { status: 400 });
      }
      const stations = [...new Set(searchParams.getAll("stationId").filter(Boolean))];
      const rangeDays = (Date.parse(dateTo) - Date.parse(dateFrom)) / 86_400_000 + 1;
      const profileGranularity = searchParams.has("granularity")
        ? granularity
        : rangeDays > 31 ? "daily" : rangeDays > 7 ? "hourly" : "5min";
      const bucketExpr = profileGranularity === "daily"
        ? "date_trunc('day', slot)"
        : profileGranularity === "hourly"
          ? "date_trunc('hour', slot)"
          : "slot";

      const result = await pool.query(
        `WITH ${inverterDirections("$2")}, packs AS (
           SELECT date_bin(interval '5 minutes', b.recorded_at AT TIME ZONE 'Asia/Karachi',
                           timestamp '2000-01-01') AS slot,
                  AVG(b.soc_percent) AS soc, AVG(${packPower}) AS kw
           FROM solis_bms_telemetry b
           ${directionJoin}
           WHERE b.recorded_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Karachi')
             AND b.recorded_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
             AND b.recorded_at <= now() AND b.battery_sn NOT LIKE '%-INV-BAT'
             AND (cardinality($3::text[]) = 0 OR b.station_id = ANY($3::text[]))
             AND ($4::text IS NULL OR b.inverter_sn = $4)
             AND ($5::text IS NULL OR b.battery_sn = $5)
           GROUP BY slot, b.battery_sn
         ), totals AS (
           SELECT slot, AVG(soc) AS soc,
                  SUM(GREATEST(kw, 0)) FILTER (WHERE kw IS NOT NULL) AS charge_kw,
                  SUM(GREATEST(-kw, 0)) FILTER (WHERE kw IS NOT NULL) AS discharge_kw
           FROM packs GROUP BY slot
         )
         SELECT ${bucketExpr} AT TIME ZONE 'Asia/Karachi' AS bucket,
                ROUND(AVG(soc)::numeric, 1)::float AS avg_soc,
                ROUND(AVG(charge_kw)::numeric, 2)::float AS charge_kw,
                ROUND(AVG(discharge_kw)::numeric, 2)::float AS discharge_kw,
                COUNT(*)::int AS sample_count
         FROM totals
         GROUP BY bucket
         ORDER BY bucket`,
        [dateFrom, dateTo, stations, inverterSn, batterySn]
      );
      return NextResponse.json({ success: true, data: result.rows });
    }

    if (source === "cell" || source === "inverter" || source === "load" || source === "inverter-load" || source === "phase-load" || source === "ac-parameters") {
      if (!dateFrom || !dateTo || dateFrom > dateTo) {
        return NextResponse.json({ success: false, error: "Invalid date range" }, { status: 400 });
      }
      const cell = source === "cell";
      const load = source === "load";
      const inverterLoad = source === "inverter-load";
      const phaseLoad = source === "phase-load";
      const acParams = source === "ac-parameters";
      const inverterScope = searchParams.getAll("sn");
      const fiveMinuteBucket = "date_bin(interval '5 minutes', local_time, timestamp '2000-01-01')";
      const bucket = granularity === "daily" ? "date_trunc('day', local_time)"
        : granularity === "hourly" ? "date_trunc('hour', local_time)"
          : fiveMinuteBucket;

      if (phaseLoad || acParams) {
        const first = Date.parse(dateFrom + "T00:00:00Z");
        const last = Date.parse(dateTo + "T00:00:00Z");
        if (!Number.isFinite(first) || !Number.isFinite(last)) {
          return NextResponse.json({ success: false, error: "Invalid date range" }, { status: 400 });
        }
        const ids = [...new Set(inverterScope.filter(Boolean))];
        const targetInverters = ids.length ? ids : MENU_KARACHI_INVERTERS;
        const storedCurves = await readInverterCurves(targetInverters, dateFrom, dateTo, "phase");
        const readings: {
          local_time: string;
          device_id: string;
          u1: number;
          u2: number;
          u3: number;
          i1: number;
          i2: number;
          i3: number;
          l1_kw: number;
          l2_kw: number;
          l3_kw: number;
        }[] = [];

        for (let day = first; day <= last; day += 86400000) {
          const date = new Date(day).toISOString().slice(0, 10);
          for (const id of targetInverters) {
            const samples = await getPhaseLoadSamples(id, date, readLiveCurve, storedCurves.get(id + ":" + date));
            for (const [stamp, p] of samples) {
              readings.push({
                local_time: stamp,
                device_id: id,
                u1: p.u1,
                u2: p.u2,
                u3: p.u3,
                i1: p.i1,
                i2: p.i2,
                i3: p.i3,
                l1_kw: p.l1,
                l2_kw: p.l2,
                l3_kw: p.l3,
              });
            }
          }
        }

        if (acParams) {
          // Return per-inverter rows with 6 AC parameters: AC Voltage L1/L2/L3 & AC Current L1/L2/L3
          const result = await pool.query(`
            SELECT ${bucket} AT TIME ZONE 'Asia/Karachi' AS bucket,
                   device_id,
                   ROUND(AVG(u1)::numeric, 1)::float AS u_ac1,
                   ROUND(AVG(u2)::numeric, 1)::float AS u_ac2,
                   ROUND(AVG(u3)::numeric, 1)::float AS u_ac3,
                   ROUND(AVG(i1)::numeric, 2)::float AS i_ac1,
                   ROUND(AVG(i2)::numeric, 2)::float AS i_ac2,
                   ROUND(AVG(i3)::numeric, 2)::float AS i_ac3,
                   ROUND(AVG(l1_kw)::numeric, 2)::float AS l1_kw,
                   ROUND(AVG(l2_kw)::numeric, 2)::float AS l2_kw,
                   ROUND(AVG(l3_kw)::numeric, 2)::float AS l3_kw,
                   COUNT(*)::int AS sample_count
            FROM jsonb_to_recordset($1::jsonb) AS readings(
              local_time timestamp,
              device_id text,
              u1 numeric,
              u2 numeric,
              u3 numeric,
              i1 numeric,
              i2 numeric,
              i3 numeric,
              l1_kw numeric,
              l2_kw numeric,
              l3_kw numeric
            )
            WHERE local_time <= CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi'
            GROUP BY bucket, device_id
            ORDER BY bucket, device_id
          `, [JSON.stringify(readings)]);

          return NextResponse.json({ success: true, data: result.rows });
        }

        // Group by 5-minute bucket and sum L1, L2, L3 across all inverters for Total Site Phase Load
        const result = await pool.query(`
          WITH per_inverter_bucket AS (
            SELECT ${bucket} AT TIME ZONE 'Asia/Karachi' AS bucket,
                   device_id,
                   AVG(l1_kw)::numeric AS l1_kw,
                   AVG(l2_kw)::numeric AS l2_kw,
                   AVG(l3_kw)::numeric AS l3_kw,
                   COUNT(*)::int AS samples
            FROM jsonb_to_recordset($1::jsonb) AS readings(
              local_time timestamp,
              device_id text,
              u1 numeric,
              u2 numeric,
              u3 numeric,
              i1 numeric,
              i2 numeric,
              i3 numeric,
              l1_kw numeric,
              l2_kw numeric,
              l3_kw numeric
            )
            WHERE local_time <= CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi'
            GROUP BY bucket, device_id
          )
          SELECT bucket,
                 'total_site' AS device_id,
                 ROUND(SUM(l1_kw)::numeric, 2)::float AS l1_kw,
                 ROUND(SUM(l2_kw)::numeric, 2)::float AS l2_kw,
                 ROUND(SUM(l3_kw)::numeric, 2)::float AS l3_kw,
                 ROUND(SUM(l1_kw + l2_kw + l3_kw)::numeric, 2)::float AS total_kw,
                 SUM(samples)::int AS sample_count
          FROM per_inverter_bucket
          GROUP BY bucket
          ORDER BY bucket
        `, [JSON.stringify(readings)]);

        return NextResponse.json({ success: true, data: result.rows });
      }
      if (load || inverterLoad) {
        const first = Date.parse(dateFrom + "T00:00:00Z");
        const last = Date.parse(dateTo + "T00:00:00Z");
        if (!Number.isFinite(first) || !Number.isFinite(last)) {
          return NextResponse.json({ success: false, error: "Invalid date range" }, { status: 400 });
        }
        const stations = [...new Set(searchParams.getAll("stationId").filter(Boolean))];
        const ids = inverterLoad ? [...new Set(inverterScope.filter(Boolean))] : stations;
        if (!ids.length) return NextResponse.json({ success: true, data: [] });
        const readings: { local_time: string; device_id: string; kw: number; estimated?: boolean }[] = [];
        const unavailableInverters = new Set<string>();
        const bypassInverters = inverterLoad ? ids : ids.includes(MENU_KARACHI_STATION) ? MENU_KARACHI_INVERTERS : [];
        const storedCurves = await readInverterCurves(bypassInverters, dateFrom, dateTo, "bypass");
        for (let day = first; day <= last; day += 86400000) {
          const date = new Date(day).toISOString().slice(0, 10);
          for (const id of ids) {
            if (inverterLoad) {
              const samples = await getBypassSamples(id, date, readLiveCurve, storedCurves.get(id + ":" + date));
              for (const [stamp, kw] of samples) {
                readings.push({ local_time: stamp, device_id: id, kw });
              }
              if (!samples.size) unavailableInverters.add(id);
              continue;
            }
            const stored = await getPlantPowerCurve(id, date, false);
            const useBypassEstimate = id === MENU_KARACHI_STATION;
            if (stored.some(point => (point.resolution_minutes ?? 5) > 5)) {
              for (const point of stored) {
                if (point.load_unavailable || point.load_power_kw === 0) continue;
                const stamp = localCurveStamp(date, point.time_str);
                if (stamp) readings.push({local_time: stamp, device_id: id,
                  kw: point.load_power_kw, estimated: useBypassEstimate});
              }
              continue;
            }
            const curve = await readLiveCurve(() => fetchPlantDayCurve(id, date)).catch(error => {
              console.warn("Unable to refresh SolisCloud Total Load:", error.message);
              return null;
            });
            const byMinute = new Map<string, number>();
            for (const point of stored) {
              // The sync also stores zero when SolisCloud supplies no load value.
              if (point.load_from_live || (!useBypassEstimate && !point.load_unavailable && point.load_power_kw !== 0)) {
                const stamp = localCurveStamp(date, point.time_str);
                if (stamp) byMinute.set(stamp.slice(11, 16), point.load_power_kw);
              }
            }
            const series = (useBypassEstimate ? [curve?.totalAndSmartLoadPowerList] : [
              curve?.totalAndSmartLoadPowerList,
              curve?.familyLoadPowerList,
              curve?.bypassLoadPowerList,
            ]).find(values => Array.isArray(values) && values.some(value => value != null && value !== "" && Number.isFinite(Number(value))));
            for (let index = 0; index < (series?.length ?? 0); index++) {
              const value = series[index];
              if (value == null || value === "" || !Number.isFinite(Number(value))) continue;
              const time = curve.timeStr?.[index];
              const epoch = Number(curve.time?.[index]);
              const stamp = localCurveStamp(date, time)
                ?? (Number.isFinite(epoch) && epoch > 0
                  ? new Date((epoch > 1e12 ? epoch : epoch * 1000) + 5 * 3600000).toISOString().slice(0, 19).replace("T", " ")
                  : null);
              const minute = stamp?.startsWith(date) ? stamp.slice(11, 16) : null;
              // Plant Overview already has a reading for this minute. Use SolisCloud to fill gaps.
              if (minute && !byMinute.has(minute)) byMinute.set(minute, Number(value) / 1000);
            }
            for (const [minute, kw] of byMinute) {
              readings.push({ local_time: `${date} ${minute}:00`, device_id: id, kw });
            }
            const slot = (minute: string) => {
              const [hour, min] = minute.split(":").map(Number);
              return hour * 12 + Math.floor(min / 5);
            };
            const recordedSlots = new Set([...byMinute.keys()].map(slot));
            if (useBypassEstimate) {
              const byInverter = [];
              // SolisCloud requests share the same login session.
              for (const inverter of MENU_KARACHI_INVERTERS) {
                const buckets = new Map<number, { sum: number; count: number }>();
                for (const [stamp, kw] of await getBypassSamples(inverter, date, readLiveCurve, storedCurves.get(inverter + ":" + date))) {
                  const index = slot(stamp.slice(11, 16));
                  const bucket = buckets.get(index) ?? { sum: 0, count: 0 };
                  bucket.sum += kw;
                  bucket.count++;
                  buckets.set(index, bucket);
                }
                byInverter.push(buckets);
              }
              const [firstInverter, secondInverter] = byInverter;
              for (const [index, firstReading] of firstInverter) {
                const secondReading = secondInverter.get(index);
                if (!secondReading || recordedSlots.has(index)) continue;
                const stamp = new Date(day + index * 300000).toISOString().slice(0, 19).replace("T", " ");
                if (Date.parse(stamp.replace(" ", "T") + "+05:00") + 600000 > Date.now()) continue;
                const kw = firstReading.sum / firstReading.count + secondReading.sum / secondReading.count;
                readings.push({ local_time: stamp, device_id: id, kw, estimated: true });
              }
              continue;
            }
            for (const point of stored) {
              const stamp = localCurveStamp(date, point.time_str);
              if (!stamp) continue;
              const minute = stamp.slice(11, 16);
              if (recordedSlots.has(slot(minute))) continue;
              const { solar_power_kw: pv, battery_power_kw: battery, grid_power_kw: grid } = point;
              if (pv === 0 && battery === 0 && grid === 0) continue;
              const kw = pv - battery - grid;
              if (kw <= 0) continue;
              readings.push({ local_time: `${date} ${minute}:00`, device_id: id, kw, estimated: true });
            }
          }
        }
        const result = await pool.query(`
          SELECT ${bucket} AT TIME ZONE 'Asia/Karachi' AS bucket, device_id AS ${inverterLoad ? "inverter_sn" : "station_id"},
                 AVG(kw)::float AS avg_load_kw, COUNT(*)::int AS sample_count, COALESCE(estimated, false) AS estimated
          FROM jsonb_to_recordset($1::jsonb) AS readings(local_time timestamp, device_id text, kw numeric, estimated boolean)
          WHERE local_time <= CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi'
          ${inverterLoad ? `AND ${fiveMinuteBucket} + interval '10 minutes' <= CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi'` : ""}
          GROUP BY bucket, device_id, estimated ORDER BY bucket, device_id, estimated
        `, [JSON.stringify(readings)]);
        return NextResponse.json({ success: true, data: result.rows, unavailableInverters: [...unavailableInverters] });
      }
      const input = cell ? `
        SELECT recorded_at AT TIME ZONE 'Asia/Karachi' AS local_time, inverter_sn, battery_sn,
               min_temp_c AS low, NULL::numeric AS typical, max_temp_c AS high, min_temp_location, max_temp_location
        FROM solis_bms_telemetry
        WHERE recorded_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Karachi')
          AND recorded_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
          AND ($4::text IS NULL OR battery_sn = $4)
          AND (min_temp_c IS NOT NULL OR max_temp_c IS NOT NULL)
      ` : `
        SELECT curve_date + time_str::time AS local_time, inverter_sn,
               inverter_temp_c AS low, inverter_temp_c AS typical, inverter_temp_c AS high
        FROM solis_inverter_day_curve
        WHERE curve_date BETWEEN $1::date AND $2::date AND inverter_temp_c IS NOT NULL
      `;
      const args = [dateFrom, dateTo, inverterScope, ...(cell ? [batterySn] : [])];
      const result = await pool.query(`
        WITH readings AS (${input})
        SELECT ${bucket} AT TIME ZONE 'Asia/Karachi' AS bucket, inverter_sn, ${cell ? "battery_sn," : ""}
               ${cell ? `
                 (array_agg(min_temp_location ORDER BY low ASC NULLS LAST, local_time DESC, min_temp_location)
                   FILTER (WHERE low IS NOT NULL))[1] AS min_temp_location,
                 (array_agg(max_temp_location ORDER BY high DESC NULLS LAST, local_time DESC, max_temp_location)
                   FILTER (WHERE high IS NOT NULL))[1] AS max_temp_location,
               ` : ""}
               MIN(low)::float AS min_temp_c, AVG(typical)::float AS avg_temp_c,
               MAX(high)::float AS max_temp_c, COUNT(*)::int AS sample_count
        FROM readings
        WHERE inverter_sn = ANY($3::text[]) AND local_time <= CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi'
        GROUP BY bucket, inverter_sn ${cell ? ", battery_sn" : ""} ORDER BY bucket, inverter_sn
      `, args);
      return NextResponse.json({ success: true, data: result.rows });
    }

    const params: any[] = [];
    const conditions: string[] = ["avg_temp_c IS NOT NULL"];

    if (batterySn && batterySn !== "All" && batterySn !== "all") {
      params.push(batterySn);
      conditions.push(`battery_sn = $${params.length}`);
    } else if (inverterSn && inverterSn !== "All" && inverterSn !== "all") {
      params.push(inverterSn);
      conditions.push(`inverter_sn = $${params.length}`);
    } else if (stationId && stationId !== "All" && stationId !== "all") {
      params.push(stationId);
      conditions.push(`station_id = $${params.length}`);
    }
    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`recorded_at >= $${params.length}::date`);
    }
    if (dateTo) {
      params.push(dateTo);
      conditions.push(`recorded_at < ($${params.length}::date + interval '1 day')`);
    }

    const whereClause = "WHERE " + conditions.join(" AND ");

    let sql: string;

    if (granularity === "daily") {
      sql = `
        SELECT
          date_trunc('day', recorded_at) AS bucket,
          inverter_sn,
          MIN(min_temp_c)::float  AS min_temp_c,
          AVG(avg_temp_c)::float  AS avg_temp_c,
          MAX(max_temp_c)::float  AS max_temp_c,
          COUNT(*)                AS sample_count
        FROM solis_bms_telemetry
        ${whereClause}
        GROUP BY bucket, inverter_sn
        ORDER BY bucket ASC, inverter_sn ASC
      `;
    } else if (granularity === "hourly") {
      sql = `
        SELECT
          date_trunc('hour', recorded_at) AS bucket,
          inverter_sn,
          MIN(min_temp_c)::float  AS min_temp_c,
          AVG(avg_temp_c)::float  AS avg_temp_c,
          MAX(max_temp_c)::float  AS max_temp_c,
          COUNT(*)                AS sample_count
        FROM solis_bms_telemetry
        ${whereClause}
        GROUP BY bucket, inverter_sn
        ORDER BY bucket ASC, inverter_sn ASC
      `;
    } else {
      // Raw 5-minute points
      sql = `
        SELECT
          recorded_at             AS bucket,
          inverter_sn,
          min_temp_c::float       AS min_temp_c,
          avg_temp_c::float       AS avg_temp_c,
          max_temp_c::float       AS max_temp_c,
          min_temp_location,
          max_temp_location,
          soc_percent::float      AS soc_percent
        FROM solis_bms_telemetry
        ${whereClause}
        ORDER BY recorded_at ASC, inverter_sn ASC
        LIMIT 2000
      `;
    }

    const result = await pool.query(sql, params);

    // Coverage stats
    const statsResult = await pool.query(
      `SELECT
        inverter_sn,
        COUNT(*)                        AS total_rows,
        MIN(recorded_at)                AS earliest,
        MAX(recorded_at)                AS latest,
        MIN(min_temp_c)::float          AS overall_min,
        AVG(avg_temp_c)::float          AS overall_avg,
        MAX(max_temp_c)::float          AS overall_max
      FROM solis_bms_telemetry
      ${whereClause}
      GROUP BY inverter_sn`,
      params
    );

    return NextResponse.json({
      success: true,
      stationId,
      inverterSn: inverterSn || "all",
      granularity,
      dateFrom,
      dateTo,
      rowCount: result.rows.length,
      coverage: statsResult.rows,
      data: result.rows,
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });

  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`BMS Temperature History API error: ${message}`);
    return NextResponse.json({ success: false, error: "Unable to load chart history." }, { status: 500 });
  }
}
