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
const PUSH_WEBHOOK_URL = Deno.env.get("P2G_PUSH_WEBHOOK_URL");
const PUSH_WEBHOOK_SECRET = Deno.env.get("P2G_PUSH_WEBHOOK_SECRET");

if (!SOLIS_USERNAME || !SOLIS_PASSWORD || !SOLIS_HMAC_SECRET || !SOLIS_KEY_ID || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("SolisCloud and Supabase credential environment variables are required.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function acquireSyncLock(): Promise<boolean> {
  const { data, error } = await supabase.rpc("try_sync_solis_lock");
  if (error) throw error;
  return data === true;
}

async function releaseSyncLock(): Promise<void> {
  await supabase.rpc("release_sync_solis_lock");
}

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

type Session = { cookies?: Map<string, string>; token?: string };

function findToken(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== "object" || depth > 5) return;
  for (const [key, entry] of Object.entries(value)) {
    if (/^(token|accesstoken|sessiontoken|logintoken)$/i.test(key.replace(/[_-]/g, "")) && typeof entry === "string" && entry) return entry;
    const nested = findToken(entry, depth + 1);
    if (nested) return nested;
  }
}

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

async function postRequest(session: Session, apiPath: string, body: Record<string, unknown>): Promise<any> {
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

  if (session.cookies?.size) headers.Cookie = [...session.cookies.values()].join("; ");
  if (session.token) headers.token = session.token;

  const res = await fetch(SOLIS_API_BASE + apiPath, {
    method: "POST",
    headers,
    body: bodyStr,
  });

  for (const cookie of res.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    const name = pair.split("=")[0].toLowerCase();
    if (name !== "token" && name !== "acw_tc") continue;
    (session.cookies ??= new Map()).set(name, pair);
    if (name === "token") session.token = pair.slice(pair.indexOf("=") + 1);
  }

  const text = await res.text();
  try {
    const json = JSON.parse(text);
    session.token = findToken(json) || res.headers.get("token") || session.token;
    return json;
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

const inverterSerials: Record<string, string[]> = {
  "1298491919451014032": ["1053050258180112"],
  "1298491919450797504": ["1053050258180057","1053050258140015"],
  "1298491919450873747": ["1053010259280019"],
  "1298491919450958553": ["1053050258110159"],
  "1298491919450740581": ["1053050255210107"],
  "1298491919450840394": ["1031731257050184"],
  "1298491919450851319": ["1033161256090193"],
  "1298491919450734544": ["1033320253150969"],
  "1298491919451011621": ["1033310268130488"],
  "1298491919450021639": ["1053050256160016"],
};

const bmsFields = {
  soc_percent: "batteryCapacitySoc",
  soh_percent: "batteryHealthSoh",
  bms_state: "bmsBmsState",
  bms_alarm: "batteryAlarm",
  loop_cycles: "bmsLoopNum",
  charging_voltage_target: "batteryChargingVoltage",
  charge_current_limit: "batteryChargingCurrent",
  discharge_current_limit: "batteryDischargeLimiting",
  discharge_cutoff_voltage: "bmsDischargeU",
  min_cell_voltage: "bmsMinU",
  max_cell_voltage: "bmsMaxU",
  avg_temp_c: "bmsTemp",
  min_temp_c: "bmsMinTemp",
  max_temp_c: "bmsMaxTemp",
  module_count: "bmsMNum",
  string_count: "bmsStrNum",
  capacity_ah: "bmsCapacityTotal",
  rated_kwh: "capacity",
  discharge_cutoff_soc: "socDischargeSet",
  charge_reserve_soc: "socChargingSet",
  uvp_protection_v: "batteryUvpSet",
  ovp_protection_v: "batteryOvpSet",
  fcv_float_v: "batteryFcvSet",
  acv_absorption_v: "batteryAcvSet",
};

const inverterIds: Record<string, string> = {
  "1053050258180112": "1308675217950425926",
  "1053050258180057": "1308675217950425937",
  "1053050258140015": "1308675217950425397",
  "1053010259280019": "1308675217950513392",
  "1053050258110159": "1308675217950440077",
  "1053050255210107": "1308675217949880638",
  "1031731257050184": "1308675217950080058",
  "1033161256090193": "1308675217950003743",
  "1033320253150969": "1308675217949806488",
  "1053050256160016": "1308675217950224152"
};

async function saveInverterSnapshot(plant: (typeof PLANTS)[0], sn: string, at: string, d: Record<string, unknown>) {
  const strings = Object.fromEntries([1, 2, 3, 4].flatMap(i => [
    [`pv${i}_voltage`, numOrNull(d[`uPv${i}`])],
    [`pv${i}_current`, numOrNull(d[`iPv${i}`])],
    [`pv${i}_power_w`, numOrNull(d[`pow${i}`])],
  ]));
  const phases = Object.fromEntries(["a", "b", "c"].flatMap((phase, index) => [
    [`phase_${phase}_voltage`, numOrNull(d[`uAc${index + 1}`])],
    [`phase_${phase}_current`, numOrNull(d[`iAc${index + 1}`])],
  ]));
  const identity = { station_id: plant.id, inverter_sn: sn, recorded_at: at };
  const values = Object.fromEntries(Object.entries({
    ...strings, ...phases,
    station_name: plant.name, location: plant.location,
    inverter_model: d.model, datalogger_sn: d.collectorsn,
    inverter_temp_c: numOrNull(d.inverterTemperature), inverter_dc_bus_voltage: numOrNull(d.dcBus),
    inverter_pac_output_kw: numOrNull(d.pac), solar_power_kw: numOrNull(d.dcPac),
    solar_yield_today_kwh: numOrNull(d.eToday), grid_power_factor: numOrNull(d.powerFactor),
    grid_frequency_hz: numOrNull(d.fac), bypass_load_power_kw: numOrNull(d.bypassLoadPower),
    battery_power_kw: numOrNull(d.batteryPower), battery_soc: numOrNull(d.batteryCapacitySoc),
    battery_voltage: numOrNull(d.storageBatteryVoltage ?? d.batteryVoltage),
    battery_charge_today_kwh: d.batteryTodayChargeEnergyUnit === "kWh" ? numOrNull(d.batteryTodayChargeEnergy) : null,
    battery_discharge_today_kwh: d.batteryTodayDischargeEnergyUnit === "kWh" ? numOrNull(d.batteryTodayDischargeEnergy) : null,
    inverter_state: d.state == null ? null : String(d.state),
    inverter_alarm_state: d.alarmState == null ? null : String(d.alarmState),

  }).filter(([, value]) => value != null && value !== ""));
  const { data } = await supabase.from("solis_telemetry").update(values).match(identity).select("id").throwOnError();
  if (!data?.length) await supabase.from("solis_telemetry").insert({ ...identity, ...values }).throwOnError();
}

async function saveInverterCurve(session: Session, sn: string, date: string, shouldWriteHistory: boolean) {
  const result = await postRequest(session, "/api/chart/inverter/day", {
    id: inverterIds[sn], sn, time: date, timeZone: 5,
  });
  if (result?.success === false || !Array.isArray(result?.data)) throw new Error("Inverter curve unavailable");
  const points = new Map();
  const kw = (value: unknown) => {
    const watts = numOrNull(value);
    return watts == null ? null : watts / 1000;
  };
  for (const row of result.data) {
    const stamp = numOrNull(row.dataTimestamp);
    const label = String(row.timeStr || row.dataTimestampStr || "").match(/\b\d{2}:\d{2}(?::\d{2})?\b/)?.[0];
    const time = label ?? (stamp ? new Date(stamp + 18_000_000).toISOString().slice(11, 19) : "");
    if (!time) continue;
    const timeStr = time.length === 5 ? time + ":00" : time;
    points.set(timeStr, {
      inverter_sn: sn, curve_date: date, time_str: timeStr,
      pac_kw: kw(row.pac), battery_power_kw: kw(row.batteryPower),
      battery_soc: numOrNull(row.batteryCapacitySoc), battery_voltage: numOrNull(row.batteryVoltage),
      inverter_temp_c: numOrNull(row.inverterTemperature), e_today: numOrNull(row.eToday),
      bypass_load_kw: kw(row.bypassLoadPower),
      u_ac1: numOrNull(row.uAc1), u_ac2: numOrNull(row.uAc2), u_ac3: numOrNull(row.uAc3),
      i_ac1: numOrNull(row.iAc1), i_ac2: numOrNull(row.iAc2), i_ac3: numOrNull(row.iAc3),
    });
  }
  const rows = [...points.values()];
  if (!shouldWriteHistory) return 0;
  const { data: existingRows } = await supabase
    .from("solis_inverter_day_curve")
    .select("time_str")
    .eq("inverter_sn", sn)
    .eq("curve_date", date)
    .throwOnError();
  const existingTimes = new Set((existingRows ?? []).map((r) => r.time_str));
  const newRows = rows.filter((row) => !existingTimes.has(row.time_str));
  for (let i = 0; i < newRows.length; i += 100) {
    await supabase.from("solis_inverter_day_curve").insert(newRows.slice(i, i + 100)).throwOnError();
  }
  return newRows.length;
}

async function syncBms(session: Session, plant: (typeof PLANTS)[0], date: string, shouldWriteHistory: boolean) {
  const stationId = plant.id;
  let packs = 0;
  let errors = 0;
  let inverterSnapshots = 0;
  let inverterPoints = 0;
  let inverterErrors = 0;
  for (const sn of inverterSerials[stationId] ?? []) {
    try {
      inverterPoints += await saveInverterCurve(session, sn, date, shouldWriteHistory);
    } catch {
      inverterErrors++;
    }
    try {
      const response = await postRequest(session, "/api/inverter/detail", { sn });
      const detail = response?.data;
      const timestamp = numOrNull(detail?.dataTimestamp);
      if (!timestamp || response.success === false) {
        errors++;
        continue;
      }
      const recordedAt = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp).toISOString();
      if (shouldWriteHistory) {
        try {
          await saveInverterSnapshot(plant, sn, recordedAt, detail);
          inverterSnapshots++;
        } catch (error) {
          inverterErrors++;
          console.error("Inverter snapshot failed", stationId, sn, error?.code ?? error?.name);
        }
      }
      for (const battery of Array.isArray(detail.batteryList) ? detail.batteryList : []) {
        if (!battery.batterySn) continue;
        const power = numOrNull(battery.batteryPowerBms);
        const min = numOrNull(battery.bmsMinU), max = numOrNull(battery.bmsMaxU);
        const fields = Object.fromEntries(Object.entries(bmsFields).map(([column, field]) =>
          [column, numOrNull(battery[field])]));
        const values = Object.fromEntries(Object.entries({
          ...fields,
          battery_voltage: numOrNull(battery.storageBatteryVoltage ?? battery.batteryVoltage),
          battery_current: numOrNull(battery.bstteryCurrent ?? battery.storageBatteryCurrent),
          bms_power_kw: power == null ? null : power / 1000,
          cell_voltage_delta_mv: min == null || max == null ? null : Math.round(Math.abs(max - min) * 1000),
          min_cell_location: battery.bmsMinuLocStr, max_cell_location: battery.bmsMaxuLocStr,
          min_temp_location: battery.bmsMintempLocStr, max_temp_location: battery.bmsMaxtempLocStr,
          failure_info_01: battery.batteryFailureInformation01 == null ? null : String(battery.batteryFailureInformation01),
          failure_info_02: battery.batteryFailureInformation02 == null ? null : String(battery.batteryFailureInformation02),
          battery_type: battery.batteryTypeName,
        }).filter(([, value]) => value != null && value !== ""));
        const identity = { station_id: stationId, inverter_sn: sn, battery_sn: battery.batterySn, recorded_at: recordedAt };
        if (shouldWriteHistory) {
          const { data } = await supabase.from("solis_bms_telemetry").update(values)
            .match(identity).select("id").throwOnError();
          if (!data?.length) await supabase.from("solis_bms_telemetry").insert({ ...identity, ...values }).throwOnError();
        }
        packs++;
      }
    } catch (error) {
      console.error("BMS sync failed", stationId, sn, error?.code ?? error?.name);
      errors++;
    }
  }
  return { packs, errors, inverterSnapshots, inverterPoints, inverterErrors };
}

async function syncPlant(session: Session, p: (typeof PLANTS)[0], todayDateStr: string, monthStr: string) {
  const shouldWriteHistory = true;
  // 1. Live detailMix
  const fetchStation = () => postRequest(session, "/api/station/detailMix", {
    id: p.id,
    localTime: Date.now(),
    localTimeZone: 5,
    language: "2",
  });
  let mix = (await fetchStation())?.data;

  // 2. Today's Full Day Curve
  const curveRes = await postRequest(session, "/api/chart/station/day/v2", {
    id: p.id,
    time: todayDateStr,
    timeZone: 5,
  });
  if (!curveRes?.data || curveRes.success === false) {
    const code = String(curveRes?.code ?? "");
    throw new Error(/^[\w-]{1,20}$/.test(code) ? `Day curve unavailable (${code})` : "Day curve unavailable");
  }
  const dayData = curveRes.data;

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
    if (shouldWriteHistory) {
    const { data: existingRows } = await supabase
      .from("solis_battery_power_curve")
      .select("time_str")
      .eq("station_id", p.id)
      .eq("curve_date", todayDateStr)
      .throwOnError();
    const existingTimes = new Set((existingRows ?? []).map((r) => r.time_str));
    const newCurveRows = curveRows.filter((row) => !existingTimes.has(row.time_str));
    const chunkSize = 100;
    for (let i = 0; i < newCurveRows.length; i += chunkSize) {
      await supabase.from("solis_battery_power_curve").insert(newCurveRows.slice(i, i + chunkSize)).throwOnError();
    }
    }
  }

  if (!mix) mix = (await fetchStation())?.data;
  if (!mix) throw new Error(`Station detail unavailable (${curveRows.length} curve points saved)`);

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
    updated_at: new Date().toISOString(),
  }, { onConflict: "station_id" }).throwOnError();

  // 4. Today's Daily Energy
  let monthlyDays: any[] = [];
  try {
    const monthRes = await postRequest(session, "/api/chart/station/month", {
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
    updated_at: new Date().toISOString(),
  }, { onConflict: "station_id,energy_date" }).throwOnError();

  // 5. Alarms & Alerts (Sync active alarms)
  try {
    const alarmRes = await postRequest(session, "/api/alarm/list", {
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
          updated_at: new Date().toISOString(),
        };
      });
      const existing = await supabase.from("solis_alarm_logs")
        .select("device_sn,alarm_code,alarm_begin_time")
        .eq("station_id", p.id)
        .in("alarm_code", alarmRows.map((row: any) => row.alarm_code));
      const existingKeys = new Set((existing.data || []).map((row: any) =>
        `${row.device_sn}|${row.alarm_code}|${row.alarm_begin_time}`));
      const newRows = alarmRows.filter((row: any) =>
        !existingKeys.has(`${row.device_sn}|${row.alarm_code}|${row.alarm_begin_time}`) && /^active$/i.test(row.state_str));
      await supabase.from("solis_alarm_logs").upsert(alarmRows, {
        onConflict: "station_id,device_sn,alarm_code,alarm_begin_time",
      }).throwOnError();
      if (newRows.length > 0 && PUSH_WEBHOOK_URL && PUSH_WEBHOOK_SECRET) {
        await fetch(PUSH_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-p2g-push-secret": PUSH_WEBHOOK_SECRET },
          body: JSON.stringify({ count: newRows.length, plant: p.name, tag: `${p.id}-${newRows[0].alarm_begin_time}` }),
        }).catch((error) => console.error("Push webhook failed", p.name, error?.message));
      }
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
  const locked = await acquireSyncLock();
  if (!locked) {
    return new Response(JSON.stringify({ success: true, skipped: true, reason: "sync already running" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  try {
    const todayDateStr = getPktDateStr();
    const monthStr = getPktMonthStr();

    const accounts = [
      { label: "Main", username: SOLIS_USERNAME, password: SOLIS_PASSWORD, plants: PLANTS },
      { label: "Najeeb", username: Deno.env.get("SOLIS_NAJEEB_USERNAME"), password: Deno.env.get("SOLIS_NAJEEB_PASSWORD"),
        plants: [{ id: "1298491919451011621", name: "Najeeb omar", capacityKwp: 12, location: "Karachi, Pakistan" }] },
      { label: "Adnan", username: Deno.env.get("SOLIS_ADNAN_USERNAME"), password: Deno.env.get("SOLIS_ADNAN_PASSWORD"),
        plants: [{ id: "1298491919450021639", name: "Adnan home", capacityKwp: 46.2, location: "Pakistan" }] },
    ];
    const results = (await Promise.all(accounts.map(async account => {
      const session: Session = {};
      try {
        if (!account.username || !account.password) throw new Error("Missing account credentials");
        const login = await postRequest(session, "/api/user/login2", {
          userInfo: account.username, passWord: await md5Hex(account.password), yingZhenType: 1,
          localTime: Date.now(), localTimeZone: 5, language: "2",
        });
        if (!login?.success) throw new Error("Solis login failed");
      } catch (error) {
        console.error("Solis account login failed", account.label, error instanceof Error ? error.message : String(error));
        return account.plants.map(plant => ({ plant: plant.name, error: "Solis account login failed" }));
      }
      const accountResults = [];
      for (let i = 0; i < account.plants.length; i += 2) {
        accountResults.push(...await Promise.all(account.plants.slice(i, i + 2).map(plant =>
          (async () => {
            const bms = await syncBms(session, plant, todayDateStr, new Date().getMinutes() % 10 === 0);
            const result = await syncPlant(session, plant, todayDateStr, monthStr).catch(error => ({
              plant: plant.name, error: error instanceof Error ? error.message : String(error?.code ?? "Plant sync failed"),
            }));
            return { ...result, bmsPacks: bms.packs, bmsErrors: bms.errors,
              inverterSnapshots: bms.inverterSnapshots, inverterPoints: bms.inverterPoints, inverterErrors: bms.inverterErrors };
          })()
        )));
      }
      return accountResults;
    }))).flat();

    // Plant telemetry is the primary sync. BMS/inverter enrichment can be
    // unavailable for a device without making the whole collector fail.
    // Previously any optional BMS error incorrectly converted an otherwise
    // successful run into a 502, causing the scheduler to report failures
    // every 15 minutes.
    const success = results.every(result => !("error" in result));
    const warnings = results.flatMap(result => {
      if (!("bmsErrors" in result)) return [];
      if ((result.bmsErrors ?? 0) === 0 && (result.inverterErrors ?? 0) === 0) return [];
      return [{
        plant: result.plant,
        bmsErrors: result.bmsErrors ?? 0,
        inverterErrors: result.inverterErrors ?? 0,
      }];
    });
    return new Response(
      JSON.stringify({ success, timestamp: new Date().toISOString(), synced: results, warnings }),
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
  } finally {
    await releaseSyncLock();
  }
});


