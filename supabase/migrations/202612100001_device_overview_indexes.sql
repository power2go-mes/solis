-- Keep the device overview's latest-reading queries index-backed.
CREATE INDEX IF NOT EXISTS solis_telemetry_inverter_latest_idx
  ON public.solis_telemetry (inverter_sn, recorded_at DESC)
  WHERE inverter_sn IS NOT NULL;

CREATE INDEX IF NOT EXISTS solis_bms_telemetry_battery_latest_idx
  ON public.solis_bms_telemetry (battery_sn, recorded_at DESC)
  WHERE battery_sn IS NOT NULL;
