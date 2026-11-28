import { NextRequest, NextResponse } from "next/server";
import { getPlantPowerCurve, pool } from "@/lib/db";
import { fetchInverterDayCurve, fetchPlantDayCurve } from "@/lib/inverterCurveFetcher";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MENU_KARACHI_STATION = "1298491919450797504";
const MENU_KARACHI_INVERTERS = ["1053050258180057", "1053050258140015"];

async function getBypassSamples(inverter: string, date: string) {
  const curve = await fetchInverterDayCurve(inverter, date).catch(error => {
    console.warn("Unable to refresh inverter bypass load:", error.message);
    return null;
  });
  const samples = new Map<string, number>();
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
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId");
    const inverterSn = searchParams.get("inverterSn");
    const batterySn = searchParams.get("batterySn");
    const dateFrom = searchParams.get("dateFrom"); // ISO date string, e.g. "2026-11-18"
    const dateTo = searchParams.get("dateTo");     // ISO date string, e.g. "2026-11-25"
    const granularity = searchParams.get("granularity") || "5min"; // "5min" | "hourly" | "daily"

    const source = searchParams.get("source");
    if (source === "cell" || source === "inverter" || source === "load" || source === "inverter-load") {
      if (!dateFrom || !dateTo || dateFrom > dateTo) {
        return NextResponse.json({ success: false, error: "Invalid date range" }, { status: 400 });
      }
      const cell = source === "cell";
      const load = source === "load";
      const inverterLoad = source === "inverter-load";
      const inverterScope = searchParams.getAll("sn");
      const fiveMinuteBucket = "date_bin(interval '5 minutes', local_time, timestamp '2000-01-01')";
      const bucket = granularity === "daily" ? "date_trunc('day', local_time)"
        : granularity === "hourly" ? "date_trunc('hour', local_time)"
        : fiveMinuteBucket;
      if (load || inverterLoad) {
        const first = Date.parse(dateFrom + "T00:00:00Z");
        const last = Date.parse(dateTo + "T00:00:00Z");
        if (!Number.isFinite(first) || !Number.isFinite(last)) {
          return NextResponse.json({success: false, error: "Invalid date range"}, {status: 400});
        }
        const stations = [...new Set(searchParams.getAll("stationId").filter(Boolean))];
        const ids = inverterLoad ? [...new Set(inverterScope.filter(Boolean))] : stations;
        if (!ids.length) return NextResponse.json({success: true, data: []});
        const readings: {local_time: string; device_id: string; kw: number; estimated?: boolean}[] = [];
        const unavailableInverters = new Set<string>();
        for (let day = first; day <= last; day += 86400000) {
          const date = new Date(day).toISOString().slice(0, 10);
          for (const id of ids) {
            if (inverterLoad) {
              const samples = await getBypassSamples(id, date);
              for (const [stamp, kw] of samples) {
                readings.push({local_time: stamp, device_id: id, kw});
              }
              if (!samples.size) unavailableInverters.add(id);
              continue;
            }
            const [stored, curve] = await Promise.all([
              getPlantPowerCurve(id, date, false),
              fetchPlantDayCurve(id, date).catch(error => {
                console.warn("Unable to refresh SolisCloud Total Load:", error.message);
                return null;
              }),
            ]);
            const useBypassEstimate = id === MENU_KARACHI_STATION;
            const byMinute = new Map<string, number>();
            for (const point of stored) {
              // The sync also stores zero when SolisCloud supplies no load value.
              if (point.load_from_live || (!useBypassEstimate && !point.load_unavailable && point.load_power_kw !== 0)) {
                byMinute.set(point.time_str.slice(0, 5), point.load_power_kw);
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
              const minute = typeof time === "string" && /^\d{2}:\d{2}/.test(time)
                ? time.slice(0, 5)
                : epoch > 0
                  ? new Date((epoch > 1e12 ? epoch : epoch * 1000) + 5 * 3600000).toISOString().slice(11, 16)
                  : null;
              // Plant Overview already has a reading for this minute. Use SolisCloud to fill gaps.
              if (minute && !byMinute.has(minute)) byMinute.set(minute, Number(value) / 1000);
            }
            for (const [minute, kw] of byMinute) {
              readings.push({local_time: `${date} ${minute}:00`, device_id: id, kw});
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
                const buckets = new Map<number, {sum: number; count: number}>();
                for (const [stamp, kw] of await getBypassSamples(inverter, date)) {
                  const index = slot(stamp.slice(11, 16));
                  const bucket = buckets.get(index) ?? {sum: 0, count: 0};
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
                readings.push({local_time: stamp, device_id: id, kw, estimated: true});
              }
              continue;
            }
            for (const point of stored) {
              const minute = point.time_str.slice(0, 5);
              if (recordedSlots.has(slot(minute))) continue;
              const {solar_power_kw: pv, battery_power_kw: battery, grid_power_kw: grid} = point;
              if (pv === 0 && battery === 0 && grid === 0) continue;
              const kw = pv - battery - grid;
              if (kw <= 0) continue;
              readings.push({local_time: `${date} ${minute}:00`, device_id: id, kw, estimated: true});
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
        return NextResponse.json({success: true, data: result.rows, unavailableInverters: [...unavailableInverters]});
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
      return NextResponse.json({success: true, data: result.rows});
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

  } catch (error: any) {
    console.error("BMS Temperature History API error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
