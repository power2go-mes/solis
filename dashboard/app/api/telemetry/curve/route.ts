import { NextRequest, NextResponse } from "next/server";
import { getAggregatedChartData } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId") || "1298491919450797504";
    const range = (searchParams.get("range") || "day") as
      | "day"
      | "week"
      | "month"
      | "year"
      | "custom";
    const dateStr = searchParams.get("date") || undefined;
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const fromTime = searchParams.get("fromTime") ?? undefined;
    const today = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Karachi"}).format(new Date());
    if (fromTime !== undefined && (range !== "day" || dateStr !== today ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fromTime))) {
      return NextResponse.json({success: false, error: "Invalid live curve cursor."}, {status: 400});
    }

    const chartData = await getAggregatedChartData(
      stationId,
      range,
      dateStr,
      startDate,
      endDate,
      fromTime
    );

    return NextResponse.json(
      {
        success: true,
        stationId,
        range,
        date: dateStr || (chartData.timeLabels.length > 0 ? chartData.timeLabels[0] : null),
        chartData,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: any) {
    console.error("Error in /api/telemetry/curve:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
