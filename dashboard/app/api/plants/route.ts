import { NextResponse } from "next/server";
import { AUTHORIZED_PLANTS, getAuthorizedPlants } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const directoryOnly = new URL(request.url).searchParams.get("directory") === "1";
    const plants = directoryOnly
      ? AUTHORIZED_PLANTS.map(({ id, name, batteryInstalled }) => ({ id, name, batteryInstalled }))
      : await getAuthorizedPlants();
    return NextResponse.json(
      { success: true, plants },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Failed to load plants" },
      { status: 500 }
    );
  }
}
