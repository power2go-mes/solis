import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { normalizeReportNumber } from "@/lib/reportNumberFormat";
import * as XLSX from "xlsx";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const batterySn = searchParams.get("batterySn");
    const hours = parseInt(searchParams.get("hours") || "24", 10);
    const from = searchParams.get("dateFrom");
    const to = searchParams.get("dateTo");
    const valid = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    if ((from !== null || to !== null) && (!valid(from) || !valid(to) || from! > to!)) {
      return NextResponse.json({success: false, error: "Invalid export date range."}, {status: 400});
    }
    if (!Number.isSafeInteger(hours) || hours <= 0) {
      return NextResponse.json({success: false, error: "Invalid export hours."}, {status: 400});
    }

    if (!batterySn) {
      return NextResponse.json({ success: false, error: "batterySn parameter is required" }, { status: 400 });
    }

    // Query BMS telemetry points for this battery
    const bmsRes = await pool.query(`
      SELECT 
        to_char(recorded_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI:SS') AS time_pkt,
        station_id,
        inverter_sn,
        battery_sn,
        soc_percent,
        soh_percent,
        battery_voltage,
        battery_current,
        bms_power_kw,
        avg_temp_c,
        min_temp_c,
        max_temp_c,
        min_temp_location,
        max_temp_location,
        cell_voltage_delta_mv,
        min_cell_voltage,
        max_cell_voltage,
        min_cell_location,
        max_cell_location,
        bms_state,
        bms_alarm,
        failure_info_01,
        failure_info_02,
        loop_cycles
      FROM solis_bms_telemetry
      WHERE battery_sn = $1
        AND recorded_at >= COALESCE($3::date::timestamp AT TIME ZONE 'Asia/Karachi', now() - make_interval(hours => $2))
        AND recorded_at < LEAST(now(), ($4::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
      ORDER BY recorded_at DESC
    `, [batterySn, hours, from, to]);

    // Also get alarms for connected inverter or battery
    const alarmsRes = await pool.query(`
      SELECT 
        alarm_code,
        alarm_msg,
        alarm_level,
        to_char(alarm_begin_time AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI:SS') AS begin_pkt,
        to_char(alarm_end_time AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI:SS') AS end_pkt,
        alarm_duration_str,
        state_str,
        advice
      FROM solis_alarm_logs
      WHERE (device_sn = (SELECT inverter_sn FROM solis_bms_telemetry WHERE battery_sn = $1 LIMIT 1)
         OR concat_ws(' ', alarm_msg, protection_desc) ILIKE '%' || $1 || '%')
        AND alarm_begin_time >= COALESCE($3::date::timestamp AT TIME ZONE 'Asia/Karachi', now() - make_interval(hours => $2))
        AND alarm_begin_time < LEAST(now(), ($4::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
      ORDER BY alarm_begin_time DESC
    `, [batterySn, hours, from, to]);

    const wb = XLSX.utils.book_new();

    // Sheet 1: Telemetry (sampled up to 500 records)
    const telemetryRows = bmsRes.rows.map((r, i) => ({
      "Record #": i + 1,
      "Timestamp (PKT)": r.time_pkt ?? "",
      "Battery Pack S/N": r.battery_sn,
      "Connected Inverter": r.inverter_sn,
      "SOC (%)": r.soc_percent == null ? null : normalizeReportNumber(Number(r.soc_percent)),
      "SOH (%)": r.soh_percent == null ? null : normalizeReportNumber(Number(r.soh_percent)),
      "Pack Voltage (V)": r.battery_voltage == null ? null : normalizeReportNumber(Number(r.battery_voltage)),
      "Current (A)": r.battery_current == null ? null : normalizeReportNumber(Number(r.battery_current)),
      "Power (kW)": r.bms_power_kw == null ? null : normalizeReportNumber(Number(r.bms_power_kw)),
      "Operating State": r.bms_state ?? null,
      "Avg Cell Temp (°C)": r.avg_temp_c == null ? null : normalizeReportNumber(Number(r.avg_temp_c)),
      "Min Cell Temp (°C)": r.min_temp_c == null ? null : normalizeReportNumber(Number(r.min_temp_c)),
      "Max Cell Temp (°C)": r.max_temp_c == null ? null : normalizeReportNumber(Number(r.max_temp_c)),
      "Min Temp Location": r.min_temp_location,
      "Max Temp Location": r.max_temp_location,
      "Cell Voltage Delta (mV)": r.cell_voltage_delta_mv == null ? null : normalizeReportNumber(Number(r.cell_voltage_delta_mv)),
      "Min Cell Voltage (V)": r.min_cell_voltage == null ? null : normalizeReportNumber(Number(r.min_cell_voltage)),
      "Min Cell Location": r.min_cell_location,
      "Max Cell Voltage (V)": r.max_cell_voltage == null ? null : normalizeReportNumber(Number(r.max_cell_voltage)),
      "Max Cell Location": r.max_cell_location,
      "BMS Alarm Code": r.bms_alarm,
      "Cycle Count": r.loop_cycles == null ? null : normalizeReportNumber(Number(r.loop_cycles))
    }));

    const ws1 = XLSX.utils.json_to_sheet(telemetryRows);
    XLSX.utils.book_append_sheet(wb, ws1, "Telemetry_Logs");

    // Sheet 2: Alarms & Alerts
    const alarmRows = alarmsRes.rows.map((r, i) => ({
      "Index": i + 1,
      "Alarm Code": r.alarm_code,
      "Message": r.alarm_msg,
      "Severity Level": r.alarm_level,
      "Start Time (PKT)": r.begin_pkt ?? "",
      "Resolved Time (PKT)": r.end_pkt ?? "",
      "Duration": r.alarm_duration_str,
      "Status": r.state_str,
      "Advice / Treatment": r.advice
    }));

    const ws2 = XLSX.utils.json_to_sheet(alarmRows.length > 0 ? alarmRows : [{
      "Status": "Normal / Clear",
      "Message": "No active or recorded alarms in the selected period for this battery pack."
    }]);
    XLSX.utils.book_append_sheet(wb, ws2, "Alarms_and_Alerts");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(batterySn)}_${from ? `${from}_${to}` : `${hours}h`}_report.xlsx"`,
      },
    });
  } catch (err: any) {
    console.error("Export pack excel failed:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
