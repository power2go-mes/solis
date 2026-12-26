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
  const result = await c.query(`
    WITH dates AS (
      SELECT generate_series(CURRENT_DATE - INTERVAL '19 days', CURRENT_DATE, INTERVAL '1 day')::date AS day
    ), plants AS (
      SELECT station_id, station_name FROM solis_telemetry_latest
    ), curve AS (
      SELECT station_id, curve_date::date AS day, count(*)::int AS points,
        count(*) FILTER (WHERE solar_power_kw > 0)::int AS pv_points,
        count(*) FILTER (WHERE load_power_kw > 0)::int AS load_points,
        count(*) FILTER (WHERE load_power_kw IS NULL)::int AS null_load
      FROM solis_battery_power_curve
      WHERE curve_date >= CURRENT_DATE - INTERVAL '19 days'
      GROUP BY station_id, curve_date
    ), energy AS (
      SELECT station_id, energy_date::date AS day
      FROM solis_daily_energy
      WHERE energy_date >= CURRENT_DATE - INTERVAL '19 days'
      GROUP BY station_id, energy_date
    )
    SELECT p.station_id, p.station_name, d.day::text,
      COALESCE(c.points, 0) AS points,
      GREATEST(0, 288 - COALESCE(c.points, 0)) AS missing_points,
      COALESCE(c.pv_points, 0) AS pv_points,
      COALESCE(c.load_points, 0) AS load_points,
      COALESCE(c.null_load, 0) AS null_load,
      CASE WHEN e.station_id IS NULL THEN 1 ELSE 0 END AS missing_daily_energy
    FROM plants p CROSS JOIN dates d
    LEFT JOIN curve c ON c.station_id = p.station_id AND c.day = d.day
    LEFT JOIN energy e ON e.station_id = p.station_id AND e.day = d.day
    ORDER BY p.station_name, d.day
  `);
  const rows = result.rows.map((r) => ({...r, points: Number(r.points), missing_points: Number(r.missing_points), pv_points: Number(r.pv_points), load_points: Number(r.load_points), null_load: Number(r.null_load), missing_daily_energy: Number(r.missing_daily_energy)}));
  const affected = rows.filter((r) => r.missing_points > 0 || r.null_load > 0 || r.missing_daily_energy);
  const summary = new Map();
  for (const r of affected) {
    const current = summary.get(r.station_id) || {plant: r.station_name, affectedDays: 0, missingPoints: 0, loadGapDays: 0, missingDailyDays: 0};
    current.affectedDays += 1;
    current.missingPoints += r.missing_points;
    if (r.load_points === 0 || r.null_load > 0) current.loadGapDays += 1;
    if (r.missing_daily_energy) current.missingDailyDays += 1;
    summary.set(r.station_id, current);
  }
  console.log(`Audited ${new Set(rows.map(r => r.station_id)).size} plants across 20 dates.`);
  console.log("Affected plant summary:");
  console.table(Array.from(summary.values()));
  console.log("Affected dates:");
  console.table(affected.map(({station_name, day, points, missing_points, pv_points, load_points, null_load, missing_daily_energy}) => ({plant: station_name, day, points, missing_points, pv_points, load_points, null_load, missing_daily_energy})));
  await c.end();
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
