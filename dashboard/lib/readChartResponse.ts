export async function readChartResponse(response: Response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error || `Chart data request failed (HTTP ${response.status}). Use Refresh to try again.`);
  }
  if (!payload || typeof payload.success !== "boolean") {
    throw new Error("The server returned an incomplete chart response. Use Refresh to try again.");
  }
  if (!payload.success || !Array.isArray(payload.data)) {
    throw new Error(payload.error || "Chart data is unavailable.");
  }
  return payload;
}
