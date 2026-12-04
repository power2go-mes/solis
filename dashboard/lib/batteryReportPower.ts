// The BMS feed can report unsigned power. Use the inverter only for direction,
// while retaining each pack's own power magnitude and SOC.
export const directionJoin = `LEFT JOIN LATERAL (
  SELECT AVG(i.battery_power_kw) AS kw
  FROM solis_inverter_day_curve i
  WHERE i.inverter_sn = b.inverter_sn
    AND i.curve_date = (b.recorded_at AT TIME ZONE 'Asia/Karachi')::date
    AND date_bin(interval '5 minutes', i.curve_date + i.time_str::time, timestamp '2000-01-01')
      = date_bin(interval '5 minutes', b.recorded_at AT TIME ZONE 'Asia/Karachi', timestamp '2000-01-01')
) direction ON true`;
export const packPower = `CASE WHEN b.bms_power_kw = 0 THEN 0
  WHEN ABS(direction.kw) > 0.05 THEN ABS(b.bms_power_kw) * SIGN(direction.kw)
  END`;
