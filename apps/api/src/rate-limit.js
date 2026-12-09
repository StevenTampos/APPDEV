import { createHash } from 'node:crypto';

const WINDOW_MS = 15 * 60 * 1000;
export function createIpRateLimiter({ limit, message = 'Too many requests. Try again later.', clock = () => Date.now() }) {
  const buckets = new Map();
  return (req, _res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = clock();
    let bucket = buckets.get(key);
    if (!bucket || bucket.expiresAt <= now) bucket = { count: 0, expiresAt: now + WINDOW_MS };
    bucket.count += 1;
    buckets.set(key, bucket);
    if (buckets.size > 10000) for (const [ip, state] of buckets) if (state.expiresAt <= now) buckets.delete(ip);
    if (bucket.count > limit) return next(Object.assign(new Error(message), { status: 429, code: 'RATE_LIMITED' }));
    next();
  };
}

// Counts only failed attempts per key (IP + username), so successful logins never lock anyone out.
export function createFailureLimiter({ limit, clock = () => Date.now() }) {
  const failures = new Map();
  const current = (key) => {
    const entry = failures.get(key);
    if (entry && entry.expiresAt <= clock()) { failures.delete(key); return null; }
    return entry || null;
  };
  return {
    blocked: (key) => (current(key)?.count || 0) >= limit,
    fail(key) {
      const entry = current(key) || { count: 0, expiresAt: clock() + WINDOW_MS };
      entry.count += 1;
      failures.set(key, entry);
      if (failures.size > 10000) for (const [k, state] of failures) if (state.expiresAt <= clock()) failures.delete(k);
    },
    clear: (key) => { failures.delete(key); }
  };
}

export function hashReferenceToken(reference) {
  return createHash('sha256').update(reference).digest('hex');
}
