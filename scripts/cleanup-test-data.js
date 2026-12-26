const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const values = {};
for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.local"), "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) values[match[1]] = match[2].replace(/^"|"$/g, "");
}

async function main() {
  const client = new Client({ connectionString: values.TEST_DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query("BEGIN");
    const queries = [
      "DELETE FROM solis_bms_telemetry WHERE station_id NOT LIKE 'TEST-%' OR recorded_at < ((CURRENT_DATE - INTERVAL '19 days')::date::timestamp AT TIME ZONE 'Asia/Karachi')",
      "DELETE FROM solis_battery_power_curve WHERE station_id NOT LIKE 'TEST-%' OR curve_date < CURRENT_DATE - INTERVAL '19 days'",
      "DELETE FROM solis_daily_energy WHERE station_id NOT LIKE 'TEST-%' OR energy_date < CURRENT_DATE - INTERVAL '19 days'",
      "DELETE FROM solis_inverter_day_curve WHERE inverter_sn NOT LIKE 'TEST-%' OR curve_date < CURRENT_DATE - INTERVAL '19 days'",
      "DELETE FROM solis_alarm_logs WHERE station_id NOT LIKE 'TEST-%'",
      "DELETE FROM noc_alarm_settings WHERE station_id NOT LIKE 'TEST-%'",
      "DELETE FROM noc_incidents WHERE station_id NOT LIKE 'TEST-%'",
      "DELETE FROM solis_telemetry WHERE station_id NOT LIKE 'TEST-%'",
      "DELETE FROM solis_telemetry_latest WHERE station_id NOT LIKE 'TEST-%'",
      "DELETE FROM solis_inverter_firmware WHERE inverter_sn NOT LIKE 'TEST-%'",
      "DELETE FROM solis_bms_telemetry a USING solis_bms_telemetry b WHERE a.ctid < b.ctid AND a.station_id=b.station_id AND a.battery_sn=b.battery_sn AND a.recorded_at=b.recorded_at",
      "DELETE FROM solis_battery_power_curve a USING solis_battery_power_curve b WHERE a.ctid < b.ctid AND a.station_id=b.station_id AND a.curve_date=b.curve_date AND a.time_str=b.time_str",
      "DELETE FROM solis_daily_energy a USING solis_daily_energy b WHERE a.ctid < b.ctid AND a.station_id=b.station_id AND a.energy_date=b.energy_date",
      "DELETE FROM solis_inverter_day_curve a USING solis_inverter_day_curve b WHERE a.ctid < b.ctid AND a.inverter_sn=b.inverter_sn AND a.curve_date=b.curve_date AND a.time_str=b.time_str",
    ];
    for (const query of queries) {
      const result = await client.query(query);
      console.log(`Deleted ${result.rowCount} rows`);
    }
    await client.query("COMMIT");
    console.log("Test database cleanup complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
