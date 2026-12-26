// Next.js routing adapter. Handler implementation is owned by backend/api.
export { GET } from "@backend/api/cron/daily-report-v2/route";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
