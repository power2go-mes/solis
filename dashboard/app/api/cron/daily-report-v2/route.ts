import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { Pool } from "pg";
import { buildPlantReportPdf } from "@/lib/pdfReportExport";

const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const now = new Date(Date.now() + 5 * 3600 * 1000);
    const date = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
    const { rows } = await pool.query(`
      SELECT p.station_id, p.station_name, COALESCE(p.installed_capacity_kw, 50) capacity_kwp,
        COALESCE(e.solar_pv_kwh,0) yield_kwh, COALESCE(e.battery_charge_kwh,0) charge_kwh,
        COALESCE(e.battery_discharge_kwh,0) discharge_kwh, COALESCE(e.house_load_kwh,0) consumption_kwh,
        COALESCE(e.grid_sold_kwh,0) grid_sold_kwh, COALESCE(e.grid_purchased_kwh,0) grid_purchased_kwh
      FROM solis_telemetry_latest p LEFT JOIN solis_daily_energy e
        ON e.station_id=p.station_id AND e.energy_date=$1::date ORDER BY p.station_name`, [date]);
    const pdf = buildPlantReportPdf({ period: "Day", reportDate: date, selectedStationName: "All Plants", rows: rows.map((r) => ({
      id: String(r.station_id), name: r.station_name, capacityKwp: Number(r.capacity_kwp), yieldKwh: Number(r.yield_kwh),
      chargeKwh: Number(r.charge_kwh), dischargeKwh: Number(r.discharge_kwh), consumptionKwh: Number(r.consumption_kwh),
      gridSoldKwh: Number(r.grid_sold_kwh), gridPurchasedKwh: Number(r.grid_purchased_kwh),
    })) });
    const user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
    if (!user || !pass) return NextResponse.json({ success: false, error: "SMTP credentials are missing" }, { status: 503 });
    const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT || 587), secure: String(process.env.SMTP_PORT || "587") === "465", auth: { user, pass } });
    const recipients = (process.env.DAILY_REPORT_RECIPIENTS || process.env.NOC_ALERT_EMAILS || "").split(",").map((x) => x.trim()).filter(Boolean);
    const info = await transporter.sendMail({ from: `Power2Go NOC <${user}>`, to: recipients, subject: `P2G NOC Plant Performance Report - ${date}`, text: `Attached is the new plant performance report for ${date}.`, attachments: [{ filename: `P2G_CLOUD_Plant_Report_Day_${date}.pdf`, content: Buffer.from(pdf.output("arraybuffer")) }] });
    return NextResponse.json({ success: true, reportDate: date, messageId: info.messageId, recipients });
  } catch (error: any) { console.error("daily-report-v2 failed", error); return NextResponse.json({ success: false, error: error.message }, { status: 500 }); }
}
