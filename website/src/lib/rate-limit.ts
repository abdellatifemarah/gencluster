import "server-only";

/**
 * Small in-memory limiter for unauthenticated actions (sign-in link requests).
 * It protects a single server instance only; a multi-instance deployment must also
 * enable rate limiting at the platform edge and in Supabase Auth settings.
 */
const hits = new Map<string, { count: number; reset: number }>();

export function allowRequest(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const entry = hits.get(key);
  if (!entry || entry.reset <= now) {
    hits.set(key, { count: 1, reset: now + windowMs });
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    }
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}
