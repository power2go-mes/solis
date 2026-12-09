const { Client } = require('pg');

const client = new Client({
  connectionString: 'postgresql://postgres.jimlvgbbgomrhaqrzllx:Abdul1367453390@aws-1-ap-south-1.pooler.supabase.com:5432/postgres',
  ssl: { rejectUnauthorized: false }
});

async function inspectOtherTables() {
  await client.connect();

  console.log('=== solis_bms_telemetry columns & sample ===');
  const bmsCols = await client.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'solis_bms_telemetry';");
  console.log(bmsCols.rows.map(r => r.column_name));
  const bmsSample = await client.query("SELECT * FROM solis_bms_telemetry ORDER BY ctid DESC LIMIT 2;");
  console.log(bmsSample.rows);

  console.log('=== solis_telemetry columns & sample ===');
  const telCols = await client.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'solis_telemetry';");
  console.log(telCols.rows.map(r => r.column_name));
  const telSample = await client.query("SELECT * FROM solis_telemetry ORDER BY ctid DESC LIMIT 2;");
  console.log(telSample.rows);

  await client.end();
}

inspectOtherTables().catch(console.error);
