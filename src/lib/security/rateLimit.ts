/**
 * Sliding-window in-memory rate limiter with bounded cardinality
 * to protect API routes against brute-force, scraping, and DoS.
 */

export interface RateLimitConfig {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
  lastSeen: number;
}

const MAX_BUCKETS = 5000;
const buckets = new Map<string, Bucket>();

function pruneStaleBuckets(now: number, maxWindowMs: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.lastSeen > maxWindowMs) {
      buckets.delete(key);
    }
  }
  // Hard cap eviction if still above threshold
  if (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey) buckets.delete(oldestKey);
  }
}

export function getClientIdentifier(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && /^[a-fA-F0-9:.]{3,45}$/.test(first)) {
      return first;
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && /^[a-fA-F0-9:.]{3,45}$/.test(realIp)) {
    return realIp;
  }
  return "local-client";
}

export function checkRateLimit(
  key: string,
  config: RateLimitConfig
): RateLimitResult {
  const now = Date.now();
  pruneStaleBuckets(now, config.windowMs);

  const windowStart = now - config.windowMs;
  const existing = buckets.get(key);
  const timestamps = existing
    ? existing.timestamps.filter((ts) => ts > windowStart)
    : [];

  if (timestamps.length >= config.limit) {
    const oldest = timestamps[0] ?? now;
    const resetAt = oldest + config.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    buckets.set(key, { timestamps, lastSeen: now });
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  buckets.set(key, { timestamps, lastSeen: now });

  return {
    allowed: true,
    limit: config.limit,
    remaining: Math.max(0, config.limit - timestamps.length),
    resetAt: now + config.windowMs,
    retryAfterSeconds: 0,
  };
}

export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.allowed) {
    headers["Retry-After"] = String(result.retryAfterSeconds);
  }
  return headers;
}

/**
 * Utility for security test harness to reset buckets between isolated test cases.
 */
export function resetRateLimiterForTesting(): void {
  buckets.clear();
}
