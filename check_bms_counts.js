const fs = require('fs');
let dbUrl = '';
fs.readFileSync('.env.local', 'utf8').split('\n').forEach(line => {
  if (line.startsWith('DATABASE_URL=')) dbUrl = line.split('=')[1].trim();
});
if (dbUrl.includes('pooler.supabase.com:5432')) dbUrl = dbUrl.replace('pooler.supabase.com:5432', 'pooler.supabase.com:6543');
const { Pool } = require('pg');
const pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });

async function run() {
  const res = await pool.query(`
    SELECT to_char(recorded_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI:SS') as pkt, soc_percent, bms_power_kw, battery_voltage
    FROM solis_bms_telemetry
    WHERE battery_sn = '1053050258140015BAT01'
    ORDER BY recorded_at DESC
    LIMIT 10
  `);
  console.log('Latest 10 points for 1053050258140015BAT01:');
  console.table(res.rows);
  const countRes = await pool.query(`
    SELECT (recorded_at AT TIME ZONE 'Asia/Karachi')::date as dt, count(*)
    FROM solis_bms_telemetry
    WHERE battery_sn = '1053050258140015BAT01'
    GROUP BY dt
    ORDER BY dt DESC
  `);
  console.table(countRes.rows);
  pool.end();
}
run().catch(console.error);
