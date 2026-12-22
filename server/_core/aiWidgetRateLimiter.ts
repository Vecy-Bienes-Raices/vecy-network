const WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const MAX_REQUESTS_PER_WINDOW = 20;

const buckets = new Map<string, number[]>();

export function checkAiWidgetRateLimit(
  ip: string | null | undefined,
  agentUserId: number,
  nowMs: number = Date.now(),
  maxRequests: number = MAX_REQUESTS_PER_WINDOW,
  windowMs: number = WINDOW_MS,
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const safeIp = String(ip || "unknown").split(",")[0].trim() || "unknown";
  const key = `${safeIp}:${agentUserId}`;
  const cutoff = nowMs - windowMs;
  const recent = (buckets.get(key) || []).filter((ts) => ts > cutoff);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] || nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    buckets.set(key, recent);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  recent.push(nowMs);
  buckets.set(key, recent);

  // Limpieza oportunista para no acumular claves viejas en memoria
  if (buckets.size > 2000) {
    for (const [k, list] of buckets.entries()) {
      const alive = list.filter((ts) => ts > cutoff);
      if (alive.length === 0) buckets.delete(k);
      else buckets.set(k, alive);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}

export function resetAiWidgetRateLimiterForTests(): void {
  buckets.clear();
}
