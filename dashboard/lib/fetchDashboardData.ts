const requests = new Map<string, { response: Promise<Response>; expires: number }>();

export async function fetchDashboardData(url: string, ttl: number, timeoutMs = 45_000): Promise<Response> {
  const now = Date.now();
  for (const [key, entry] of requests) {
    if (entry.expires <= now) requests.delete(key);
  }
  const cached = requests.get(url);
  if (cached && (ttl > 0 || cached.expires === Infinity)) return (await cached.response).clone();

  const request = async () => {
    let lastResponse: Response | null = null;
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
        lastResponse = response;
        if (response.ok || attempt === 1) return response;
      } catch (error) {
        lastError = error;
        if (attempt === 1) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    if (lastResponse) return lastResponse;
    throw lastError || new Error("Dashboard request failed");
  };
  const entry = {
    expires: Infinity,
    response: request(),
  };
  requests.set(url, entry);
  try {
    const response = await entry.response;
    if (response.ok) entry.expires = Date.now() + ttl;
    else requests.delete(url);
    return response.clone();
  } catch (error) {
    requests.delete(url);
    throw error;
  }
}
