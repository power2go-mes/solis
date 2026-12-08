import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import * as XLSX from "xlsx";
import { normalizeReportNumber } from "@/lib/reportNumberFormat";

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    process.env.SUPABASE_DB_URL ||
    "postgresql://postgres.jimlvgbbgomrhaqrzllx:Abdul1367453390@aws-1-ap-south-1.pooler.supabase.com:6543/postgres",
  ssl: { rejectUnauthorized: false },
});

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const plantId = searchParams.get("plantId");
    const plantName = searchParams.get("plantName") || "Plant";
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    if (!plantId) {
      return NextResponse.json({ error: "Missing plantId parameter" }, { status: 400 });
    }

    const params: any[] = [plantId];
    let dateFilter = "";
    if (startDate && endDate) {
      dateFilter = "AND energy_date >= $2::date AND energy_date <= $3::date";
      params.push(startDate, endDate);
    }

    const res = await pool.query(
      `
      SELECT
        TO_CHAR(energy_date, 'YYYY-MM-DD') AS date,
        ROUND(COALESCE(solar_pv_kwh, 0)::numeric, 2) AS pv_kwh,
        ROUND(COALESCE(grid_purchased_kwh, 0)::numeric, 2) AS import_kwh,
        ROUND(COALESCE(grid_sold_kwh, 0)::numeric, 2) AS export_kwh,
        ROUND(COALESCE(house_load_kwh, 0)::numeric, 2) AS load_kwh,
        ROUND(COALESCE(battery_charge_kwh, 0)::numeric, 2) AS charge_kwh,
        ROUND(COALESCE(battery_discharge_kwh, 0)::numeric, 2) AS discharge_kwh
      FROM solis_daily_energy
      WHERE station_id = $1
        ${dateFilter}
      ORDER BY energy_date ASC
      `,
      params
    );

    const rows = res.rows.map((r) => ({
      Date: r.date,
      "PV Generation (kWh)": normalizeReportNumber(Number(r.pv_kwh)),
      "Grid Import (kWh)": normalizeReportNumber(Number(r.import_kwh)),
      "Grid Export (kWh)": normalizeReportNumber(Number(r.export_kwh)),
      "Consumption (kWh)": normalizeReportNumber(Number(r.load_kwh)),
      "Battery Charge (kWh)": normalizeReportNumber(Number(r.charge_kwh)),
      "Battery Discharge (kWh)": normalizeReportNumber(Number(r.discharge_kwh)),
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 14 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
    ];

    const sheetTitle = `${plantName} Daily`.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle);

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const safeName = plantName.replace(/\s+/g, "_");

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeName}_Full_History_Report.xlsx"`,
      },
    });
  } catch (error: any) {
    console.error("Full History Excel Export Error:", error);
    return NextResponse.json({ error: error.message || "Failed to export Excel report" }, { status: 500 });
  }
}
