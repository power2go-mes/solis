import { NextRequest, NextResponse } from "next/server";
import { getLatestTelemetry, pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId") || "1298491919450797504";

    const telemetry = await getLatestTelemetry(stationId, searchParams.get("fields") === "dashboard");
    if (!telemetry) {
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

    // Check latest curve point age (15-minute offline threshold)
    const curveRes = await pool
      .query(
        `SELECT curve_date::text AS curve_date_str, time_str, solar_power_kw, battery_power_kw, grid_power_kw, load_power_kw, battery_soc, battery_state
         FROM solis_battery_power_curve
         WHERE station_id = $1
           AND curve_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi')::date
         ORDER BY time_str DESC
         LIMIT 1`,
        [stationId]
      )
      .catch(() => null);

    const latestCurve = curveRes?.rows?.[0];
    const curveEpoch =
      latestCurve?.curve_date_str && latestCurve?.time_str
        ? Date.parse(`${latestCurve.curve_date_str}T${String(latestCurve.time_str).slice(0, 8)}+05:00`)
        : 0;
    const isOffline = !curveEpoch || Date.now() - curveEpoch > 15 * 60 * 1000;

    if (isOffline) {
      telemetry.solar_power_kw = 0;
      telemetry.battery_power_kw = 0;
      telemetry.grid_power_kw = 0;
      telemetry.load_power_kw = 0;
      telemetry.battery_direction = "Idle";
      telemetry.is_stale = true;
      if (telemetry.summary && typeof telemetry.summary === "object") {
        telemetry.summary = {
          ...telemetry.summary,
          solar: { ...(telemetry.summary.solar || {}), activePowerKw: 0 },
          load: { ...(telemetry.summary.load || {}), totalPowerKw: 0 },
          grid: { ...(telemetry.summary.grid || {}), activePowerKw: 0 },
          battery: {
            ...(telemetry.summary.battery || {}),
            powerKw: 0,
            direction: "Idle",
          },
        };
      }
    } else if (
      Number(telemetry.solar_power_kw || 0) === 0 &&
      Number(telemetry.load_power_kw || 0) === 0 &&
      Number(telemetry.battery_power_kw || 0) === 0 &&
      Number(telemetry.grid_power_kw || 0) === 0 &&
      latestCurve
    ) {
      const pv = Number(latestCurve.solar_power_kw ?? 0);
      const bat = Number(latestCurve.battery_power_kw ?? 0);
      const grid = Number(latestCurve.grid_power_kw ?? 0);
      const load = Number(latestCurve.load_power_kw ?? 0);
      const soc = latestCurve.battery_soc != null ? Number(latestCurve.battery_soc) : telemetry.battery_soc;
      const dir = latestCurve.battery_state || (bat > 0.05 ? "Charging" : bat < -0.05 ? "Discharging" : "Idle");

      telemetry.solar_power_kw = pv;
      telemetry.battery_power_kw = bat;
      telemetry.grid_power_kw = grid;
      telemetry.load_power_kw = load;
      telemetry.battery_soc = soc;
      telemetry.battery_direction = dir;

      if (telemetry.summary && typeof telemetry.summary === "object") {
        telemetry.summary = {
          ...telemetry.summary,
          solar: { ...(telemetry.summary.solar || {}), activePowerKw: pv },
          load: { ...(telemetry.summary.load || {}), totalPowerKw: load },
          grid: { ...(telemetry.summary.grid || {}), activePowerKw: grid },
          battery: {
            ...(telemetry.summary.battery || {}),
            powerKw: bat,
            socPercent: soc,
            direction: dir,
          },
        };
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
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
