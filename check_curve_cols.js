const fs = require('fs');
let dbUrl = '';
fs.readFileSync('.env.local', 'utf8').split('\n').forEach(line => {
  if (line.startsWith('DATABASE_URL=')) dbUrl = line.split('=')[1].trim();
});
if (dbUrl.includes('pooler.supabase.com:5432')) dbUrl = dbUrl.replace('pooler.supabase.com:5432', 'pooler.supabase.com:6543');
const { Pool } = require('pg');
const pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });

async function check() {
  const r = await pool.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_name = 'solis_battery_power_curve'
  `);
  console.log('Columns in solis_battery_power_curve:');
  console.table(r.rows);
  pool.end();
}
check().catch(console.error);
