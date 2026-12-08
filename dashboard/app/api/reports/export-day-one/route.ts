import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatReportNumber } from "@/lib/reportNumberFormat";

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
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    if (!plantId) {
      return NextResponse.json({ error: "Missing plantId parameter" }, { status: 400 });
    }

    const plantRes = await pool.query(
      `SELECT station_name, COALESCE(installed_capacity_kw, 0) AS capacity_kwp
       FROM solis_telemetry_latest
       WHERE station_id = $1
       LIMIT 1`,
      [plantId]
    );
    const plantName = plantRes.rows[0]?.station_name || `Plant ${plantId}`;
    const capacityKwp = Number(plantRes.rows[0]?.capacity_kwp || 0);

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

    const rows = res.rows;
    const firstDate = rows[0]?.date || startDate || "N/A";
    const lastDate = rows[rows.length - 1]?.date || endDate || "N/A";

    const totals = rows.reduce(
      (acc, r) => ({
        pv: acc.pv + Number(r.pv_kwh),
        imp: acc.imp + Number(r.import_kwh),
        exp: acc.exp + Number(r.export_kwh),
        load: acc.load + Number(r.load_kwh),
        chg: acc.chg + Number(r.charge_kwh),
        dis: acc.dis + Number(r.discharge_kwh),
      }),
      { pv: 0, imp: 0, exp: 0, load: 0, chg: 0, dis: 0 }
    );

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(16, 122, 67);
    doc.rect(0, 0, pageWidth, 24, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text(`${plantName} — Full History Daily Report`, 14, 11);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(
      `Capacity: ${formatReportNumber(capacityKwp)} kWp  |  Span: ${firstDate} to ${lastDate} (${rows.length} days)  |  Generated: ${new Date().toISOString().slice(0, 10)}`,
      14,
      18.5
    );

    autoTable(doc, {
      startY: 30,
      head: [[
        "Date",
        "PV Generation (kWh)",
        "Grid Import (kWh)",
        "Grid Export (kWh)",
        "Consumption (kWh)",
        "Battery Charge (kWh)",
        "Battery Discharge (kWh)",
      ]],
      body: [
        ...rows.map((r) => [
          r.date,
          formatReportNumber(Number(r.pv_kwh)),
          formatReportNumber(Number(r.import_kwh)),
          formatReportNumber(Number(r.export_kwh)),
          formatReportNumber(Number(r.load_kwh)),
          formatReportNumber(Number(r.charge_kwh)),
          formatReportNumber(Number(r.discharge_kwh)),
        ]),
        [
          "TOTAL",
          formatReportNumber(totals.pv),
          formatReportNumber(totals.imp),
          formatReportNumber(totals.exp),
          formatReportNumber(totals.load),
          formatReportNumber(totals.chg),
          formatReportNumber(totals.dis),
        ],
      ],
      theme: "grid",
      headStyles: { fillColor: [16, 122, 67], textColor: 255, fontSize: 8.5, fontStyle: "bold" },
      bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      didParseCell: (data) => {
        if (data.row.index === rows.length && data.section === "body") {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [220, 252, 231];
        }
      },
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
    const safeName = plantName.replace(/\s+/g, "_");

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}_Full_History_Report.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("Full History PDF Export Error:", error);
    return NextResponse.json({ error: error.message || "Failed to export PDF report" }, { status: 500 });
  }
}
