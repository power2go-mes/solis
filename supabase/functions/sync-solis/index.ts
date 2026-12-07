// Follow this setup guide to integrate the Deno language server with your editor:
// https://deno.land/manual/getting_started/setup_your_environment
// This enables autocomplete, go to definition, etc.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { crypto } from "https://deno.land/std@0.168.0/crypto/mod.ts";

const SOLIS_API_BASE = "https://www.soliscloud.com";
const SOLIS_HMAC_SECRET = Deno.env.get("SOLIS_HMAC_SECRET");
const SOLIS_KEY_ID = Deno.env.get("SOLIS_KEY_ID");

const SOLIS_USERNAME = Deno.env.get("SOLIS_USERNAME");
const SOLIS_PASSWORD = Deno.env.get("SOLIS_PASSWORD");

// Supabase environment variables injected automatically in Edge Functions
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!SOLIS_USERNAME || !SOLIS_PASSWORD || !SOLIS_HMAC_SECRET || !SOLIS_KEY_ID || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("SolisCloud and Supabase credential environment variables are required.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const PLANTS = [
  { id: "1298491919451014032", name: "Towfiq chinoy", capacityKwp: 29.67, location: "Karachi, Pakistan" },
  { id: "1298491919450797504", name: "Menu Karachi Office", capacityKwp: 80.0, location: "Karachi, Pakistan" },
  { id: "1298491919450958553", name: "OPL Residence", capacityKwp: 55.5, location: "Gharo, Pakistan" },
  { id: "1298491919450873747", name: "36 Chenab", capacityKwp: 25.155, location: "Lahore, Pakistan" },
  { id: "1298491919450740581", name: "P2G 50KW", capacityKwp: 32.0, location: "Karachi, Pakistan" },
  { id: "1298491919450840394", name: "P2G 1ST 6kw", capacityKwp: 20.0, location: "Karachi, Pakistan" },
  { id: "1298491919450851319", name: "P2G 20kw", capacityKwp: 18.0, location: "Karachi, Pakistan" },
  { id: "1298491919450734544", name: "P2G 15KW", capacityKwp: 20.0, location: "Karachi, Pakistan" },
];

let sessionCookie: string | null = null;

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function bufferToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function md5Base64(str: string): Promise<string> {
  const data = new TextEncoder().encode(str);
  const hash = await crypto.subtle.digest("MD5", data);
  return bufferToBase64(hash);
}

async function md5Hex(str: string): Promise<string> {
  const data = new TextEncoder().encode(str);
  const hash = await crypto.subtle.digest("MD5", data);
  return bufferToHex(hash);
}

async function hmacSha1Base64(keyStr: string, dataStr: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(keyStr);
  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(dataStr));
  return bufferToBase64(signature);
}

async function postRequest(apiPath: string, body: Record<string, unknown>): Promise<any> {
  const bodyStr = JSON.stringify(body);
  const date = new Date().toUTCString();
  const contentMd5 = await md5Base64(bodyStr);
  const signPath = apiPath.replace(/^\/api/, "");
  const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
  const signature = await hmacSha1Base64(SOLIS_HMAC_SECRET, signStr);

  const headers: Record<string, string> = {
    "Content-Type": "application/json;charset=UTF-8",
    "Content-MD5": contentMd5,
    "Authorization": `WEB ${SOLIS_KEY_ID}:${signature}`,
    "Time": date,
    "Accept": "application/json, text/plain, */*",
    "Language": "2",
    "X-Cloud-Platform": "GLY",
    "Version": "5.3.001",
    "Platform": "Web",
  };

  if (sessionCookie) {
    headers["Cookie"] = sessionCookie;
  }

  const res = await fetch(SOLIS_API_BASE + apiPath, {
    method: "POST",
    headers,
    body: bodyStr,
  });

  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const tokenMatch = setCookie.match(/token=[^;]+/);
    if (tokenMatch) sessionCookie = tokenMatch[0];
  }

  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { status: res.status, rawText: text.slice(0, 100) };
  }
}

function getPktDateStr(): string {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().slice(0, 10);
}

function getPktMonthStr(): string {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().slice(0, 7);
}

function numOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

