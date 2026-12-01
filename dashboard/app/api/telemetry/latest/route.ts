import { NextRequest, NextResponse } from "next/server";
import { getLatestTelemetry, pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId") || "1298491919450797504";

    const telemetry = await getLatestTelemetry(stationId);
    if (!telemetry) {
      // If live telemetry is all zeros (e.g. stale/0 detailMix), fall back to latest 5-min curve point
    if (
      Number(telemetry.pv_power_kw || 0) === 0 &&
      Number(telemetry.load_power_kw || 0) === 0 &&
      Number(telemetry.battery_power_kw || 0) === 0 &&
      Number(telemetry.grid_power_kw || 0) === 0
    ) {
      const curveRes = await pool.query(
        `SELECT solar_power_kw, battery_power_kw, grid_power_kw, load_power_kw, battery_soc, battery_state
         FROM solis_battery_power_curve
         WHERE station_id = $1
           AND curve_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi')::date
           AND (solar_power_kw <> 0 OR load_power_kw <> 0 OR battery_power_kw <> 0 OR grid_power_kw <> 0)
         ORDER BY time_str DESC
         LIMIT 1`,
        [stationId]
      ).catch(() => null);
      const latestCurve = curveRes?.rows?.[0];
      if (latestCurve) {
        telemetry.pv_power_kw = Number(latestCurve.solar_power_kw ?? 0);
        telemetry.battery_power_kw = Number(latestCurve.battery_power_kw ?? 0);
        telemetry.grid_power_kw = Number(latestCurve.grid_power_kw ?? 0);
        telemetry.load_power_kw = Number(latestCurve.load_power_kw ?? 0);
        if (latestCurve.battery_soc != null) telemetry.battery_soc = Number(latestCurve.battery_soc);
        if (latestCurve.battery_state) telemetry.battery_state = latestCurve.battery_state;
      }
    }

    return NextResponse.json(
        {
          success: true,
          hasData: false,
          message: "No telemetry records found in Supabase for this plant.",
          telemetry: null,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    // If live telemetry is all zeros (e.g. stale/0 detailMix), fall back to latest 5-min curve point
    if (
      Number(telemetry.pv_power_kw || 0) === 0 &&
      Number(telemetry.load_power_kw || 0) === 0 &&
      Number(telemetry.battery_power_kw || 0) === 0 &&
      Number(telemetry.grid_power_kw || 0) === 0
    ) {
      const curveRes = await pool.query(
        `SELECT solar_power_kw, battery_power_kw, grid_power_kw, load_power_kw, battery_soc, battery_state
         FROM solis_battery_power_curve
         WHERE station_id = $1
           AND curve_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi')::date
           AND (solar_power_kw <> 0 OR load_power_kw <> 0 OR battery_power_kw <> 0 OR grid_power_kw <> 0)
         ORDER BY time_str DESC
         LIMIT 1`,
        [stationId]
      ).catch(() => null);
      const latestCurve = curveRes?.rows?.[0];
      if (latestCurve) {
        telemetry.pv_power_kw = Number(latestCurve.solar_power_kw ?? 0);
        telemetry.battery_power_kw = Number(latestCurve.battery_power_kw ?? 0);
        telemetry.grid_power_kw = Number(latestCurve.grid_power_kw ?? 0);
        telemetry.load_power_kw = Number(latestCurve.load_power_kw ?? 0);
        if (latestCurve.battery_soc != null) telemetry.battery_soc = Number(latestCurve.battery_soc);
        if (latestCurve.battery_state) telemetry.battery_state = latestCurve.battery_state;
      }
    }

    return NextResponse.json(
      {
        success: true,
        hasData: true,
        telemetry,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: any) {
    // If live telemetry is all zeros (e.g. stale/0 detailMix), fall back to latest 5-min curve point
    if (
      Number(telemetry.pv_power_kw || 0) === 0 &&
      Number(telemetry.load_power_kw || 0) === 0 &&
      Number(telemetry.battery_power_kw || 0) === 0 &&
      Number(telemetry.grid_power_kw || 0) === 0
    ) {
      const curveRes = await pool.query(
        `SELECT solar_power_kw, battery_power_kw, grid_power_kw, load_power_kw, battery_soc, battery_state
         FROM solis_battery_power_curve
         WHERE station_id = $1
           AND curve_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi')::date
           AND (solar_power_kw <> 0 OR load_power_kw <> 0 OR battery_power_kw <> 0 OR grid_power_kw <> 0)
         ORDER BY time_str DESC
         LIMIT 1`,
        [stationId]
      ).catch(() => null);
      const latestCurve = curveRes?.rows?.[0];
      if (latestCurve) {
        telemetry.pv_power_kw = Number(latestCurve.solar_power_kw ?? 0);
        telemetry.battery_power_kw = Number(latestCurve.battery_power_kw ?? 0);
        telemetry.grid_power_kw = Number(latestCurve.grid_power_kw ?? 0);
        telemetry.load_power_kw = Number(latestCurve.load_power_kw ?? 0);
        if (latestCurve.battery_soc != null) telemetry.battery_soc = Number(latestCurve.battery_soc);
        if (latestCurve.battery_state) telemetry.battery_state = latestCurve.battery_state;
      }
    }

    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
