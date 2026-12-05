CREATE INDEX IF NOT EXISTS idx_solis_curve_station_latest
ON public.solis_battery_power_curve (station_id, timestamp_epoch DESC);
