-- Install after reviewing the retention policy. The first scheduled run compacts existing curves.
ALTER TABLE public.solis_battery_power_curve
  ADD COLUMN resolution_minutes smallint NOT NULL DEFAULT 5,
  ADD COLUMN sample_count bigint NOT NULL DEFAULT 1;

ALTER TABLE public.solis_inverter_day_curve
  ADD COLUMN resolution_minutes smallint NOT NULL DEFAULT 5,
  ADD COLUMN sample_count bigint NOT NULL DEFAULT 1;

-- Old collectors resend full-resolution data. Once retention is installed, accept
-- detailed writes only for the current and previous Karachi calendar days.
CREATE FUNCTION public.enforce_curve_retention()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.resolution_minutes = 5
     AND NEW.curve_date < (now() AT TIME ZONE 'Asia/Karachi')::date - 1 THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enforce_curve_retention BEFORE INSERT OR UPDATE ON public.solis_battery_power_curve
FOR EACH ROW EXECUTE FUNCTION public.enforce_curve_retention();

CREATE TRIGGER enforce_curve_retention BEFORE INSERT OR UPDATE ON public.solis_inverter_day_curve
FOR EACH ROW EXECUTE FUNCTION public.enforce_curve_retention();

CREATE FUNCTION public.compact_power_curves()
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Karachi')::date;
BEGIN
  -- Prevent a concurrent writer from changing the rows between aggregation and deletion.
  LOCK TABLE public.solis_battery_power_curve, public.solis_inverter_day_curve IN SHARE ROW EXCLUSIVE MODE;
  CREATE TEMP TABLE compact_station_id ON COMMIT DROP AS
  WITH candidates AS (
    SELECT *, CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END AS target_resolution,
           CASE WHEN curve_date < today - 30 THEN time '00:00'
                ELSE date_trunc('hour', curve_date + time_str::time)::time END AS bucket
    FROM public.solis_battery_power_curve
    WHERE curve_date < today - 1
      AND resolution_minutes < CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END
  )
  SELECT station_id,
         curve_date,
         to_char(curve_date + bucket, 'HH24:MI:SS') AS time_str,
         target_resolution AS resolution_minutes,
         sum(sample_count) AS sample_count,
         extract(epoch FROM ((curve_date + bucket) AT TIME ZONE 'Asia/Karachi'))::bigint AS timestamp_epoch,
         (array_agg(battery_state ORDER BY time_str DESC))[1] AS battery_state,
         sum(battery_power_w::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_power_w IS NOT NULL), 0) AS battery_power_w,
         sum(battery_power_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_power_kw IS NOT NULL), 0) AS battery_power_kw,
         sum(battery_soc::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_soc IS NOT NULL), 0) AS battery_soc,
         sum(solar_power_w::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE solar_power_w IS NOT NULL), 0) AS solar_power_w,
         sum(solar_power_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE solar_power_kw IS NOT NULL), 0) AS solar_power_kw,
         sum(grid_power_w::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE grid_power_w IS NOT NULL), 0) AS grid_power_w,
         sum(grid_power_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE grid_power_kw IS NOT NULL), 0) AS grid_power_kw,
         sum(load_power_w::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE load_power_w IS NOT NULL), 0) AS load_power_w,
         sum(load_power_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE load_power_kw IS NOT NULL), 0) AS load_power_kw
  FROM candidates
  GROUP BY station_id, curve_date, bucket, target_resolution;

  DELETE FROM public.solis_battery_power_curve
  WHERE curve_date < today - 1
    AND resolution_minutes < CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END;

  INSERT INTO public.solis_battery_power_curve (station_id, curve_date, time_str, resolution_minutes, sample_count, timestamp_epoch, battery_state, battery_power_w, battery_power_kw, battery_soc, solar_power_w, solar_power_kw, grid_power_w, grid_power_kw, load_power_w, load_power_kw)
  SELECT station_id, curve_date, time_str, resolution_minutes, sample_count, timestamp_epoch, battery_state, battery_power_w, battery_power_kw, battery_soc, solar_power_w, solar_power_kw, grid_power_w, grid_power_kw, load_power_w, load_power_kw FROM compact_station_id;

  CREATE TEMP TABLE compact_inverter_sn ON COMMIT DROP AS
  WITH candidates AS (
    SELECT *, CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END AS target_resolution,
           CASE WHEN curve_date < today - 30 THEN time '00:00'
                ELSE date_trunc('hour', curve_date + time_str::time)::time END AS bucket
    FROM public.solis_inverter_day_curve
    WHERE curve_date < today - 1
      AND resolution_minutes < CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END
  )
  SELECT inverter_sn,
         curve_date,
         to_char(curve_date + bucket, 'HH24:MI:SS') AS time_str,
         target_resolution AS resolution_minutes,
         sum(sample_count) AS sample_count,
         max(e_today) AS e_today,
         sum(pac_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE pac_kw IS NOT NULL), 0) AS pac_kw,
         sum(battery_power_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_power_kw IS NOT NULL), 0) AS battery_power_kw,
         sum(battery_soc::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_soc IS NOT NULL), 0) AS battery_soc,
         sum(battery_voltage::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE battery_voltage IS NOT NULL), 0) AS battery_voltage,
         sum(inverter_temp_c::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE inverter_temp_c IS NOT NULL), 0) AS inverter_temp_c,
         sum(bypass_load_kw::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE bypass_load_kw IS NOT NULL), 0) AS bypass_load_kw,
         sum(u_ac1::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE u_ac1 IS NOT NULL), 0) AS u_ac1,
         sum(u_ac2::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE u_ac2 IS NOT NULL), 0) AS u_ac2,
         sum(u_ac3::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE u_ac3 IS NOT NULL), 0) AS u_ac3,
         sum(i_ac1::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE i_ac1 IS NOT NULL), 0) AS i_ac1,
         sum(i_ac2::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE i_ac2 IS NOT NULL), 0) AS i_ac2,
         sum(i_ac3::numeric * sample_count) / nullif(sum(sample_count) FILTER (WHERE i_ac3 IS NOT NULL), 0) AS i_ac3
  FROM candidates
  GROUP BY inverter_sn, curve_date, bucket, target_resolution;

  DELETE FROM public.solis_inverter_day_curve
  WHERE curve_date < today - 1
    AND resolution_minutes < CASE WHEN curve_date < today - 30 THEN 1440 ELSE 60 END;

  INSERT INTO public.solis_inverter_day_curve (inverter_sn, curve_date, time_str, resolution_minutes, sample_count, e_today, pac_kw, battery_power_kw, battery_soc, battery_voltage, inverter_temp_c, bypass_load_kw, u_ac1, u_ac2, u_ac3, i_ac1, i_ac2, i_ac3)
  SELECT inverter_sn, curve_date, time_str, resolution_minutes, sample_count, e_today, pac_kw, battery_power_kw, battery_soc, battery_voltage, inverter_temp_c, bypass_load_kw, u_ac1, u_ac2, u_ac3, i_ac1, i_ac2, i_ac3 FROM compact_inverter_sn;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compact_power_curves() FROM PUBLIC;

-- 00:20 Karachi time. Supabase pg_cron schedules are in UTC by default.
SELECT cron.schedule('compact-power-curves', '20 19 * * *', 'SELECT public.compact_power_curves()');
