"use strict";

/**
 * Short standalone script to sync & verify all plants' daily PV yield
 * from SolisCloud (/api/chart/station/month) against `solis_daily_energy`,
 * updating only rows where values changed.
 *
 * Usage: node sync_daily_yield.js
 */

const https = require("https");
const crypto = require("crypto");
let Pool;
try {
  ({ Pool } = require("pg"));
} catch {
  ({ Pool } = require("./dashboard/node_modules/pg"));
}

const SOLIS_KEY_ID = "2424";
const SOLIS_HMAC_SECRET = "5704383536604a8bb94c83ebc059aa8c";
const TIME_ZONE = 5;
const LANGUAGE = "2";
const SOLIS_VERSION = "5.3.001";

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://postgres.jimlvgbbgomrhaqrzllx:Abdul1367453390@aws-1-ap-south-1.pooler.supabase.com:6543/postgres",
  ssl: { rejectUnauthorized: false },
});

const ACCOUNTS = [
  {
    username: "qasim moosvi",
    password: "POWER2GO",
    plants: [
      { id: "1298491919451014032", name: "Towfiq chinoy" },
      { id: "1298491919450797504", name: "Menu Karachi Office" },
      { id: "1298491919450873747", name: "36 Chenab" },
      { id: "1298491919450958553", name: "OPL Residence" },
      { id: "1298491919450740581", name: "P2G 50KW" },
      { id: "1298491919450840394", name: "P2G 1ST 6kw" },
      { id: "1298491919450851319", name: "P2G 20kw" },
      { id: "1298491919450734544", name: "P2G 15KW" },
    ],
  },
  {
    username: "najeebomar123",
    password: "maxgreen@123",
    plants: [{ id: "1298491919451011621", name: "Najeeb omar" }],
  },
];

const md5Hex = (v) => crypto.createHash("md5").update(v, "utf8").digest("hex");
const md5B64 = (v) => crypto.createHash("md5").update(v, "utf8").digest("base64");

function createClient() {
  let cookie = "";
  let token = "";

  function post(apiPath, body) {
    return new Promise((resolve, reject) => {
      const bodyStr = JSON.stringify(body);
      const date = new Date().toUTCString();
      const md5 = md5B64(bodyStr);
      const sig = crypto
        .createHmac("sha1", SOLIS_HMAC_SECRET)
        .update(`POST\n${md5}\napplication/json\n${date}\n${apiPath.replace(/^\/api/, "")}`, "utf8")
        .digest("base64");
      const headers = {
        "Content-Type": "application/json;charset=UTF-8",
        "Content-MD5": md5,
        Authorization: `WEB ${SOLIS_KEY_ID}:${sig}`,
        Time: date,
        Accept: "application/json",
        Language: LANGUAGE,
        "X-Cloud-Platform": "GLY",
        Version: SOLIS_VERSION,
        Platform: "Web",
        "Content-Length": Buffer.byteLength(bodyStr),
      };
      if (cookie) headers.Cookie = cookie;
      if (token) headers.token = token;

      const req = https.request(
        { hostname: "www.soliscloud.com", port: 443, path: apiPath, method: "POST", headers, timeout: 25000 },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            for (const c of res.headers["set-cookie"] || []) {
              const pair = c.split(";")[0];
              const idx = pair.indexOf("=");
              if (idx < 0) continue;
              const k = pair.slice(0, idx).toLowerCase();
              if (k === "token") {
                token = pair.slice(idx + 1);
                cookie = pair;
              } else if (k === "acw_tc") {
                cookie = cookie ? `${cookie}; ${pair}` : pair;
              }
            }
            try {
              const json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              if (json?.data?.token) token = json.data.token;
              resolve(json);
            } catch {
              reject(new Error(`Non-JSON from ${apiPath}`));
            }
          });
        }
      );
      req.on("error", reject);
      req.write(bodyStr);
      req.end();
    });
  }

  return { post };
}

async function main() {
  const nowPkt = new Date(Date.now() + TIME_ZONE * 3600 * 1000);
  const currMonth = nowPkt.toISOString().slice(0, 7);
  const prev = new Date(nowPkt);
  prev.setUTCMonth(prev.getUTCMonth() - 1);
  const prevMonth = prev.toISOString().slice(0, 7);
  const months = [prevMonth, currMonth];

  let totalUpdated = 0;

  for (const acc of ACCOUNTS) {
    const client = createClient();
    await client.post("/api/user/login2", {
      userInfo: acc.username,
      passWord: md5Hex(acc.password),
      yingZhenType: 1,
      localTime: Date.now(),
      localTimeZone: TIME_ZONE,
      language: LANGUAGE,
    });
    console.log(`Authenticated: ${acc.username}`);

    for (const plant of acc.plants) {
      let plantUpdated = 0;
      for (const month of months) {
        const res = await client.post("/api/chart/station/month", {
          id: plant.id,
          month,
          timeZone: TIME_ZONE,
          money: "PKR",
        });
        const rows = Array.isArray(res?.data) ? res.data : [];
        for (const r of rows) {
          const dateStr = r.dateStr || r.date;
          if (!dateStr) continue;
          const result = await pool.query(
            `INSERT INTO solis_daily_energy
              (station_id, energy_date, solar_pv_kwh, battery_charge_kwh, battery_discharge_kwh, house_load_kwh, grid_sold_kwh, grid_purchased_kwh)
             VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (station_id, energy_date) DO UPDATE SET
               solar_pv_kwh = EXCLUDED.solar_pv_kwh,
               battery_charge_kwh = EXCLUDED.battery_charge_kwh,
               battery_discharge_kwh = EXCLUDED.battery_discharge_kwh,
               house_load_kwh = EXCLUDED.house_load_kwh,
               grid_sold_kwh = EXCLUDED.grid_sold_kwh,
               grid_purchased_kwh = EXCLUDED.grid_purchased_kwh
             WHERE (
               solis_daily_energy.solar_pv_kwh,
               solis_daily_energy.battery_charge_kwh,
               solis_daily_energy.battery_discharge_kwh,
               solis_daily_energy.house_load_kwh,
               solis_daily_energy.grid_sold_kwh,
               solis_daily_energy.grid_purchased_kwh
             ) IS DISTINCT FROM (
               EXCLUDED.solar_pv_kwh,
               EXCLUDED.battery_charge_kwh,
               EXCLUDED.battery_discharge_kwh,
               EXCLUDED.house_load_kwh,
               EXCLUDED.grid_sold_kwh,
               EXCLUDED.grid_purchased_kwh
             )`,
            [
              plant.id,
              dateStr,
              Number(r.pvAndAcCoupledEnergy || r.energy || 0),
              Number(r.batteryChargeEnergy ?? 0),
              Number(r.batteryDischargeEnergy ?? 0),
              Number(r.totalAndSmartLoadEnergy ?? r.homeLoadEnergy ?? 0),
              Number(r.gridSellEnergy ?? 0),
              Number(r.gridPurchasedEnergy ?? 0),
            ]
          );
          plantUpdated += result.rowCount || 0;
        }
      }
      totalUpdated += plantUpdated;
      console.log(`  -> ${plant.name}: ${plantUpdated} changed/new rows updated`);
    }
  }

  console.log(`Done! Total rows inserted/updated: ${totalUpdated}`);
  await pool.end();
}

main().catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
