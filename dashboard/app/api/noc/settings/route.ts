import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

const DEFAULT_TYPES = ["low_generation", "low_charge", "low_discharge"];

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS noc_alarm_settings (
      station_id TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      generation_threshold_kwh NUMERIC(12,2),
      charge_threshold_kwh NUMERIC(12,2),
      discharge_threshold_kwh NUMERIC(12,2),
      email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      alarm_types JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE noc_alarm_settings ADD COLUMN IF NOT EXISTS charge_threshold_kwh NUMERIC(12,2)`);
  await pool.query(`ALTER TABLE noc_alarm_settings ADD COLUMN IF NOT EXISTS discharge_threshold_kwh NUMERIC(12,2)`);
}

export async function GET() {
  try {
    await ensureTable();
    const { rows } = await pool.query(`SELECT station_id, enabled, generation_threshold_kwh, charge_threshold_kwh, discharge_threshold_kwh, email_enabled, in_app_enabled, alarm_types, updated_at FROM noc_alarm_settings`);
    return NextResponse.json({ success: true, settings: rows });
  } catch (error) {
    console.error("GET /api/noc/settings failed", error);
    return NextResponse.json({ success: false, error: "Alarm settings could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const stationId = String(body.stationId || "").trim();
    if (!stationId) return NextResponse.json({ success: false, error: "Plant is required." }, { status: 400 });
    const threshold = body.generationThresholdKwh === "" || body.generationThresholdKwh == null ? null : Number(body.generationThresholdKwh);
    const chargeThreshold = body.chargeThresholdKwh === "" || body.chargeThresholdKwh == null ? null : Number(body.chargeThresholdKwh);
    const dischargeThreshold = body.dischargeThresholdKwh === "" || body.dischargeThresholdKwh == null ? null : Number(body.dischargeThresholdKwh);
    if ([threshold, chargeThreshold, dischargeThreshold].some((value) => value != null && (!Number.isFinite(value) || value < 0))) return NextResponse.json({ success: false, error: "Alarm thresholds must be non-negative numbers." }, { status: 400 });
    const alarmTypes = Array.isArray(body.alarmTypes) ? body.alarmTypes.filter((type: unknown) => DEFAULT_TYPES.includes(String(type))) : DEFAULT_TYPES;
    const { rows } = await pool.query(`
      INSERT INTO noc_alarm_settings (station_id, enabled, generation_threshold_kwh, charge_threshold_kwh, discharge_threshold_kwh, email_enabled, in_app_enabled, alarm_types, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())
      ON CONFLICT (station_id) DO UPDATE SET enabled = EXCLUDED.enabled, generation_threshold_kwh = EXCLUDED.generation_threshold_kwh,
        charge_threshold_kwh = EXCLUDED.charge_threshold_kwh, discharge_threshold_kwh = EXCLUDED.discharge_threshold_kwh,
        email_enabled = EXCLUDED.email_enabled, in_app_enabled = EXCLUDED.in_app_enabled, alarm_types = EXCLUDED.alarm_types, updated_at = NOW()
      RETURNING station_id, enabled, generation_threshold_kwh, charge_threshold_kwh, discharge_threshold_kwh, email_enabled, in_app_enabled, alarm_types, updated_at
    `, [stationId, Boolean(body.enabled), threshold, chargeThreshold, dischargeThreshold, Boolean(body.emailEnabled), Boolean(body.inAppEnabled), JSON.stringify(alarmTypes)]);
    return NextResponse.json({ success: true, setting: rows[0] });
  } catch (error) {
    console.error("PUT /api/noc/settings failed", error);
    return NextResponse.json({ success: false, error: "Alarm settings could not be saved." }, { status: 500 });
  }
}
