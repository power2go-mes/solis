const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

function envValues() {
  const values = { ...process.env };
  const file = path.join(__dirname, "..", "frontend", ".env.local");
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && values[m[1]] === undefined) values[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
  return values;
}

async function main() {
  const env = envValues();
  const client = new Client({ connectionString: env.DATABASE_URL || env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const queries = {
      database: `SELECT now() audited_at, pg_database_size(current_database()) bytes, pg_size_pretty(pg_database_size(current_database())) size`,
      tables: `SELECT c.relname table_name, pg_size_pretty(pg_total_relation_size(c.oid)) total_size, pg_size_pretty(pg_relation_size(c.oid)) data_size, pg_size_pretty(pg_indexes_size(c.oid)) index_size, s.n_live_tup, s.n_dead_tup FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid WHERE n.nspname='public' AND c.relkind='r' ORDER BY pg_total_relation_size(c.oid) DESC`,
      duplicates: `SELECT (SELECT count(*)-count(DISTINCT(station_id,recorded_at)) FROM public.solis_telemetry) telemetry_extras, (SELECT count(*)-count(DISTINCT(station_id,inverter_sn,battery_sn,recorded_at)) FROM public.solis_bms_telemetry) bms_natural_key_extras`,
      json: `SELECT pg_size_pretty(sum(pg_column_size(raw_data))) telemetry_raw_size, pg_size_pretty((SELECT sum(pg_column_size(raw)) FROM public.solis_bms_telemetry)) bms_raw_size FROM public.solis_telemetry`,
    };
    const result = {};
    for (const [name, sql] of Object.entries(queries)) result[name] = (await client.query(sql)).rows;
    console.log(JSON.stringify(result, null, 2));
  } finally { await client.end(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
