"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import * as echarts from "echarts";

const readings = {
  battery: [
    ["soc_percent", "SOC", "%"], ["soh_percent", "SOH", "%"],
    ["battery_voltage", "Voltage", "V"], ["battery_current", "Current", "A"],
    ["bms_power_kw", "Battery power", "kW"], ["avg_temp_c", "BMS temperature", "°C"],
    ["min_cell_voltage", "Min cell voltage", "V"], ["max_cell_voltage", "Max cell voltage", "V"],
    ["loop_cycles", "Cycles", ""],
  ],
  inverter: [
    ["solar_power_kw", "PV power", "kW"], ["inverter_pac_output_kw", "AC output", "kW"],
    ["inverter_temp_c", "Inverter temperature", "°C"], ["grid_frequency_hz", "Grid frequency", "Hz"],
    ["battery_soc", "Battery SOC", "%"], ["battery_power_kw", "Battery power", "kW"],
    ...[1, 2, 3].flatMap(n => [[`pv${n}_voltage`, `PV${n} voltage`, "V"], [`pv${n}_current`, `PV${n} current`, "A"]]),
    ...["a", "b", "c"].flatMap((phase, i) => [[`phase_${phase}_voltage`, `L${i+1} voltage`, "V"], [`phase_${phase}_current`, `L${i+1} current`, "A"]]),
  ],
};

type DevicePayload = {
  latest: Record<string, string | number | null> | null;
  history: Array<Record<string, string | number | null>>;
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

export default function SolisRecordedDeviceDetails({
  stationId, plantName, plantId, serial, kind, image, onBack,
}: {
  stationId: string; plantName: string; plantId: string; serial: string;
  kind: "battery" | "inverter"; image: string; onBack: () => void;
}) {
  const [date, setDate] = useState(today);
  const [parameter, setParameter] = useState(kind === "battery" ? "bms_power_kw" : "inverter_pac_output_kw");
  const [result, setResult] = useState<{ date: string; data?: DevicePayload; failed?: boolean }>();
  const [refresh, setRefresh] = useState(0);
  const plot = useRef<HTMLDivElement>(null);
  const data = result?.date === date ? result.data : undefined;
  const metric = readings[kind].find(([key]) => key === parameter)!;
  const title = kind === "battery" ? "Battery" : "Inverter";
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({ stationId, sn: serial, kind, date });
    fetch(`/api/devices/details?${params}`, { signal: abort.signal, cache: "no-store" })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok || !payload.success) throw new Error("Device telemetry unavailable");
        if (!abort.signal.aborted) setResult({ date, data: payload });
      })
      .catch(() => { if (!abort.signal.aborted) setResult({ date, failed: true }); });
    return () => abort.abort();
  }, [stationId, serial, kind, date, refresh]);

  const hasChart = !!data?.history.some(row => row[parameter] != null);
  useEffect(() => {
    if (!plot.current || !data || !hasChart) return;
    const chart = echarts.init(plot.current);
    const values = new Map(data.history.map(row => [row.time, row[parameter]]));
    const times = Array.from({ length: 288 }, (_, index) =>
      `${String(Math.floor(index / 12)).padStart(2, "0")}:${String((index % 12) * 5).padStart(2, "0")}`);
    chart.setOption({
      tooltip: { trigger: "axis", valueFormatter: (value: unknown) => value == null ? "—" : `${value} ${metric[2]}` },
      grid: { left: 52, right: 20, top: 32, bottom: 35 },
      xAxis: { type: "category", data: times, axisLabel: { interval: 35 } },
      yAxis: { type: "value", name: metric[2], scale: true },
      series: [{ name: metric[1], type: "line", data: times.map(time => values.get(time) ?? null),
        showSymbol: values.size === 1, connectNulls: false, lineStyle: { color: "#059669", width: 2 } }],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(plot.current);
    return () => { observer.disconnect(); chart.dispose(); };
  }, [data, parameter, metric, hasChart]);

  const value = (key: string, unit = "") => {
    const raw = data?.latest?.[key];
    return raw == null || raw === "" ? "—" : `${unit && Number.isFinite(Number(raw)) ? Number(Number(raw).toFixed(3)) : raw}${unit ? " " + unit : ""}`;
  };
  const specs = kind === "battery"
    ? [["battery_type", "Model / type", ""], ["inverter_sn", "Associated inverter", ""],
      ["rated_kwh", "Rated capacity", "kWh"], ["charge_current_limit", "Max charge current", "A"],
      ["discharge_current_limit", "Max discharge current", "A"]]
    : [["inverter_model", "Model", ""]];

  return (
    <div className="noc-screen space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border bg-white px-3 py-2 text-sm">← Devices</button>
        <h2 className="text-xl font-semibold">{title} Details</h2>
        <button type="button" onClick={() => { setResult(undefined); setRefresh(count => count + 1); }}
          className="ml-auto rounded-lg border bg-white px-3 py-2 text-sm">Refresh</button>
      </div>
      <section className="grid gap-5 rounded-2xl border bg-white p-5 sm:grid-cols-[180px_1fr]">
        <div className="relative mx-auto h-36 w-36"><Image src={image} alt={title} fill className="object-contain" /></div>
        <dl className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-3">
          <div><dt className="text-slate-500">Plant</dt><dd>{plantName} · {plantId}</dd></div>
          <div><dt className="text-slate-500">Serial number</dt><dd className="break-all">{serial}</dd></div>
          {specs.map(([key, label, unit]) => <div key={key}><dt className="text-slate-500">{label}</dt><dd>{value(key, unit)}</dd></div>)}
        </dl>
      </section>
      <section className="rounded-2xl border bg-white p-5">
        <h3 className="font-semibold">Latest readings</h3>
        {data?.latest?.recorded_at && <p className="mt-1 text-xs text-slate-500">
          {new Date(String(data.latest.recorded_at)).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT
        </p>}
        {!data?.latest ? <p role="status" className="mt-3 text-sm text-slate-500">
          {result?.date === date && result.failed ? "Could not load readings. Try Refresh." : data ? "No readings recorded for this device." : "Loading device readings…"}
        </p> : <dl className="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          {readings[kind].map(([key, label, unit]) => <div key={key}><dt className="text-slate-500">{label}</dt><dd className="font-semibold">{value(key, unit)}</dd></div>)}
        </dl>}
      </section>
      <section className="rounded-2xl border bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-semibold">{title} Chart</h3>
          <input type="date" aria-label="Chart date" className="rounded-lg border p-2 text-sm"
            value={date} max={today()} onChange={event => { if (event.target.value) setDate(event.target.value); }} />
          <select aria-label="Chart parameter" className="max-w-full rounded-lg border p-2 text-sm"
            value={parameter} onChange={event => setParameter(event.target.value)}>
            {readings[kind].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        {hasChart ? <div ref={plot} className="mt-4 h-72 w-full" aria-label={metric[1] + " history"} />
          : <p className="mt-4 text-sm text-slate-500">{data ? "No readings for this parameter on the selected date." : result?.failed ? "Chart data unavailable." : "Loading chart…"}</p>}
      </section>
    </div>
  );
}
