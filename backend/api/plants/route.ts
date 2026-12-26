import { NextResponse } from "next/server";
import { getAuthorizedPlants } from "@backend/lib/db";


export async function GET(request: Request) {
  try {
    const directoryOnly = new URL(request.url).searchParams.get("directory") === "1";
    const discoveredPlants = await getAuthorizedPlants();
    const plants = directoryOnly
      ? discoveredPlants.map(({ id, name, batteryInstalled }) => ({ id, name, batteryInstalled }))
      : discoveredPlants;
    return NextResponse.json(
      { success: true, plants },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Failed to load plants" },
      { status: 500 }
    );
  }
}
