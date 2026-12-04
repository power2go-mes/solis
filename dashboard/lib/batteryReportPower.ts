// The BMS feed can report unsigned power. Use the inverter only for direction,
// while retaining each pack's own power magnitude and SOC.
const fiveMinuteSlot = (timestamp: string) =>
  `date_bin(interval '5 minutes', ${timestamp}, timestamp '2000-01-01')`;

export const inverterDirections = (endDate: "$1" | "$2") => `inverter_directions AS (
  SELECT i.inverter_sn, i.curve_date, ${fiveMinuteSlot("i.curve_date + i.time_str::time")} AS direction_slot,
         AVG(i.battery_power_kw) AS kw
  FROM solis_inverter_day_curve i
  WHERE i.curve_date BETWEEN $1::date AND ${endDate}::date
  GROUP BY i.inverter_sn, i.curve_date, direction_slot
)`;

export const directionJoin = `LEFT JOIN inverter_directions direction
  ON direction.inverter_sn = b.inverter_sn
  AND direction.curve_date = (b.recorded_at AT TIME ZONE 'Asia/Karachi')::date
  AND direction.direction_slot = ${fiveMinuteSlot("b.recorded_at AT TIME ZONE 'Asia/Karachi'")}
  AND b.bms_power_kw <> 0`;
export const packPower = `CASE WHEN b.bms_power_kw = 0 THEN 0
  WHEN ABS(direction.kw) > 0.05 THEN ABS(b.bms_power_kw) * SIGN(direction.kw)
  END`;
