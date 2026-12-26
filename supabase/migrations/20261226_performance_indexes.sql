-- Performance indexes for high-frequency telemetry, latest-state, and daily-energy queries.
-- Safe for production: uses CONCURRENTLY + IF NOT EXISTS so reads/writes are not locked.
-- Note: Run each statement outside a transaction block in the Supabase SQL Editor.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_solis_bms_telemetry_station_recorded_at
  ON public.solis_bms_telemetry (station_id, recorded_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_solis_telemetry_latest_station_updated_at
  ON public.solis_telemetry_latest (station_id, updated_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_solis_daily_energy_station_energy_date
  ON public.solis_daily_energy (station_id, energy_date DESC);
