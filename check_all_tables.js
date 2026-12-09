const { Client } = require('pg');

const client = new Client({
  connectionString: 'postgresql://postgres.jimlvgbbgomrhaqrzllx:Abdul1367453390@aws-1-ap-south-1.pooler.supabase.com:5432/postgres',
  ssl: { rejectUnauthorized: false }
});

async function checkAllTables() {
  await client.connect();

  const tablesRes = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name;
  `);

  console.log('=== All Public Tables in Supabase ===');
  const results = [];

  for (const row of tablesRes.rows) {
    const t = row.table_name;
    try {
      const countRes = await client.query(`SELECT count(*) FROM "${t}";`);
      const count = countRes.rows[0].count;

      // check if has updated_at or created_at
      const colRes = await client.query(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
          AND column_name IN ('updated_at', 'created_at', 'time', 'timestamp', 'date', 'record_date');
      `, [t]);

      let latestTime = null;
      if (colRes.rows.length > 0) {
        const timeCol = colRes.rows.find(c => c.column_name === 'updated_at')?.column_name
                     || colRes.rows.find(c => c.column_name === 'created_at')?.column_name
                     || colRes.rows[0].column_name;
        const timeRes = await client.query(`SELECT MAX("${timeCol}") as max_time FROM "${t}";`);
        latestTime = timeRes.rows[0].max_time;
      }

      results.push({
        table: t,
        rows: count,
        latest_timestamp: latestTime ? new Date(latestTime).toISOString() : 'no time column'
      });
    } catch (err) {
      results.push({ table: t, rows: 'err', latest_timestamp: err.message });
    }
  }

  console.table(results);
  await client.end();
}

checkAllTables().catch(console.error);
