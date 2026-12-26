const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const env = {};
for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.local"), "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].replace(/^"|"$/g, "");
}

async function main() {
  const client = new Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query("BEGIN");

    const curve = await client.query(`
      WITH raw AS (
        SELECT station_id,
          (recorded_at AT TIME ZONE 'Asia/Karachi')::date AS curve_date,
          FLOOR(EXTRACT(EPOCH FROM ((recorded_at AT TIME ZONE 'Asia/Karachi')::time)) / 300)::int AS slot,
          AVG(NULLIF(raw_data->>'totalLoadPower', '')::numeric) AS load_kw
        FROM solis_telemetry
        WHERE recorded_at >= ((CURRENT_DATE - INTERVAL '19 days')::date::timestamp AT TIME ZONE 'Asia/Karachi')
          AND NULLIF(raw_data->>'totalLoadPower', '') IS NOT NULL
        GROUP BY station_id, curve_date, slot
      ), updated AS (
        UPDATE solis_battery_power_curve c
        SET load_power_kw = raw.load_kw
        FROM raw
        WHERE c.station_id = raw.station_id
          AND c.curve_date = raw.curve_date
          AND FLOOR(EXTRACT(EPOCH FROM c.time_str::time) / 300)::int = raw.slot
          AND c.curve_date >= CURRENT_DATE - INTERVAL '19 days'
          AND COALESCE(c.load_power_kw, 0) = 0
        RETURNING c.station_id, c.curve_date
      ) SELECT count(*)::int AS rows, count(DISTINCT station_id)::int AS plants FROM updated
    `);

    const daily = await client.query(`
      WITH totals AS (
        SELECT station_id, curve_date, SUM(GREATEST(load_power_kw, 0) * 5 / 60.0) AS load_kwh
        FROM solis_battery_power_curve
        WHERE curve_date >= CURRENT_DATE - INTERVAL '19 days'
        GROUP BY station_id, curve_date
      )
      UPDATE solis_daily_energy d
      SET house_load_kwh = totals.load_kwh,
          self_consumption_kwh = LEAST(totals.load_kwh, COALESCE(d.solar_pv_kwh, 0))
      FROM totals
      WHERE d.station_id = totals.station_id
        AND d.energy_date = totals.curve_date
        AND d.energy_date >= CURRENT_DATE - INTERVAL '19 days'
        AND totals.load_kwh > 0
      RETURNING d.station_id
    `);

    await client.query("COMMIT");
    console.log(`Backfilled ${curve.rows[0].rows} curve rows across ${curve.rows[0].plants} plants.`);
    console.log(`Updated ${daily.rowCount} daily energy rows.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
