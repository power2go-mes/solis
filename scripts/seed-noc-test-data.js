const { Client } = require("pg");
const fs = require("fs");

function loadEnv() {
  const envPath = require("path").join(__dirname, "..", "frontend", ".env.local");
  const env = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^"|"$/g, "");
  }
  return env;
}

const env = loadEnv();
const databaseUrl = env.TEST_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl || !databaseUrl.startsWith("postgres")) {
  throw new Error("TEST_DATABASE_URL must point to the test PostgreSQL database.");
}

const names = [
  "Ahmed Khan Residence", "Bilal Trading Company", "Sara Textile Works", "Hamza Industrial Estate",
  "Ayesha Medical Centre", "Usman Engineering Works", "Mariam Foods Limited", "Danish Motors",
  "Hira Commercial Plaza", "Zain Farming Estate", "Farhan Steel Works", "Iqra School Campus",
  "Talha Cold Storage", "Noor Boutique Hotel", "Saad Packaging Plant", "Eman Community Centre",
  "Rayan Warehouse", "Laiba Furniture Works", "Arham Chemicals", "Anaya Rice Mill",
  "Hassan Builders", "Maha Shopping Centre", "Huzaifa Dairy Farm", "Alina Ceramic Works",
  "Rehan Auto Parts", "Mehwish Garments", "Yousuf Paper Mill", "Sana Office Tower",
  "Abdullah Logistics", "Areeba Hospitality", "Mustafa Plastic Works", "Zoya Supermarket",
  "Ibrahim Agricultural Estate", "Minal Printing House", "Owais Foundry", "Inaya Residential Park",
  "Kashif Electronics", "Eshal Event Centre", "Junaid Water Plant", "Aiman Export House",
  "Waleed Construction", "Maham Wellness Centre", "Noman Industrial Park", "Rimsha Foods",
  "Sameer Workshop", "Arooba Business Centre", "Shahzaib Solar Estate", "Anum Distribution Hub",
  "Muneeb Research Campus", "Aiza Manufacturing", "Rayyan Sports Complex",
];

const yesterday = new Date(Date.now() + 5 * 60 * 60 * 1000);
yesterday.setUTCDate(yesterday.getUTCDate() - 1);
const dateKey = yesterday.toISOString().slice(0, 10);

async function main() {
  const client = new Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM noc_incidents WHERE station_id LIKE 'TEST-STATION-%'");
    await client.query("DELETE FROM noc_alarm_settings WHERE station_id LIKE 'TEST-STATION-%'");
    await client.query("DELETE FROM solis_daily_energy WHERE station_id LIKE 'TEST-STATION-%'");
    await client.query("DELETE FROM solis_telemetry_latest WHERE station_id LIKE 'TEST-STATION-%'");

    for (let index = 1; index <= 50; index += 1) {
      const number = String(index).padStart(3, "0");
      const stationId = `TEST-STATION-${number}`;
      const plantName = names[index - 1];
      const inverterSn = `TEST-INV-${number}-01`;
      const capacity = 15 + (index % 8) * 5;
      const hasAlarm = index <= 24;
      const alarmType = index % 3 === 0 ? "low_discharge" : index % 2 === 0 ? "low_charge" : "low_generation";
      const generation = alarmType === "low_generation" ? 85 : 260 + index;
      const charge = alarmType === "low_charge" ? 8 : 42 + index;
      const discharge = alarmType === "low_discharge" ? 6 : 35 + index;
      const types = hasAlarm ? [alarmType] : [];

      await client.query(`
        INSERT INTO solis_telemetry_latest
          (station_id, station_name, location, installed_capacity_kw, inverter_sn,
           inverter_model, datalogger_sn, data_timestamp, battery_soc, battery_soh,
           battery_power_kw, battery_direction, solar_power_kw, grid_power_kw,
           grid_direction, load_power_kw, summary, raw_data, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,98,0,'Idle',$10,0,'Import',$11,$12,$13,NOW())
      `, [stationId, plantName, index % 2 ? "Karachi, Pakistan" : "Lahore, Pakistan", capacity,
        inverterSn, "TEST-HYBRID-INVERTER", `TEST-DATALOGGER-${number}`, `${dateKey}T18:00:00+05:00`,
        Math.min(95, 55 + index % 40), Math.max(0, generation / 10), 2 + (index % 6),
        JSON.stringify({ solar: { activePowerKw: generation / 10 }, battery: { socPercent: 70 }, testData: true }),
        JSON.stringify({ testData: true, stationId })]);

      await client.query(`
        INSERT INTO solis_daily_energy
          (station_id, energy_date, solar_pv_kwh, house_load_kwh, battery_charge_kwh,
           battery_discharge_kwh, grid_purchased_kwh, grid_sold_kwh, backup_load_kwh,
           self_consumption_kwh, peak_sun_hours, currency, raw)
        VALUES ($1,$2,$3,$4,$5,$6,12,4,0,0,5.2,'PKR',$7)
      `, [stationId, dateKey, generation, 180 + index, charge, discharge, JSON.stringify({ testData: true })]);

      await client.query(`
        INSERT INTO noc_alarm_settings
          (station_id, enabled, generation_threshold_kwh, charge_threshold_kwh,
           discharge_threshold_kwh, email_enabled, in_app_enabled, alarm_types)
        VALUES ($1,$2,200,20,20,$3,$4,$5::jsonb)
      `, [stationId, hasAlarm, false, hasAlarm, JSON.stringify(types)]);

      if (hasAlarm) {
        const labels = { low_generation: "PV generation", low_charge: "Battery charge", low_discharge: "Battery discharge" };
        const values = { low_generation: generation, low_charge: charge, low_discharge: discharge };
        const category = alarmType === "low_generation" ? "LOW_GENERATION" : alarmType === "low_charge" ? "LOW_CHARGE" : "LOW_DISCHARGE";
        await client.query(`
          INSERT INTO noc_incidents
            (station_id, station_name, severity, category, title, description, status, created_at, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())
        `, [stationId, plantName, index <= 3 ? "P0" : "P2", category,
          `${labels[alarmType]} Below Threshold`,
          `${labels[alarmType]} was ${values[alarmType].toFixed(1)} kWh, below the configured test threshold.`,
          index % 7 === 0 ? "RESOLVED" : "OPEN"]);
      }
    }

    await client.query("COMMIT");
    console.log(`Seeded 50 test plants with daily energy, settings, and NOC incidents for ${dateKey}.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
