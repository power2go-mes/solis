import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const testOnly = Boolean(process.env.TEST_DATABASE_URL && process.env.DATABASE_URL === process.env.TEST_DATABASE_URL);
    const inverterFilter = testOnly ? " AND t.station_id LIKE 'TEST-%'" : "";
    const batteryFilter = testOnly ? " AND b.station_id LIKE 'TEST-%'" : "";
    const [inverters, batteries] = await Promise.all([
      pool.query(`SELECT DISTINCT ON (t.inverter_sn) t.inverter_sn, t.station_id, l.station_name, l.installed_capacity_kw, t.inverter_model, t.solar_power_kw, t.solar_yield_today_kwh, t.recorded_at AS updated_at FROM solis_telemetry t LEFT JOIN solis_telemetry_latest l ON l.station_id = t.station_id WHERE t.inverter_sn IS NOT NULL AND t.inverter_sn <> ''${inverterFilter} ORDER BY t.inverter_sn, t.recorded_at DESC`),
      pool.query(`SELECT DISTINCT ON (b.battery_sn) b.battery_sn, b.station_id, l.station_name, b.battery_type, b.rated_kwh, b.soc_percent, b.bms_power_kw, b.battery_voltage, b.avg_temp_c, b.recorded_at FROM solis_bms_telemetry b LEFT JOIN solis_telemetry_latest l ON l.station_id = b.station_id WHERE b.battery_sn IS NOT NULL AND b.battery_sn <> ''${batteryFilter} ORDER BY b.battery_sn, b.recorded_at DESC`),
    ]);
    return NextResponse.json({ success: true, inverters: inverters.rows, batteries: batteries.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("GET /api/devices/fleet failed", error);
    return NextResponse.json({ success: false, error: "Device fleet could not be loaded." }, { status: 500 });
  }
}
