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

    let query = "SELECT * FROM noc_incidents WHERE severity IN ('P0', 'P2') ORDER BY created_at DESC LIMIT 100";
    let params: any[] = [];

    if (statusParam) {
      const statuses = statusParam.split(",").map(s => s.trim().toUpperCase());
      query = "SELECT * FROM noc_incidents WHERE status = ANY($1) AND severity IN ('P0', 'P2') ORDER BY created_at DESC LIMIT 100";
      params = [statuses];
    }

    const res = await pool.query(query, params);
    return NextResponse.json({ success: true, incidents: res.rows });
  } catch (err: any) {
    console.error("GET /api/noc/incidents error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
