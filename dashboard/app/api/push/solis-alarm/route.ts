import { NextResponse } from "next/server";
import { sendWebPushNotification } from "@/lib/webPushNotifier";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const expected = process.env.P2G_PUSH_WEBHOOK_SECRET;
  if (!expected || req.headers.get("x-p2g-push-secret") !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = await req.json().catch(() => ({}));
  const count = Math.max(1, Number(payload.count) || 1);
  const plant = typeof payload.plant === "string" ? payload.plant : "your plant";
  try {
    const result = await sendWebPushNotification({
      title: "P2G-NOC · Solis Alarm",
      body: `${count} new Solis alarm${count === 1 ? "" : "s"} detected at ${plant}.`,
      url: "/?view=om_alarms",
      tag: `p2g-solis-alarm-${payload.tag || Date.now()}`,
      source: "SolisCloud",
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Solis alarm push notification failed:", error);
    return NextResponse.json({ error: "Push notification could not be sent." }, { status: 502 });
  }
}
