import { NextRequest, NextResponse } from "next/server";
import {
  getMonthlyEnergyBreakdown,
  getAnnualEnergyBreakdown,
  getLifetimeEnergyBreakdown,
} from "@backend/lib/db";


export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const stationId = searchParams.get("stationId") || "1298491919450873747";
    const period = (searchParams.get("period") || "month") as "month" | "year" | "lifetime";
    const date = searchParams.get("date") || undefined;

    let data;
    if (period === "lifetime") {
      data = await getLifetimeEnergyBreakdown(stationId);
    } else if (period === "year") {
      data = await getAnnualEnergyBreakdown(stationId, date);
    } else {
      data = await getMonthlyEnergyBreakdown(stationId, date);
    }

    return NextResponse.json(
      {
        success: true,
        stationId,
        period,
        data,
      },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  } catch (error: any) {
    console.error("Error in /api/energy/breakdown:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
