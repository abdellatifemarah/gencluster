import { createHash } from "node:crypto";

/**
 * Star DNA v1 — the TypeScript twin of `public.star_coordinates()` in
 * supabase/migrations/0001_schema.sql. A test asserts both produce the same numbers.
 *
 * Input is only the immutable profile UUID plus a version namespace, so corrected
 * names or dates never move a star and no private detail is ever hashed. The
 * coordinates are symbolic: they are not astronomy and say nothing about kinship.
 */
export const STAR_NAMESPACE = "gencluster:star:v1";

export type StarPoint = { x: number; y: number; z: number };

export function starCoordinates(id: string, attempt = 0): StarPoint {
  const digest = createHash("sha256").update(`${STAR_NAMESPACE}:${id.toLowerCase()}:${attempt}`, "utf8").digest();
  const chunk = (offset: number) => digest.readUInt32BE(offset) / 2147483648 - 1;
  return { x: chunk(0), y: chunk(4), z: chunk(8) };
}

/** Assigns coordinates to many ids, retrying deterministically on the (unlikely) collision. */
export function assignStars(ids: string[]): Map<string, StarPoint> {
  const taken = new Set<string>();
  const out = new Map<string, StarPoint>();
  for (const id of ids) {
    let attempt = 0;
    let p = starCoordinates(id, attempt);
    while (taken.has(`${p.x},${p.y},${p.z}`)) {
      attempt += 1;
      if (attempt > 32) throw new Error("star_collision_unresolved");
      p = starCoordinates(id, attempt);
    }
    taken.add(`${p.x},${p.y},${p.z}`);
    out.set(id, p);
  }
  return out;
}
