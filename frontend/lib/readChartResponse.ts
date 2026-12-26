import { fetchDashboardData } from "./fetchDashboardData";

class IncompleteChartResponse extends Error {}

async function readChartResponse(response: Response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error || `Chart data request failed (HTTP ${response.status}). Use Refresh to try again.`);
  }
  if (!payload || typeof payload.success !== "boolean" || (payload.success && !Array.isArray(payload.data))) {
    throw new IncompleteChartResponse("The chart response was incomplete after retrying. Select Refresh to try again.");
  }
  if (!payload.success || !Array.isArray(payload.data)) {
    throw new Error(payload.error || "Chart data is unavailable.");
  }
  return payload;
}

export async function fetchChartData(url: string, ttl: number) {
  try {
    return await readChartResponse(await fetchDashboardData(url, ttl));
  } catch (error) {
    if (!(error instanceof IncompleteChartResponse)) throw error;
    return readChartResponse(await fetchDashboardData(url, 0));
  }
}
