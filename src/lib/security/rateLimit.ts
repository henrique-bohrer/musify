/**
 * Distributed-ready sliding/fixed-window rate limiter for Vercel serverless & local environments.
 * - Uses Upstash Redis REST API (atomic pipeline) when UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN
 *   are configured, sharing limits across all serverless instances.
 * - Falls back gracefully to bounded in-memory sliding-window buckets in local development/tests.
 * - Prevents IP spoofing on Vercel by prioritizing platform-verified edge headers (x-real-ip / x-vercel-forwarded-for).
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
  backend?: "upstash" | "memory";
}

interface Bucket {
  timestamps: number[];
  lastSeen: number;
}

const IP_REGEX = /^[a-fA-F0-9:.]{3,45}$/;
const MAX_BUCKETS = 5000;
const buckets = new Map<string, Bucket>();

function isValidIp(value: string | null | undefined): value is string {
  return Boolean(value && IP_REGEX.test(value));
}

function pruneStaleBuckets(now: number, maxWindowMs: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.lastSeen > maxWindowMs) {
      buckets.delete(key);
    }
  }
  if (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey) buckets.delete(oldestKey);
  }
}

/**
 * Extracts a tamper-resistant client IP identifier.
 * - On Vercel, `x-real-ip` and `x-vercel-forwarded-for` are injected/overwritten by the Edge Network
 *   and cannot be spoofed by untrusted clients (unlike client-prepended `x-forwarded-for`).
 * - Outside Vercel (local dev/tests), prefers `x-real-ip`, then `x-forwarded-for`, then `"local-client"`.
 */
export function getClientIdentifier(request: Request): string {
  const onVercel = process.env.VERCEL === "1";

  if (onVercel) {
    const vercelRealIp = request.headers.get("x-real-ip")?.trim();
    if (isValidIp(vercelRealIp)) {
      return vercelRealIp;
    }
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
    if (vercelForwarded) {
      const parts = vercelForwarded
        .split(",")
        .map((p) => p.trim())
        .filter((p) => isValidIp(p));
      const trusted = parts[parts.length - 1];
      if (trusted) return trusted;
    }
    // Fallback on Vercel: rightmost valid IP in x-forwarded-for (appended by edge proxy)
    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff
        .split(",")
        .map((p) => p.trim())
        .filter((p) => isValidIp(p));
      const rightmost = parts[parts.length - 1];
      if (rightmost) return rightmost;
    }
    return "vercel-unknown-client";
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (isValidIp(realIp)) {
    return realIp;
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (isValidIp(first)) {
      return first;
    }
  }

  return "local-client";
}

function checkMemoryRateLimit(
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
      backend: "memory",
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
    backend: "memory",
  };
}

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token || !url.startsWith("https://")) return null;
  return { url, token };
}

async function checkUpstashRateLimit(
  key: string,
  config: RateLimitConfig,
  upstash: { url: string; token: string }
): Promise<RateLimitResult | null> {
  const redisKey = `musify:rl:${key}`;
  const now = Date.now();
  try {
    const res = await fetch(`${upstash.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${upstash.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PEXPIRE", redisKey, config.windowMs, "NX"],
        ["PTTL", redisKey],
      ]),
      redirect: "error",
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: number | string }>;
    const count = Number(data?.[0]?.result ?? 0);
    const ttlMsRaw = Number(data?.[2]?.result ?? config.windowMs);
    const ttlMs = ttlMsRaw > 0 ? ttlMsRaw : config.windowMs;

    if (!Number.isFinite(count) || count <= 0) return null;

    const resetAt = now + ttlMs;
    const allowed = count <= config.limit;
    const remaining = Math.max(0, config.limit - count);
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000));

    return {
      allowed,
      limit: config.limit,
      remaining,
      resetAt,
      retryAfterSeconds,
      backend: "upstash",
    };
  } catch {
    return null;
  }
}

export async function checkRateLimit(
  key: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const distributed = await checkUpstashRateLimit(key, config, upstash);
    if (distributed) {
      return distributed;
    }
  }
  return checkMemoryRateLimit(key, config);
}

export function buildRateLimitHeaders(
  result: RateLimitResult
): Record<string, string> {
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
 * Utility for security test harness to reset local buckets between isolated test cases.
 */
export function resetRateLimiterForTesting(): void {
  buckets.clear();
}
