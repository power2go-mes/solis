import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const status = params.get("status") || "All";
  const level = params.get("level") || "All";
  const deviceType = params.get("deviceType") || "All";
  const category = params.get("category") || "All";
  const plant = params.get("plant") || "All";
  const search = (params.get("search") || "").trim();
  const requestedPage = Math.max(1, Math.min(1_000_000, parseInt(params.get("page") || "", 10) || 1));
  const pageSize = Math.max(1, Math.min(100, parseInt(params.get("pageSize") || "", 10) || 50));
  try {
    const { rows: [result] } = await pool.query(`
      WITH classified AS (
        SELECT a.id, a.station_id, a.station_name, a.device_sn, a.alarm_code,
          a.alarm_msg, a.alarm_begin_time, a.alarm_begin_time_str, a.advice, a.alarm_duration_str,
          CASE WHEN a.state::text = '2' OR a.alarm_end_time IS NOT NULL THEN 'Recovered' ELSE 'Active' END AS status,
          CASE WHEN lower(a.alarm_level::text) LIKE '%critical%' OR a.alarm_level::text = '2' THEN 'Critical'
               WHEN lower(a.alarm_level::text) LIKE '%warn%' OR a.alarm_level::text = '1' THEN 'Warning'
               ELSE 'Info' END AS level,
          CASE WHEN a.protection_category ILIKE '%alert%' OR lower(a.alarm_code::text) IN ('107d', '1055')
                 OR a.alarm_msg ILIKE '%battery%' THEN 'Alert' ELSE 'Alarm' END AS category,
          CASE WHEN a.device_sn ~* 'BAT[0-9]+$' THEN 'Battery'
               WHEN EXISTS (SELECT 1 FROM solis_inverter_day_curve i WHERE i.inverter_sn = a.device_sn)
                 OR EXISTS (SELECT 1 FROM solis_telemetry t WHERE t.inverter_sn = a.device_sn) THEN 'Inverter'
               ELSE 'Unknown' END AS device_type
        FROM solis_alarm_logs a
        WHERE ($1 = 'All' OR a.station_id = $1 OR a.station_name = $1)
          AND ($2 = '' OR concat_ws(' ', a.device_sn, a.station_name, a.alarm_msg, a.alarm_code) ILIKE '%' || $2 || '%')
      ), scoped AS (
        SELECT * FROM classified
        WHERE ($3 = 'All' OR status = $3) AND ($4 = 'All' OR lower(level) = lower($4))
          AND ($5 = 'All' OR lower(device_type) = lower($5))
      ), filtered AS (
        SELECT * FROM scoped WHERE $6 = 'All' OR lower(category) = lower($6)
      ), totals AS (
        SELECT count(*)::int AS total FROM filtered
      ), page_info AS (
        SELECT total, least($7::int, greatest(1, (total + $8::int - 1) / $8::int)) AS page FROM totals
      ), page_rows AS (
        SELECT * FROM filtered ORDER BY alarm_begin_time DESC NULLS LAST, id DESC
        LIMIT $8::int OFFSET ((SELECT page FROM page_info) - 1) * $8::int
      )
      SELECT page_info.*,
        (SELECT coalesce(json_agg(page_rows ORDER BY alarm_begin_time DESC NULLS LAST, id DESC), '[]'::json) FROM page_rows) AS records,
        (SELECT json_build_object(
          'all', count(*), 'alarms', count(*) FILTER (WHERE category = 'Alarm'),
          'alerts', count(*) FILTER (WHERE category = 'Alert'),
          'active', count(*) FILTER (WHERE status = 'Active'),
          'recovered', count(*) FILTER (WHERE status = 'Recovered')
        ) FROM scoped) AS counts
      FROM page_info
    `, [plant, search, status, level, deviceType, category, requestedPage, pageSize]);
    const records = result.records.map((row: Record<string, string | null>) => ({
      id: String(row.id), deviceType: row.device_type, level: row.level, status: row.status,
      plantName: row.station_name || "", plantId: row.station_id || "", sn: row.device_sn || "",
      alarmContent: row.alarm_msg || "", alarmCode: row.alarm_code || "",
      suggestedTreatment: row.advice || "", alarmDuration: row.alarm_duration_str || "",
      beginTimeStr: row.alarm_begin_time_str || (row.alarm_begin_time
        ? new Date(row.alarm_begin_time).toLocaleString("en-GB", { timeZone: "Asia/Karachi" }) : ""),
      category: row.category,
    }));
    return NextResponse.json({ success: true, records, total: result.total, page: result.page, counts: result.counts });
  } catch (error) {
    console.error("GET /api/alarms/all failed", error);
    return NextResponse.json({ success: false, error: "Alarm data could not be loaded." }, { status: 500 });
  }
}
