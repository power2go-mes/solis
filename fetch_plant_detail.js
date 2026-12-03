"use strict";

const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SOLIS_API_BASE = "https://www.soliscloud.com";
const TIME_ZONE = 5;
const LANGUAGE = "2";
const SOLIS_VERSION = "5.3.001";

const USERNAME = process.env.SOLIS_USERNAME || "najeebomar123";
const PASSWORD = process.env.SOLIS_PASSWORD || "maxgreen@123";
const PLANT_ID = process.env.SOLIS_PLANT_ID || "1298491919451011621";

let sessionCookie = "";
let sessionToken = "";
let apiKeyId = "";
let apiSecret = "";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const contents = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const assignment = trimmed.replace(/^export\s+/, "");
    const separator = assignment.indexOf("=");
    if (separator < 1) continue;

    const name = assignment.slice(0, separator).trim();
    let value = assignment.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    if (process.env[name] === undefined) process.env[name] = value;
  }
}

loadEnvFile(path.join(__dirname, ".env"));
loadEnvFile(path.join(__dirname, "dashboard", ".env"));
loadEnvFile(path.join(__dirname, "dashboard", ".env.local"));

function getFromCollector(varName) {
  const collectorPath = path.join(__dirname, "solis_collector_standalone.js");
  if (!fs.existsSync(collectorPath)) return "";
  const source = fs.readFileSync(collectorPath, "utf8");
  const match = source.match(new RegExp(`\\bconst\\s+${varName}\\s*=\\s*(["'])(.*?)\\1`));
  return match ? match[2] : "";
}

function getApiKeyId() {
  return process.env.SOLIS_KEY_ID?.trim() || getFromCollector("SOLIS_KEY_ID");
}

function getApiSecret() {
  return process.env.SOLIS_HMAC_SECRET?.trim() || getFromCollector("SOLIS_HMAC_SECRET") || "68a2585113334900a08d07c5385e6a7c";
}

function getTodayDateStr() {
  return new Date(Date.now() + TIME_ZONE * 3600 * 1000).toISOString().slice(0, 10);
}

function getTodayMonthStr() {
  return getTodayDateStr().slice(0, 7);
}

function md5Hex(value) {
  return crypto.createHash("md5").update(value, "utf8").digest("hex");
}

function md5Base64(value) {
  return crypto.createHash("md5").update(value, "utf8").digest("base64");
}

function findSessionToken(value) {
  if (!value || typeof value !== "object") return "";
  const tokenKeys = new Set(["token", "accesstoken", "sessiontoken", "logintoken"]);
  for (const [key, item] of Object.entries(value)) {
    if (tokenKeys.has(key.toLowerCase().replace(/[_-]/g, "")) && typeof item === "string" && item) {
      return item;
    }
  }
  for (const item of Object.values(value)) {
    const token = findSessionToken(item);
    if (token) return token;
  }
  return "";
}

function postRequest(apiPath, body) {
  return new Promise((resolve, reject) => {
    const bodyString = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = md5Base64(bodyString);
    const signPath = apiPath.replace(/^\/api/, "");
    const signString = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
    const signature = crypto.createHmac("sha1", apiSecret).update(signString, "utf8").digest("base64");
    const headers = {
      "Content-Type": "application/json;charset=UTF-8",
      "Content-MD5": contentMd5,
      Authorization: `WEB ${apiKeyId}:${signature}`,
      Time: date,
      Accept: "application/json, text/plain, */*",
      Language: LANGUAGE,
      "X-Cloud-Platform": "GLY",
      Version: SOLIS_VERSION,
      Platform: "Web",
      "Content-Length": Buffer.byteLength(bodyString),
    };

    if (sessionCookie) headers.Cookie = sessionCookie;
    if (sessionToken) headers.token = sessionToken;

    const url = new URL(SOLIS_API_BASE + apiPath);
    const request = https.request({
      hostname: url.hostname,
      port: 443,
      path: apiPath,
      method: "POST",
      headers,
      timeout: 25000,
    }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        const cookies = response.headers["set-cookie"] || [];
        for (const cookie of cookies) {
          const pair = cookie.split(";")[0];
          const separator = pair.indexOf("=");
          if (separator < 0) continue;
          const name = pair.slice(0, separator).toLowerCase();
          if (name === "token") {
            sessionToken = pair.slice(separator + 1);
            sessionCookie = pair;
          } else if (name === "acw_tc") {
            sessionCookie = sessionCookie
              ? `${sessionCookie}; ${pair}`
              : pair;
          }
        }

        const rawBody = Buffer.concat(chunks).toString("utf8");
        try {
          const json = JSON.parse(rawBody);
          const responseToken = findSessionToken(json) || response.headers.token || "";
          if (responseToken) sessionToken = responseToken;
          resolve({ status: response.statusCode || 0, json });
        } catch {
          reject(new Error(`${apiPath} returned non-JSON data (HTTP ${response.statusCode || "unknown"}).`));
        }
      });
    });

    request.on("error", reject);
    request.on("timeout", () => request.destroy(new Error(`${apiPath} request timed out.`)));
    request.write(bodyString);
    request.end();
  });
}

