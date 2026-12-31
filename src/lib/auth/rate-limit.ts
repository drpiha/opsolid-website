// =============================================================================
// In-memory rate limiter for /api/auth/* routes (Faz 7.0a).
//
// Mirrors the pattern in src/app/api/cards/[slug]/lead/route.ts: a process-
// local Map<key, timestamps[]>. Fine for single-container deploys (current
// VPS topology). When we move to multi-instance we swap the implementation
// behind these named functions for Redis or Upstash — the call sites stay
// unchanged.
//
// Two distinct limiters:
//   - hitWindow(key, max, windowMs)
//       generic IP-bucket rate limit (5/hour, 10/hour, 60/hour …)
//   - hitFailedLogin(emailKey)
//       per-email login throttle: 3 fails in 5 min → 60s lockout. Stays
//       separate so an attacker spraying many emails from one IP doesn't
//       interact with a real user's lockout window.
//
// All buckets use Date.now() timestamps and prune-on-read. The maps hold at most
// MAX_KEYS entries: a full map first drops what has expired, then what is oldest.
// =============================================================================

import { appendedClientIp } from "@/lib/opso-web/auth-ip-proof";

const MAX_KEYS = 20_000;
const MAX_KEY_LENGTH = 200;

const buckets = new Map<string, { hits: number[]; expires: number }>();
const lockouts = new Map<string, { unlockAt: number; expires: number }>();
const totals = new Map<string, { sum: number; expires: number }>();

function keep<T extends { expires: number }>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  if (map.size >= MAX_KEYS) {
    const now = Date.now();
    map.forEach((v, k) => {
      if (v.expires <= now) map.delete(k);
    });
    if (map.size >= MAX_KEYS) map.delete(map.keys().next().value as string);
  }
  map.set(key, value);
}

export interface RateLimitResult {
  ok: boolean;
  /** How many more go through in this window. */
  left?: number;
  retryAfterSeconds?: number;
}

/**
 * Sliding-window IP rate limit. Returns ok:false with retryAfterSeconds when
 * the bucket is full. Does NOT throw — caller renders the 429.
 */
export function hitWindow(
  rawKey: string,
  max: number,
  windowMs: number,
): RateLimitResult {
  const key = rawKey.slice(0, MAX_KEY_LENGTH);
  const now = Date.now();
  const fresh = (buckets.get(key)?.hits ?? []).filter((t) => now - t < windowMs);
  if (fresh.length >= max) {
    const oldest = fresh[0] ?? now;
    const retryAfterSeconds = Math.ceil((windowMs - (now - oldest)) / 1000);
    return { ok: false, retryAfterSeconds: Math.max(retryAfterSeconds, 1) };
  }
  fresh.push(now);
  keep(buckets, key, { hits: fresh, expires: now + windowMs });
  return { ok: true, left: max - fresh.length };
}

/** For amounts instead of calls, such as uploaded bytes: true while the sum within one window stays at or under `max`. */
export function withinTotal(key: string, amount: number, max: number, windowMs: number): boolean {
  const now = Date.now();
  const last = totals.get(key);
  const current = last && last.expires > now ? last : { sum: 0, expires: now + windowMs };
  if (current.sum + amount > max) return false;
  current.sum += amount;
  keep(totals, key, current);
  return true;
}

/**
 * Per-email failed-login throttle. Records a failure timestamp; if 3 happen
 * within FAIL_WINDOW we lock the email for LOCKOUT_MS, returning ok:false
 * for any further attempts (even with the right password — by design).
 *
 * Call hitFailedLogin(key) AFTER a verifyPassword:false outcome.
 * Call clearFailedLogins(key) after a successful login to reset the bucket.
 * Call isLocked(key) BEFORE doing any work, including password verify, so
 * a locked-out attacker doesn't consume CPU on argon2 verifications.
 */
const FAIL_WINDOW_MS = 5 * 60 * 1000;
const FAIL_THRESHOLD = 3;
const LOCKOUT_MS = 60 * 1000;

export function isLocked(emailKey: string): RateLimitResult {
  const unlockAt = lockouts.get(emailKey)?.unlockAt;
  if (!unlockAt) return { ok: true };
  const now = Date.now();
  if (unlockAt > now) {
    return { ok: false, retryAfterSeconds: Math.ceil((unlockAt - now) / 1000) };
  }
  lockouts.delete(emailKey);
  return { ok: true };
}

export function hitFailedLogin(emailKey: string): void {
  const now = Date.now();
  const bucket = (buckets.get("fail::" + emailKey)?.hits ?? []).filter(
    (t) => now - t < FAIL_WINDOW_MS,
  );
  bucket.push(now);
  keep(buckets, "fail::" + emailKey, { hits: bucket, expires: now + FAIL_WINDOW_MS });
  if (bucket.length >= FAIL_THRESHOLD) {
    keep(lockouts, emailKey, { unlockAt: now + LOCKOUT_MS, expires: now + LOCKOUT_MS });
    buckets.delete("fail::" + emailKey);
  }
}

export function clearFailedLogins(emailKey: string): void {
  buckets.delete("fail::" + emailKey);
  lockouts.delete(emailKey);
}

/** One IPv6 connection usually owns a whole /64, so the network counts and not the single address. */
export function ipv6Prefix64(ip: string): string {
  const [head, tail] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups: string[] = [];
  for (let i = 0; i < 4; i++) {
    const fromTail = i - (8 - t.length);
    groups.push(i < h.length ? h[i] : fromTail >= 0 ? t[fromTail] : "0");
  }
  return `${groups.map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * Who a limit counts: the address our own reverse proxy saw, which is the last entry of X-Forwarded-For. Unknown
 * callers share one bucket.
 */
export function clientIp(req: Request): string {
  const ip = appendedClientIp(req.headers);
  if (ip === null) return "unknown";
  return ip.includes(":") && !ip.startsWith("::ffff:") ? ipv6Prefix64(ip) : ip;
}
