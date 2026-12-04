const requests = new Map<string, { response: Promise<Response>; expires: number }>();

export async function fetchDashboardData(url: string, ttl: number): Promise<Response> {
  const now = Date.now();
  for (const [key, entry] of requests) {
    if (entry.expires <= now) requests.delete(key);
  }
  const cached = requests.get(url);
  if (cached && (ttl > 0 || cached.expires === Infinity)) return (await cached.response).clone();

  const entry = {
    expires: Infinity,
    response: fetch(url, { cache: "no-store", signal: AbortSignal.timeout(45_000) }),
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
