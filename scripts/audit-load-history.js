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
  const stationId = "1298491919450958553";
  const plant = await client.query(`
    SELECT curve_date::text AS date, count(*)::int AS points,
      count(*) FILTER (WHERE solar_power_kw <> 0)::int AS pv,
      count(*) FILTER (WHERE load_power_kw IS NOT NULL AND load_power_kw <> 0)::int AS load,
      count(*) FILTER (WHERE load_power_kw IS NULL)::int AS null_load
    FROM solis_battery_power_curve
    WHERE station_id = $1 AND curve_date >= CURRENT_DATE - INTERVAL '20 days'
    GROUP BY curve_date ORDER BY curve_date
  `, [stationId]);
  const fleet = await client.query(`
    SELECT curve_date::text AS date, count(*)::int AS points,
      count(*) FILTER (WHERE load_power_kw IS NOT NULL AND load_power_kw <> 0)::int AS load
    FROM solis_battery_power_curve
    WHERE curve_date >= CURRENT_DATE - INTERVAL '20 days'
    GROUP BY curve_date ORDER BY curve_date
  `);
  console.log("OPL Residence:");
  console.table(plant.rows);
  console.log("Fleet:");
  console.table(fleet.rows);
  const raw = await client.query(`
    SELECT recorded_at::date::text AS date, count(*)::int AS rows,
      count(*) FILTER (WHERE NULLIF(raw_data->>'totalLoadPower', '') IS NOT NULL)::int AS raw_total_load,
      count(*) FILTER (WHERE COALESCE(load_power_kw, 0) <> 0)::int AS column_load
    FROM solis_telemetry
    WHERE recorded_at >= CURRENT_DATE - INTERVAL '20 days'
    GROUP BY recorded_at::date ORDER BY recorded_at::date
  `);
  console.log("Telemetry load fields:");
  console.table(raw.rows);
  await client.end();
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
