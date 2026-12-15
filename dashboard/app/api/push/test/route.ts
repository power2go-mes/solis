import { NextResponse } from "next/server";
import { sendWebPushNotification } from "@/lib/webPushNotifier";

let lastSentAt = 0;

export async function POST() {
  if (Date.now() - lastSentAt < 30_000) {
    return NextResponse.json({ error: "Please wait 30 seconds before sending another test." }, { status: 429 });
  }

  lastSentAt = Date.now();
  try {
    const result = await sendWebPushNotification({
      title: "P2G-NOC Test Notification",
      body: "Your P2G-NOC push notification is working.",
      url: "/?view=om_alarms",
      tag: "p2g-settings-test",
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Push test notification failed:", error);
    return NextResponse.json({ error: "Push notification could not be sent." }, { status: 502 });
  }
}
