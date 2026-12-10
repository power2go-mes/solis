import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";

export async function GET(request: NextRequest) {
  const serials = [...new Set(request.nextUrl.searchParams.getAll("sn"))];
  if (!serials.length || serials.length > 100) {
    return NextResponse.json({success: false}, {status: 400});
  }

  try {
    const [inverters, batteries] = await Promise.all([
      pool.query(`
        WITH readings AS (
        SELECT DISTINCT ON (inverter_sn) inverter_sn AS sn,
               inverter_pac_output_kw::float AS "powerKw", recorded_at AS "recordedAt",
               inverter_model AS "model", inverter_state AS "state",
               inverter_alarm_state AS "alarmState",
               solar_yield_today_kwh::float AS "dailyYieldKwh",
               COALESCE(raw_data->>'ratedPower', raw_data->>'power', raw_data->>'nominalPower') AS "ratedPowerKw"
        FROM solis_telemetry
        WHERE inverter_sn = ANY($1::text[])
        ORDER BY inverter_sn, recorded_at DESC
        )
        SELECT * FROM readings
        UNION ALL
        SELECT '1053050256160016', solar_power_kw::float, updated_at,
               NULL, NULL, NULL, NULL, NULL
        FROM solis_telemetry_latest
        WHERE station_id = '1298491919450021639'
          AND '1053050256160016' = ANY($1::text[])
          AND NOT EXISTS (SELECT 1 FROM readings WHERE sn = '1053050256160016')
      `, [serials]),
      pool.query(`
        SELECT DISTINCT ON (battery_sn) battery_sn AS sn, bms_power_kw::float AS "powerKw",
               battery_voltage::float AS "voltageV", avg_temp_c::float AS "temperatureC",
               soc_percent::float AS "socPercent", recorded_at AS "recordedAt"
        FROM solis_bms_telemetry
        WHERE battery_sn = ANY($1::text[])
        ORDER BY battery_sn, recorded_at DESC
      `, [serials]),
    ]);
    return NextResponse.json({success: true, inverters: inverters.rows, batteries: batteries.rows}, {
      headers: {"Cache-Control": "no-store"},
    });
  } catch (error) {
    console.error("Device telemetry refresh failed:", error);
    return NextResponse.json({success: false}, {status: 500});
  }
}
