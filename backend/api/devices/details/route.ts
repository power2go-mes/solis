import { NextRequest, NextResponse } from "next/server";
import { pool } from "@backend/lib/db";

const sources = {
  battery: {
    table: "solis_bms_telemetry",
    serial: "battery_sn",
    fields: ["soc_percent", "soh_percent", "battery_voltage", "battery_current",
      "bms_power_kw", "avg_temp_c", "charge_current_limit", "discharge_current_limit",
      "rated_kwh", "min_cell_voltage", "max_cell_voltage", "loop_cycles"],
    specs: ["battery_type", "inverter_sn"],
  },
  inverter: {
    table: "solis_telemetry",
    serial: "inverter_sn",
    fields: ["solar_power_kw", "inverter_pac_output_kw", "inverter_temp_c", "grid_frequency_hz",
      "battery_soc", "battery_power_kw", "pv1_voltage", "pv2_voltage", "pv3_voltage",
      "pv1_current", "pv2_current", "pv3_current", "phase_a_voltage", "phase_b_voltage",
      "phase_c_voltage", "phase_a_current", "phase_b_current", "phase_c_current"],
    specs: ["inverter_model", "inverter_state"],
  },
} as const;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const station = params.get("stationId") || "";
  const serial = params.get("sn") || "";
  const kind = params.get("kind");
  const date = params.get("date") || "";
  if (!/^\d{1,24}$/.test(station) || !/^[\w-]{1,64}$/.test(serial) ||
      (kind !== "battery" && kind !== "inverter") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    return NextResponse.json({ success: false, error: "Invalid device or date." }, { status: 400 });
  }

  const { table, serial: serialColumn, fields, specs } = sources[kind];
  const scope = `station_id = $1 AND ${serialColumn} = $2`;
  try {
    const [latest, history] = await Promise.all([
      pool.query(`SELECT recorded_at, ${[...specs, ...fields].join(", ")}
        FROM ${table} WHERE ${scope}
        ORDER BY recorded_at DESC LIMIT 1`, [station, serial]),
      pool.query(`SELECT to_char(date_trunc('hour', local_time) +
          (extract(minute FROM local_time)::int / 5) * interval '5 minutes', 'HH24:MI') AS time,
          ${fields.map(field => `avg(${field})::float AS ${field}`).join(", ")}
        FROM (
          SELECT recorded_at AT TIME ZONE 'Asia/Karachi' AS local_time, ${fields.join(", ")}
          FROM ${table} WHERE ${scope}
          AND recorded_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Karachi')
          AND recorded_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
        ) readings GROUP BY 1 ORDER BY 1`, [station, serial, date]),
    ]);
    const byTime = new Map<string, Record<string, unknown>>(history.rows.map(row => [row.time, row]));
    if (kind === "inverter") {
      const archived = await pool.query(`
        SELECT to_char(date_trunc('hour', time_str::time) +
          (extract(minute FROM time_str::time)::int / 5) * interval '5 minutes', 'HH24:MI') AS time,
          avg(pac_kw)::float AS inverter_pac_output_kw,
          avg(inverter_temp_c)::float AS inverter_temp_c,
          avg(battery_power_kw)::float AS battery_power_kw,
          avg(battery_soc)::float AS battery_soc
        FROM solis_inverter_day_curve
        WHERE inverter_sn = $1 AND curve_date = $2::date
          AND ($4::boolean OR EXISTS (
            SELECT 1 FROM solis_bms_telemetry
            WHERE station_id = $3 AND inverter_sn = $1
          ))
          AND time_str ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
        GROUP BY 1
      `, [serial, date, station, latest.rows.length > 0]);
      for (const row of archived.rows) {
        const measured = Object.entries(byTime.get(row.time) ?? {}).filter(([, value]) => value != null);
        byTime.set(row.time, { ...row, ...Object.fromEntries(measured) });
      }
    }
    return NextResponse.json({ success: true, latest: latest.rows[0] ?? null, history: [...byTime.values()] });
  } catch (error) {
    console.error("Could not load device details:", error);
    return NextResponse.json({ success: false, error: "Could not load device readings." }, { status: 500 });
  }
}
