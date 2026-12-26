import { NextResponse } from "next/server";

// Keep these values aligned with frontend/VERSION and backend/VERSION.
// Backend-only bumps must not cause a frontend reload.
export async function GET() {
  return NextResponse.json(
    { frontendVersion: "1.0.0", backendVersion: "1.0.0" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
