import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const runtime = "nodejs";

// GET /api/noc/incidents?status=OPEN,ACKNOWLEDGED
export async function GET(req: Request) {
  try {
    // Auto-resolve alarms/incidents for plants offline for more than 24 hours
    await pool.query(`
      UPDATE noc_incidents
      SET status = 'RESOLVED',
          resolved_by = 'System Auto-Cleanup (>24h Offline)',
          resolved_at = NOW(),
          resolution_notes = 'Auto-cleared because plant has been offline for more than 24 hours.',
          updated_at = NOW()
      WHERE status IN ('OPEN', 'ACKNOWLEDGED')
        AND station_id NOT IN (
          SELECT DISTINCT station_id
          FROM solis_battery_power_curve
          WHERE (curve_date + time_str::time) >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi') - INTERVAL '24 hours'
        )
    `).catch(() => null);

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");

    let query = "SELECT i.* FROM noc_incidents i LEFT JOIN noc_alarm_settings s ON s.station_id = i.station_id WHERE i.severity IN ('P0', 'P2') AND COALESCE(s.enabled, FALSE) AND COALESCE(s.in_app_enabled, FALSE) AND (i.category = 'LOW_GENERATION' AND s.alarm_types @> '[\"low_generation\"]'::jsonb OR i.category = 'LOW_CHARGE' AND s.alarm_types @> '[\"low_charge\"]'::jsonb OR i.category = 'LOW_DISCHARGE' AND s.alarm_types @> '[\"low_discharge\"]'::jsonb) ORDER BY i.created_at DESC LIMIT 100";
    let params: any[] = [];

    if (statusParam) {
      const statuses = statusParam.split(",").map(s => s.trim().toUpperCase());
      query = "SELECT i.* FROM noc_incidents i LEFT JOIN noc_alarm_settings s ON s.station_id = i.station_id WHERE i.status = ANY($1) AND i.severity IN ('P0', 'P2') AND COALESCE(s.enabled, FALSE) AND COALESCE(s.in_app_enabled, FALSE) AND (i.category = 'LOW_GENERATION' AND s.alarm_types @> '[\"low_generation\"]'::jsonb OR i.category = 'LOW_CHARGE' AND s.alarm_types @> '[\"low_charge\"]'::jsonb OR i.category = 'LOW_DISCHARGE' AND s.alarm_types @> '[\"low_discharge\"]'::jsonb) ORDER BY i.created_at DESC LIMIT 100";
      params = [statuses];
    }

    const res = await pool.query(query, params);
    return NextResponse.json({ success: true, incidents: res.rows });
  } catch (err: any) {
    console.error("GET /api/noc/incidents error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
