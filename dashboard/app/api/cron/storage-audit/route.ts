import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, max: 1 });
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const client = await pool.connect();
  try {
    const db = (await client.query(`SELECT now() audited_at, pg_database_size(current_database()) bytes, pg_size_pretty(pg_database_size(current_database())) size`)).rows[0];
    const tables = (await client.query(`SELECT c.relname table_name, pg_size_pretty(pg_total_relation_size(c.oid)) total_size, pg_size_pretty(pg_indexes_size(c.oid)) index_size, s.n_live_tup, s.n_dead_tup FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid WHERE n.nspname='public' AND c.relkind='r' ORDER BY pg_total_relation_size(c.oid) DESC`)).rows;
    const safety = (await client.query(`SELECT (SELECT count(*)-count(DISTINCT(station_id,recorded_at)) FROM public.solis_telemetry) telemetry_extras, (SELECT count(*)-count(DISTINCT(station_id,inverter_sn,battery_sn,recorded_at)) FROM public.solis_bms_telemetry) bms_natural_key_extras`)).rows[0];
    const bytes = Number(db.bytes); const usage = Number(((bytes/(500*1024*1024))*100).toFixed(1));
    return NextResponse.json({ success: true, audit: { ...db, usage_percent_of_500mb: usage, alert_level: usage >= 90 ? "critical" : usage >= 80 ? "warning" : "normal", tables, duplicate_safety: safety } });
  } finally { client.release(); }
}
