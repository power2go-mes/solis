const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const env = {};
for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.local"), "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].replace(/^"|"$/g, "");
}
async function main() {
  const c = new Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const station = "1298491919450797504";
  const date = "2026-12-13";
  const daily = await c.query(`SELECT solar_pv_kwh, house_load_kwh, battery_charge_kwh, battery_discharge_kwh, grid_purchased_kwh, grid_sold_kwh FROM solis_daily_energy WHERE station_id=$1 AND energy_date=$2`, [station, date]);
  const curve = await c.query(`
    SELECT count(*)::int points,
      count(*) FILTER (WHERE solar_power_kw > 0)::int pv_points,
      count(*) FILTER (WHERE load_power_kw > 0)::int load_points,
      round(sum(GREATEST(load_power_kw,0)*5/60)::numeric,2)::float load_kwh,
      round(sum(GREATEST(solar_power_kw,0)*5/60)::numeric,2)::float pv_kwh,
      round(min(load_power_kw)::numeric,2)::float min_load,
      round(max(load_power_kw)::numeric,2)::float max_load,
      round(min(solar_power_kw)::numeric,2)::float min_pv,
      round(max(solar_power_kw)::numeric,2)::float max_pv
    FROM solis_battery_power_curve WHERE station_id=$1 AND curve_date=$2`, [station, date]);
  const raw = await c.query(`SELECT count(*)::int rows, count(*) FILTER (WHERE NULLIF(raw_data->>'totalLoadPower','') IS NOT NULL)::int load_rows FROM solis_telemetry WHERE station_id=$1 AND recorded_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Karachi') AND recorded_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Karachi')`, [station, date]);
  console.log(JSON.stringify({ daily: daily.rows[0] || null, curve: curve.rows[0], raw: raw.rows[0] }, null, 2));
  await c.end();
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
