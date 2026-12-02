import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { ensureSolisLogin, solisPost } from "@/lib/inverterCurveFetcher";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const plantId = searchParams.get("plantId");
    const plantName = searchParams.get("plantName") || "Plant";
    const startDate = searchParams.get("startDate") || "";
    const endDate = searchParams.get("endDate") || "";

    if (!plantId) {
      return NextResponse.json({ error: "plantId is required" }, { status: 400 });
    }

    await ensureSolisLogin();

    // 1. Discover all active years for this plant from Day 1
    let allRes = await solisPost("/api/chart/station/all", { id: plantId, timeZone: 5 });
    if (!allRes.success) {
      await ensureSolisLogin();
      allRes = await solisPost("/api/chart/station/all", { id: plantId, timeZone: 5 });
    }

    const years: number[] = [];
    if (Array.isArray(allRes.data)) {
      for (const item of allRes.data) {
        const y = Number(item.year || item.timeStr || item.dateStr);
        if (!isNaN(y) && y > 2000 && !years.includes(y)) {
          years.push(y);
        }
      }
    }
    if (years.length === 0) {
      years.push(new Date().getFullYear());
    }
    years.sort((a, b) => a - b);

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const allDays: Array<{
      Date: string;
      "PV Generation (kWh)": number;
      "Grid Import (kWh)": number;
      "Grid Export (kWh)": number;
      "Consumption (kWh)": number;
      "Battery Charge (kWh)": number;
      "Battery Discharge (kWh)": number;
    }> = [];

    // 2. Fetch every month for each active year
    for (const y of years) {
      const maxM = y === currentYear ? currentMonth : 12;
      for (let m = 1; m <= maxM; m++) {
        const monthStr = `${y}-${String(m).padStart(2, "0")}`;
        const mRes = await solisPost("/api/chart/station/month", {
          id: plantId,
          time: monthStr,
          month: monthStr,
          timeZone: 5,
          money: "PKR",
        });

        if (mRes.success && Array.isArray(mRes.data)) {
          for (const d of mRes.data) {
            const dateVal = d.dateStr || d.timeStr;
            if (!dateVal) continue;
            if (startDate && dateVal < startDate) continue;
            if (endDate && dateVal > endDate) continue;
            allDays.push({
              Date: dateVal,
              "PV Generation (kWh)": Number(d.energy || 0),
              "Grid Import (kWh)": Number(d.gridPurchasedEnergy || 0),
              "Grid Export (kWh)": Number(d.gridSellEnergy || 0),
              "Consumption (kWh)": Number(d.consumeEnergy || d.homeLoadEnergy || 0),
              "Battery Charge (kWh)": Number(d.batteryChargeEnergy || 0),
              "Battery Discharge (kWh)": Number(d.batteryDischargeEnergy || 0),
            });
          }
        }
      }
    }

    allDays.sort((a, b) => a.Date.localeCompare(b.Date));

    // 3. Compute Totals Row
    const totals = allDays.reduce(
      (acc, row) => {
        acc["PV Generation (kWh)"] += row["PV Generation (kWh)"];
        acc["Grid Import (kWh)"] += row["Grid Import (kWh)"];
        acc["Grid Export (kWh)"] += row["Grid Export (kWh)"];
        acc["Consumption (kWh)"] += row["Consumption (kWh)"];
        acc["Battery Charge (kWh)"] += row["Battery Charge (kWh)"];
        acc["Battery Discharge (kWh)"] += row["Battery Discharge (kWh)"];
        return acc;
      },
      {
        Date: "TOTAL",
        "PV Generation (kWh)": 0,
        "Grid Import (kWh)": 0,
        "Grid Export (kWh)": 0,
        "Consumption (kWh)": 0,
        "Battery Charge (kWh)": 0,
        "Battery Discharge (kWh)": 0,
      }
    );

    (Object.keys(totals) as Array<keyof typeof totals>).forEach((k) => {
      if (k !== "Date") {
        totals[k] = Number((totals[k] as number).toFixed(2)) as never;
      }
    });

    const exportRows = [...allDays, totals];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportRows);
    ws["!cols"] = [
      { wch: 14 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
    ];

    const safeSheetName = plantName.replace(/[\\/*?:[\]]/g, "").slice(0, 25) || "Plant History";
    XLSX.utils.book_append_sheet(wb, ws, `${safeSheetName} Daily`);

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const fileName = `P2G_${plantName.replace(/\s+/g, "_")}_DayOne_Energy_Report.xlsx`;

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/reports/export-plant-history-excel failed:", error);
    return NextResponse.json(
      { error: error.message || "Failed to export plant history Excel" },
      { status: 500 }
    );
  }
}
