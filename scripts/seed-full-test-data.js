const { Client } = require("pg");
const fs = require("fs");
const path = require("path");

function env() {
  const out = {};
  for (const line of fs.readFileSync(path.join(__dirname, "..", "frontend", ".env.migration"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return out;
}

const dbUrl = env().TEST_DATABASE_URL || env().DATABASE_URL;
if (!dbUrl || !dbUrl.startsWith("postgres")) throw new Error("TEST_DATABASE_URL is required.");
const plantNames = ["Ahmed Khan Residence", "Bilal Trading Company", "Sara Textile Works", "Hamza Industrial Estate", "Ayesha Medical Centre", "Usman Engineering Works", "Mariam Foods Limited", "Danish Motors", "Hira Commercial Plaza", "Zain Farming Estate", "Farhan Steel Works", "Iqra School Campus", "Talha Cold Storage", "Noor Boutique Hotel", "Saad Packaging Plant", "Eman Community Centre", "Rayan Warehouse", "Laiba Furniture Works", "Arham Chemicals", "Anaya Rice Mill", "Hassan Builders", "Maha Shopping Centre", "Huzaifa Dairy Farm", "Alina Ceramic Works", "Rehan Auto Parts", "Mehwish Garments", "Yousuf Paper Mill", "Sana Office Tower", "Abdullah Logistics", "Areeba Hospitality", "Mustafa Plastic Works", "Zoya Supermarket", "Ibrahim Agricultural Estate", "Minal Printing House", "Owais Foundry", "Inaya Residential Park", "Kashif Electronics", "Eshal Event Centre", "Junaid Water Plant", "Aiman Export House", "Waleed Construction", "Maham Wellness Centre", "Noman Industrial Park", "Rimsha Foods", "Sameer Workshop", "Arooba Business Centre", "Shahzaib Solar Estate", "Anum Distribution Hub", "Muneeb Research Campus", "Aiza Manufacturing", "Rayyan Sports Complex"];

function batchInsert(client, table, columns, rows) {
  return (async () => {
    for (let start = 0; start < rows.length; start += 2000) {
      const chunk = rows.slice(start, start + 2000);
      const params = [];
      const values = chunk.map((row, rowIndex) => `(${row.map((value, colIndex) => { params.push(value); return `$${rowIndex * row.length + colIndex + 1}`; }).join(",")})`).join(",");
      await client.query(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${values}`, params);
    }
  })();
}

function pktDate(daysAgo) {
  const d = new Date(Date.now() + 5 * 3600000);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query("BEGIN");
    // This script targets the isolated test database. Remove copied/old rows
    // first so selectors cannot mix production plants with dummy data.
    for (const table of ["noc_incidents", "noc_alarm_settings", "solis_alarm_logs", "solis_bms_telemetry", "solis_inverter_day_curve", "solis_battery_power_curve", "solis_daily_energy", "solis_telemetry", "solis_telemetry_latest", "solis_inverter_firmware"]) {
      const key = table === "solis_inverter_day_curve" || table === "solis_inverter_firmware" ? "inverter_sn" : "station_id";
      await client.query(`DELETE FROM ${table} WHERE ${key} IS NOT NULL AND ${key} NOT LIKE 'TEST-%'`);
      await client.query(`DELETE FROM ${table} WHERE ${key} LIKE 'TEST-%'`);
    }

    const plants = [];
    const daily = [];
    const telemetry = [];
    const latest = [];
    const curves = [];
    const inverterCurves = [];
    const bms = [];
    const firmware = [];
    const alarms = [];
    const settings = [];
    const incidents = [];

    for (let p = 1; p <= 50; p++) {
      const n = String(p).padStart(3, "0");
      const station = `TEST-STATION-${n}`;
      const invCount = 1;
      const batteryCount = 1;
      const capacity = 15 + (p % 8) * 5;
      const invs = Array.from({ length: invCount }, (_, i) => `TEST-INV-${n}-${String(i + 1).padStart(2, "0")}`);
      invs.forEach((inv, i) => firmware.push([inv, plantNames[p - 1], `Test Inverter ${i + 1}`, "TEST-FW-1.0", "TEST-HYBRID", new Date()]));
      for (let day = 0; day < 20; day++) {
        const date = pktDate(day);
        const mode = p % 5 === 0 && day % 7 === 0 ? "generation" : p % 4 === 0 && day % 6 === 0 ? "charge" : p % 6 === 0 && day % 8 === 0 ? "discharge" : "normal";
        const pv = mode === "generation" ? 80 + p : 190 + (p * 3) + (day % 5) * 8;
        const charge = mode === "charge" ? 7 + (p % 4) : 35 + (p % 9);
        const discharge = mode === "discharge" ? 6 + (p % 3) : 28 + (p % 8);
        daily.push([station, date, pv, 120 + p, charge, discharge, 12, 8, 0, 0, 5.1, "PKR", JSON.stringify({ testData: true })]);
        for (let slot = 0; slot < 288; slot++) {
          const hour = Math.floor(slot / 12);
          const minute = (slot % 12) * 5;
          const daylight = hour >= 7 && hour <= 17;
          const solar = daylight ? Math.max(0, Math.sin((hour + minute / 60 - 7) / 10 * Math.PI) * (capacity * 0.8)) : 0;
          const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
          curves.push([station, date, Math.floor(new Date(`${date}T${time}Z`).getTime() / 1000), time, solar * 1000, solar, 0, "Idle", 70, -2, -0.002, Math.max(0, solar + 2), Math.max(0, solar + 2) * 1000]);
          for (const inv of invs) {
            const pac = solar / invs.length;
            inverterCurves.push([inv, date, time, pac, 0, 70, 480, 35, 2,
              Math.max(0, pac * 0.35), 230, 231, 229, 4, 4, 4]);
          }
        }
      }
      const inv = invs[0];
      latest.push([station, plantNames[p - 1], p % 2 ? "Karachi, Pakistan" : "Lahore, Pakistan", capacity, inv, "TEST-HYBRID", `TEST-DATALOGGER-${n}`, `${pktDate(0)}T18:00:00+05:00`, 55 + (p % 40), 98, 0, "Idle", 2 + p % 8, 0, "Import", 2 + p % 5, JSON.stringify({ testData: true }), JSON.stringify({ testData: true })]);
      telemetry.push([new Date(), station, plantNames[p - 1], p % 2 ? "Karachi" : "Lahore", capacity, inv, "TEST-HYBRID", `TEST-DATALOGGER-${n}`, `${pktDate(0)}T18:00:00+05:00`, 55 + (p % 40), 98, 0, "Idle", 480, 0, 0, 25, 24, 26, 2 + p % 8, 0, 2 + p % 5, "Import", 50, 0.99, 35, "LiFePO4", JSON.stringify({ testData: true }), JSON.stringify({ testData: true })]);
      for (let day = 0; day < 30; day++) {
        const bmsDate = pktDate(day);
        // Keep the test database compact: full 5-minute history for the
        // selected/current day, and one representative reading per older day.
        const slots = day === 0 ? 288 : 1;
        for (let slot = 0; slot < slots; slot++) {
          const hour = Math.floor(slot / 12);
          const minute = day === 0 ? (slot % 12) * 5 : 0;
          const recordedAt = new Date(`${bmsDate}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:00`);
          for (let b = 1; b <= batteryCount; b++) {
            const daylight = hour >= 7 && hour <= 17;
            const batteryPower = daylight ? 2.5 : -1.8;
            bms.push([recordedAt, station, inv, `TEST-BAT-${n}-${String(b).padStart(2, "0")}`,
              68 + Math.round(Math.sin(slot / 30) * 4), 98, 0, 480, batteryPower / 480, batteryPower,
              520, 10, 10, 400, 3.25, 3.28, 30, "30↔1", "30↔1",
              25 + Math.round(Math.sin(slot / 24)), 24, 26,
              3, 1, 100, 50, "LiFePO4",
              JSON.stringify({ testData: true }), JSON.stringify([])]);
          }
        }
      }
      settings.push([station, true, 200, 20, 20, false, true, JSON.stringify(p <= 24 ? [p % 3 === 0 ? "low_discharge" : p % 2 === 0 ? "low_charge" : "low_generation"] : [])]);
      if (p <= 24) {
        const type = p % 3 === 0 ? ["LOW_DISCHARGE", "Battery discharge"] : p % 2 === 0 ? ["LOW_CHARGE", "Battery charge"] : ["LOW_GENERATION", "PV generation"];
        incidents.push([station, plantNames[p - 1], p <= 3 ? "P0" : "P2", type[0], `${type[1]} Below Threshold`, `${type[1]} is below the configured test threshold.`, p % 7 === 0 ? "RESOLVED" : "OPEN"]);
      }
      if (p <= 10) alarms.push([station, plantNames[p - 1], `TEST-DEVICE-${n}`, "TEST-001", "Synthetic SolisCloud device alarm", new Date(), "Synthetic test alarm", "1", "Alarm", "Test data"]);
    }

    await batchInsert(client, "solis_telemetry_latest", ["station_id","station_name","location","installed_capacity_kw","inverter_sn","inverter_model","datalogger_sn","data_timestamp","battery_soc","battery_soh","battery_power_kw","battery_direction","solar_power_kw","grid_power_kw","grid_direction","load_power_kw","summary","raw_data"], latest);
    await batchInsert(client, "solis_telemetry", ["recorded_at","station_id","station_name","location","installed_capacity_kw","inverter_sn","inverter_model","datalogger_sn","data_timestamp","battery_soc","battery_soh","battery_power_kw","battery_direction","battery_voltage","battery_current","bms_power_kw","bms_temp","bms_min_temp","bms_max_temp","solar_power_kw","grid_power_kw","load_power_kw","grid_direction","grid_frequency_hz","grid_power_factor","inverter_temp_c","battery_type","raw_data","summary"], telemetry);
    await batchInsert(client, "solis_daily_energy", ["station_id","energy_date","solar_pv_kwh","house_load_kwh","battery_charge_kwh","battery_discharge_kwh","grid_purchased_kwh","grid_sold_kwh","backup_load_kwh","self_consumption_kwh","peak_sun_hours","currency","raw"], daily);
    await batchInsert(client, "solis_battery_power_curve", ["station_id","curve_date","timestamp_epoch","time_str","solar_power_w","solar_power_kw","battery_power_w","battery_state","battery_soc","grid_power_w","grid_power_kw","load_power_kw","load_power_w"], curves);
    await batchInsert(client, "solis_inverter_day_curve", ["inverter_sn","curve_date","time_str","pac_kw","battery_power_kw","battery_soc","battery_voltage","inverter_temp_c","e_today","bypass_load_kw","u_ac1","u_ac2","u_ac3","i_ac1","i_ac2","i_ac3"], inverterCurves);
    await batchInsert(client, "solis_bms_telemetry", ["recorded_at","station_id","inverter_sn","battery_sn","soc_percent","soh_percent","bms_state","battery_voltage","battery_current","bms_power_kw","charging_voltage_target","charge_current_limit","discharge_current_limit","discharge_cutoff_voltage","min_cell_voltage","max_cell_voltage","cell_voltage_delta_mv","min_cell_location","max_cell_location","avg_temp_c","min_temp_c","max_temp_c","module_count","string_count","capacity_ah","rated_kwh","battery_type","raw","decoded_faults"], bms);
    await batchInsert(client, "solis_inverter_firmware", ["inverter_sn","plant_name","inverter_label","firmware_version","model","updated_at"], firmware);
    await batchInsert(client, "noc_alarm_settings", ["station_id","enabled","generation_threshold_kwh","charge_threshold_kwh","discharge_threshold_kwh","email_enabled","in_app_enabled","alarm_types"], settings);
    await batchInsert(client, "noc_incidents", ["station_id","station_name","severity","category","title","description","status"], incidents);
    await batchInsert(client, "solis_alarm_logs", ["station_id","station_name","device_sn","alarm_code","alarm_msg","alarm_begin_time","alarm_begin_time_str","alarm_level","protection_category","protection_desc"], alarms);
    await client.query("COMMIT");
    console.log(`Seeded 50 plants, 1 inverter and 1 battery each, 20 days of history, chart/device data, SolisCloud alarms, and NOC data.`);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { await client.end(); }
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