function getResponseData(apiPath, response) {
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`${apiPath} returned HTTP ${response.status}.`);
  }
  if (response.json?.success === false) {
    throw new Error(`${apiPath} failed: ${response.json.msg || response.json.message || "SolisCloud reported failure."}`);
  }
  return response.json?.data ?? null;
}

async function fetchOptional(label, apiPath, body, errors) {
  try {
    const response = await postRequest(apiPath, body);
    return getResponseData(apiPath, response);
  } catch (error) {
    errors[label] = error.message;
    console.error(`[Fetch] ${label} failed: ${error.message}`);
    return null;
  }
}

function buildCurvePoints(dayData) {
  if (!dayData || !Array.isArray(dayData.time)) return [];

  const timeStr = Array.isArray(dayData.timeStr) ? dayData.timeStr : [];
  const solar = dayData.pvAndAcCoupledPowerList || dayData.powerList || [];
  const battery = dayData.batteryPower || [];
  const grid = dayData.psum || dayData.gridPowerList || [];
  const load = dayData.totalAndSmartLoadPowerList?.length
    ? dayData.totalAndSmartLoadPowerList
    : dayData.familyLoadPowerList?.length
      ? dayData.familyLoadPowerList
      : dayData.bypassLoadPowerList || [];
  const soc = dayData.batteryCapacitySocList || [];

  return dayData.time.map((rawEpoch, index) => {
    let epoch = Number(rawEpoch);
    if (epoch > 1000000000000) epoch = Math.floor(epoch / 1000);
    let time = timeStr[index] || null;
    if (!time && epoch) time = new Date((epoch + TIME_ZONE * 3600) * 1000).toISOString().slice(11, 19);
    if (time && time.length === 5) time += ":00";
    return {
      timestampEpoch: Number.isFinite(epoch) ? epoch : null,
      time,
      solarPowerW: solar[index] ?? null,
      batteryPowerW: battery[index] ?? null,
      gridPowerW: grid[index] ?? null,
      loadPowerW: load[index] ?? null,
      batterySoc: soc[index] ?? null,
    };
  });
}

async function main() {
  console.log(`SolisCloud plant data collector for Plant ${PLANT_ID} (read-only; no database writes).`);
  apiKeyId = getApiKeyId();
  apiSecret = getApiSecret();
  if (!apiKeyId) throw new Error("SOLIS_KEY_ID is required.");

  const loginResponse = await postRequest("/api/user/login2", {
    userInfo: USERNAME,
    passWord: md5Hex(PASSWORD),
    yingZhenType: 1,
    localTime: Date.now(),
    localTimeZone: TIME_ZONE,
    language: LANGUAGE,
  });
  const loginData = getResponseData("/api/user/login2", loginResponse);
  if (!loginData && !loginResponse.json?.success) {
    throw new Error(`Solis login failed: ${loginResponse.json?.msg || loginResponse.json?.message || "Authentication failed."}`);
  }
  if (!sessionToken) {
    throw new Error("Solis login succeeded but returned no session token; data requests cannot be authenticated.");
  }
  console.log("Authenticated with SolisCloud.");

  const date = getTodayDateStr();
  const errors = {};
  const commonBody = { id: PLANT_ID, localTime: Date.now(), localTimeZone: TIME_ZONE, language: LANGUAGE };
  const liveResponse = await fetchOptional("live snapshot", "/api/station/detailMix", commonBody, errors);
  const curveResponse = await fetchOptional("today curve", "/api/chart/station/day/v2", {
    id: PLANT_ID,
    time: date,
    timeZone: TIME_ZONE,
  }, errors);
  const monthResponse = await fetchOptional("monthly energy", "/api/chart/station/month", {
    id: PLANT_ID,
    month: getTodayMonthStr(),
    timeZone: TIME_ZONE,
    money: "PKR",
  }, errors);
  const alarmResponse = await fetchOptional("alarms", "/api/alarm/list", {
    pageNo: 1,
    pageSize: 100,
    stationId: PLANT_ID,
  }, errors);

  const monthRows = Array.isArray(monthResponse) ? monthResponse : [];
  const todayEnergy = monthRows.find(row => (row.dateStr || row.date) === date) || null;
  const alarmRecords = alarmResponse?.page?.records ?? null;
  const result = {
    plantId: PLANT_ID,
    localDate: date,
    timeZone: "UTC+05:00",
    collectedAt: new Date().toISOString(),
    liveSnapshot: liveResponse,
    todayCurve: {
      pointCount: buildCurvePoints(curveResponse).length,
      points: buildCurvePoints(curveResponse),
    },
    todayEnergy,
    alarms: alarmRecords,
    errors,
  };

  const outFile = path.join(__dirname, `plant_${PLANT_ID}_data.json`);
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
  console.log(`\nSaved JSON to: ${outFile}`);
  if (Object.keys(errors).length) process.exitCode = 1;
}

main().catch(error => {
  console.error(`Fatal error: ${error.message}`);
  process.exitCode = 1;
});