async function syncPlant(p: (typeof PLANTS)[0], todayDateStr: string, monthStr: string) {
  // 1. Live detailMix
  const mixRes = await postRequest("/api/station/detailMix", {
    id: p.id,
    localTime: Date.now(),
    localTimeZone: 5,
    language: "2",
  });
  const mix = mixRes?.data || {};

  // 2. Today's Full Day Curve
  const curveRes = await postRequest("/api/chart/station/day/v2", {
    id: p.id,
    time: todayDateStr,
    timeZone: 5,
  });
  const dayData = curveRes?.data || {};

  const timeArray = dayData.time || [];
  const timeStrArray = dayData.timeStr || [];
  const solarPowerArray = dayData.pvAndAcCoupledPowerList || dayData.powerList || [];
  const batteryPowerArray = dayData.batteryPower || [];
  const gridPowerArray = dayData.psum || dayData.gridPowerList || [];
  const loadPowerArray =
    dayData.totalAndSmartLoadPowerList?.length > 0
      ? dayData.totalAndSmartLoadPowerList
      : dayData.familyLoadPowerList?.length > 0
      ? dayData.familyLoadPowerList
      : dayData.bypassLoadPowerList || [];
  const socArray = dayData.batteryCapacitySocList || [];

  const curveRows = [];
  let latestCurvePoint: any = null;

  for (let idx = 0; idx < timeArray.length; idx++) {
    let epoch = Number(timeArray[idx]);
    if (epoch > 1000000000000) epoch = Math.floor(epoch / 1000);
    let tStr = timeStrArray[idx];
    if (!tStr && epoch) {
      tStr = new Date((epoch + 5 * 3600) * 1000).toISOString().slice(11, 19);
    }
    if (!tStr) continue;
    if (tStr.length === 5) tStr += ":00";

    const sW = Number(solarPowerArray[idx] || 0);
    const bW = Number(batteryPowerArray[idx] || 0);
    const gW = Number(gridPowerArray[idx] || 0);
    const lW = Number(loadPowerArray[idx] || 0);
    const socVal = Number(socArray[idx] || 0);

    const row = {
      station_id: p.id,
      curve_date: todayDateStr,
      timestamp_epoch: epoch,
      time_str: tStr,
      battery_power_w: bW,
      battery_power_kw: Math.round((bW / 1000) * 100) / 100,
      battery_state: bW >= 0 ? 1 : 2,
      battery_soc: socVal,
      solar_power_w: sW,
      solar_power_kw: Math.round((sW / 1000) * 100) / 100,
      grid_power_w: gW,
      grid_power_kw: Math.round((gW / 1000) * 100) / 100,
      load_power_w: lW,
      load_power_kw: Math.round((lW / 1000) * 100) / 100,
    };
    curveRows.push(row);
    latestCurvePoint = row;
  }

  // Upsert curve rows into Supabase
  if (curveRows.length > 0) {
    const chunkSize = 100;
    for (let i = 0; i < curveRows.length; i += chunkSize) {
      const chunk = curveRows.slice(i, i + chunkSize);
      await supabase.from("solis_battery_power_curve").upsert(chunk, {
        onConflict: "station_id,curve_date,time_str",
      });
    }
  }

  // 3. Live Telemetry Latest
  const liveSolarKw = latestCurvePoint?.solar_power_kw ?? Number(mix.power || 0);
  const liveBatKw = latestCurvePoint ? Math.abs(latestCurvePoint.battery_power_kw) : Math.abs(Number(mix.batteryPower || 0));
  const liveBatState = latestCurvePoint
    ? latestCurvePoint.battery_power_w >= 0 ? "Charging" : "Discharging"
    : Number(mix.batteryPowerType) === 1 ? "Charging" : Number(mix.batteryPowerType) === 2 ? "Discharging" : "Idle";
  const liveSoc = latestCurvePoint?.battery_soc > 0 ? latestCurvePoint.battery_soc : Number(mix.batteryPercent || 0);

  let liveGridKw = 0;
  if (latestCurvePoint?.grid_power_kw !== undefined) {
    liveGridKw = latestCurvePoint.grid_power_kw;
  } else if (mix.gridPower) {
    liveGridKw = Number(mix.gridPower);
  } else if (mix.psum) {
    liveGridKw = Number(mix.psum);
  }

  const mixLoadKw = Number(mix.totalLoadPower || mix.familyLoadPower || 0);
  const liveLoadKw = mixLoadKw > 0
    ? mixLoadKw
    : latestCurvePoint?.load_power_kw > 0
    ? latestCurvePoint.load_power_kw
    : Math.max(0, liveSolarKw + (liveBatState === "Discharging" ? liveBatKw : -liveBatKw) - liveGridKw);

  const summaryObj = {
    solar: { activePowerKw: liveSolarKw },
    battery: { socPercent: liveSoc, powerKw: liveBatKw, direction: liveBatState },
    grid: { activePowerKw: liveGridKw },
    load: { totalPowerKw: liveLoadKw },
    inverter: { state: liveSolarKw > 0.5 ? 1 : 2 },
  };

  await supabase.from("solis_telemetry_latest").upsert({
    station_id: p.id,
    station_name: p.name,
    location: p.location,
    installed_capacity_kw: p.capacityKwp,
    solar_power_kw: liveSolarKw,
    battery_soc: liveSoc,
    battery_power_kw: liveBatKw,
    battery_direction: liveBatState,
    grid_power_kw: liveGridKw,
    load_power_kw: liveLoadKw,
    summary: summaryObj,
    raw_data: mix,
    updated_at: new Date().toISOString(),
  }, { onConflict: "station_id" });

  // 4. Today's Daily Energy
  let monthlyDays: any[] = [];
  try {
    const monthRes = await postRequest("/api/chart/station/month", {
      id: p.id,
      month: monthStr,
      timeZone: 5,
      money: "PKR",
    });
    monthlyDays = monthRes?.data || [];
  } catch (_) {}

  const todayRecord = Array.isArray(monthlyDays) ? monthlyDays.find((d: any) => (d.dateStr || d.date) === todayDateStr) : null;
  const rawDayYield = numOrNull(todayRecord?.produceEnergy ?? todayRecord?.energy ?? todayRecord?.pvAndAcCoupledEnergy);
  const mixDayYield = numOrNull(mix.dayEnergy ?? mix.doubleAmmeterStorageDayEnergy ?? mix.dayEnergyStorage);
  const todayYieldKwh = rawDayYield !== null && rawDayYield > 0 ? rawDayYield : mixDayYield ?? rawDayYield;

  const rawDayLoad = numOrNull(todayRecord?.consumeEnergy ?? todayRecord?.homeLoadEnergy);
  const mixDayLoad = numOrNull(mix.homeLoadTodayEnergy ?? mix.homeLoadEnergy);
  const todayLoadKwh = rawDayLoad !== null && rawDayLoad > 0 ? rawDayLoad : mixDayLoad ?? rawDayLoad;

  const rawDayCharge = numOrNull(todayRecord?.batteryChargeEnergy);
  const mixDayCharge = numOrNull(mix.batteryTodayChargeEnergy ?? mix.batteryChargeEnergy);
  const todayChargeKwh = rawDayCharge !== null && rawDayCharge > 0 ? rawDayCharge : mixDayCharge ?? rawDayCharge;

  const rawDayDischarge = numOrNull(todayRecord?.batteryDischargeEnergy);
  const mixDayDischarge = numOrNull(mix.batteryTodayDischargeEnergy ?? mix.batteryDischargeEnergy);
  const todayDischargeKwh = rawDayDischarge !== null && rawDayDischarge > 0 ? rawDayDischarge : mixDayDischarge ?? rawDayDischarge;

  const rawGridBuy = numOrNull(todayRecord?.gridPurchasedEnergy);
  const mixGridBuy = numOrNull(mix.gridPurchasedDayEnergy);
  const todayGridBuyKwh = rawGridBuy !== null && rawGridBuy > 0 ? rawGridBuy : mixGridBuy ?? rawGridBuy;

  const rawGridSell = numOrNull(todayRecord?.gridSellEnergy);
  const mixGridSell = numOrNull(mix.gridSellDayEnergy ?? mix.gridSellEnergy);
  const todayGridSellKwh = rawGridSell !== null && rawGridSell > 0 ? rawGridSell : mixGridSell ?? rawGridSell;

  await supabase.from("solis_daily_energy").upsert({
    station_id: p.id,
    energy_date: todayDateStr,
    solar_pv_kwh: todayYieldKwh,
    house_load_kwh: todayLoadKwh,
    battery_charge_kwh: todayChargeKwh,
    battery_discharge_kwh: todayDischargeKwh,
    grid_purchased_kwh: todayGridBuyKwh,
    grid_sold_kwh: todayGridSellKwh,
    backup_load_kwh: numOrNull(todayRecord?.backUpEnergy),
    self_consumption_kwh: numOrNull(todayRecord?.oneSelf ?? mix.oneSelf),
    peak_sun_hours: numOrNull(todayRecord?.fullHour ?? mix.fullHour),
    currency: String(todayRecord?.moneyStr || mix.money || "PKR"),
    raw: todayRecord || mix,
    updated_at: new Date().toISOString(),
  }, { onConflict: "station_id,energy_date" });

  // 5. Alarms & Alerts (Sync active alarms)
  try {
    const alarmRes = await postRequest("/api/alarm/list", {
      pageNo: 1,
      pageSize: 50,
      stationId: p.id,
    });
    const alarmRecords = alarmRes?.data?.page?.records || [];
    if (Array.isArray(alarmRecords) && alarmRecords.length > 0) {
      const alarmRows = alarmRecords.map((a: any) => {
        const beginDate = a.alarmBeginTime ? new Date(Number(a.alarmBeginTime)).toISOString() : null;
        const endDate = a.alarmEndTime ? new Date(Number(a.alarmEndTime)).toISOString() : null;
        return {
          station_id: p.id,
          station_name: p.name,
          device_sn: a.sn || a.deviceSn || p.id,
          alarm_code: String(a.alarmCode || a.code || "ALARM"),
          alarm_msg: a.alarmMsg || a.msg || "System Notice",
          alarm_level: String(a.alarmLevel || a.level || "Warning"),
          alarm_begin_time: beginDate,
          alarm_begin_time_str: a.alarmBeginTimeStr || beginDate,
          alarm_end_time: endDate,
          alarm_end_time_str: a.alarmEndTimeStr || endDate,
          alarm_duration_str: a.alarmDurationStr || a.durationStr || "",
          state: String(a.state ?? "1"),
          state_str: a.stateStr || (a.state === "2" ? "Recovered" : "Active"),
          advice: a.advice || a.handlingSuggestion || "",
          protection_category: a.protectionCategory || a.category || "Alarm",
          raw: a,
          updated_at: new Date().toISOString(),
        };
      });
      await supabase.from("solis_alarm_logs").upsert(alarmRows, {
        onConflict: "station_id,device_sn,alarm_code,alarm_begin_time",
      });
    }
  } catch (_) {}

  return { plant: p.name, points: curveRows.length };
}

serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const cronSecret = Deno.env.get("SOLIS_CRON_SECRET");
  if (!cronSecret || req.headers.get("x-solis-cron-secret") !== cronSecret) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const todayDateStr = getPktDateStr();
    const monthStr = getPktMonthStr();

    // Authenticate with SolisCloud
    const passMd5 = await md5Hex(SOLIS_PASSWORD);
    const loginRes = await postRequest("/api/user/login2", {
      userInfo: SOLIS_USERNAME,
      passWord: passMd5,
      yingZhenType: 1,
      localTime: Date.now(),
      localTimeZone: 5,
      language: "2",
    });

    if (!loginRes?.success) {
      return new Response(JSON.stringify({ error: "Solis login failed" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Sync all plants in parallel batches of 4 to stay well within edge function timeout
    const results = [];
    for (let i = 0; i < PLANTS.length; i += 4) {
      const batch = PLANTS.slice(i, i + 4);
      const batchResults = await Promise.all(
        batch.map((p) => syncPlant(p, todayDateStr, monthStr).catch((e) => ({ plant: p.name, error: e.message })))
      );
      results.push(...batchResults);
    }

    const success = results.every(result => !("error" in result));
    return new Response(
      JSON.stringify({ success, timestamp: new Date().toISOString(), synced: results }),
      {
        status: success ? 200 : 502,
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
