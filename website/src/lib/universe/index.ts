/**
 * Pure geometry helpers for the optional 3D universe view: a spatial index, clustering
 * and level-of-detail selection. Nothing here creates or moves a star: every position is
 * the profile's own immutable star coordinate, and regions come only from profile data.
 */

export type UniversePoint = {
  id: string;
  x: number;
  y: number;
  z: number;
  /** ISO region code from the profile, or null when the profile has none. Never guessed. */
  region: string | null;
  category: "heritage" | "memorial";
};

export type Vec3 = { x: number; y: number; z: number };

export type SpatialIndex = {
  readonly size: number;
  readonly cellSize: number;
  /** Indices of every point within `radius` of `center`, in ascending index order. */
  query(center: Vec3, radius: number): number[];
  /** Index of the closest point within `maxRadius`, or null. Ties go to the lower index. */
  nearest(center: Vec3, maxRadius: number): number | null;
};

const cellOf = (v: number, cellSize: number) => Math.floor(v / cellSize);
const keyOf = (cx: number, cy: number, cz: number) => `${cx},${cy},${cz}`;

/** Uniform 3D grid. Build is O(n); a query touches only the cells its sphere overlaps. */
export function createSpatialIndex(points: readonly Vec3[], cellSize = 0.2): SpatialIndex {
  if (!(cellSize > 0)) throw new Error("cellSize must be positive");
  const cells = new Map<string, number[]>();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const key = keyOf(cellOf(p.x, cellSize), cellOf(p.y, cellSize), cellOf(p.z, cellSize));
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }

  function query(center: Vec3, radius: number): number[] {
    if (!(radius >= 0) || points.length === 0) return [];
    const out: number[] = [];
    const r2 = radius * radius;
    const [x0, x1] = [cellOf(center.x - radius, cellSize), cellOf(center.x + radius, cellSize)];
    const [y0, y1] = [cellOf(center.y - radius, cellSize), cellOf(center.y + radius, cellSize)];
    const [z0, z1] = [cellOf(center.z - radius, cellSize), cellOf(center.z + radius, cellSize)];
    // A huge radius would visit more cells than exist: scan the occupied cells instead.
    if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > cells.size) {
      for (let i = 0; i < points.length; i++) if (dist2(points[i], center) <= r2) out.push(i);
      return out;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        for (let cz = z0; cz <= z1; cz++) {
          const bucket = cells.get(keyOf(cx, cy, cz));
          if (!bucket) continue;
          for (const i of bucket) if (dist2(points[i], center) <= r2) out.push(i);
        }
      }
    }
    return out.sort((a, b) => a - b);
  }

  function nearest(center: Vec3, maxRadius: number): number | null {
    let best: number | null = null;
    let bestD = Infinity;
    for (const i of query(center, maxRadius)) {
      const d = dist2(points[i], center);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  return { size: points.length, cellSize, query, nearest };
}

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

/**
 * The point closest to a ray (for picking a star under the pointer), found by walking the
 * ray through the index instead of testing every point. `tolerance(t)` is the pick radius
 * at distance `t` along the ray, so the hit area can stay constant on screen.
 */
export function pickAlongRay(
  index: SpatialIndex,
  points: readonly Vec3[],
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
  tolerance: (t: number) => number,
): number | null {
  const len = Math.hypot(direction.x, direction.y, direction.z);
  if (!(len > 0) || index.size === 0) return null;
  const d = { x: direction.x / len, y: direction.y / len, z: direction.z / len };
  let best: number | null = null;
  let bestScore = Infinity;
  const step = Math.max(index.cellSize, 0.05);
  for (let t = 0; t <= maxDistance; t += step) {
    const radius = tolerance(t) + step;
    const at = { x: origin.x + d.x * t, y: origin.y + d.y * t, z: origin.z + d.z * t };
    for (const i of index.query(at, radius)) {
      const p = points[i];
      const along = (p.x - origin.x) * d.x + (p.y - origin.y) * d.y + (p.z - origin.z) * d.z;
      if (along <= 0 || along > maxDistance) continue;
      const off = Math.sqrt(Math.max(0, dist2(p, origin) - along * along));
      const limit = tolerance(along);
      if (off > limit) continue;
      // Prefer the star nearest the ray; among equals, the one nearer the viewer.
      const score = off / limit + along * 1e-3;
      if (score < bestScore || (score === bestScore && best !== null && i < best)) {
        bestScore = score;
        best = i;
      }
    }
  }
  return best;
}

export type StarCluster = {
  x: number;
  y: number;
  z: number;
  count: number;
  heritage: number;
  memorial: number;
  /** The region most members share, or null when none of them has a region. */
  region: string | null;
  /** How many members carry `region`. */
  regionCount: number;
  /** Indices into the input array, ascending. */
  members: number[];
};

/**
 * Merges stars that fall in the same grid cell into one cluster (count + centroid +
 * dominant region). Used only for drawing at far zoom: it asserts nothing about the
 * people beyond "these stars are near each other in the symbolic space".
 * Output order is deterministic and independent of input order.
 */
export function clusterStars(points: readonly UniversePoint[], cellSize: number): StarCluster[] {
  if (!(cellSize > 0)) throw new Error("cellSize must be positive");
  type Acc = {
    key: [number, number, number];
    sx: number;
    sy: number;
    sz: number;
    members: number[];
    regions: Map<string, number>;
    heritage: number;
  };
  const cells = new Map<string, Acc>();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const key: [number, number, number] = [cellOf(p.x, cellSize), cellOf(p.y, cellSize), cellOf(p.z, cellSize)];
    const id = keyOf(...key);
    let acc = cells.get(id);
    if (!acc) cells.set(id, (acc = { key, sx: 0, sy: 0, sz: 0, members: [], regions: new Map(), heritage: 0 }));
    acc.sx += p.x;
    acc.sy += p.y;
    acc.sz += p.z;
    acc.members.push(i);
    if (p.category === "heritage") acc.heritage++;
    if (p.region) acc.regions.set(p.region, (acc.regions.get(p.region) ?? 0) + 1);
  }
  return [...cells.values()]
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
    .map((acc) => {
      const count = acc.members.length;
      let region: string | null = null;
      let regionCount = 0;
      for (const [code, n] of acc.regions) {
        if (n > regionCount || (n === regionCount && region !== null && code < region)) {
          region = code;
          regionCount = n;
        }
      }
      return {
        x: acc.sx / count,
        y: acc.sy / count,
        z: acc.sz / count,
        count,
        heritage: acc.heritage,
        memorial: count - acc.heritage,
        region,
        regionCount,
        members: acc.members.sort((a, b) => a - b),
      };
    });
}

export type Lod = "clusters" | "points" | "labels";

/** Stars are drawn individually up to this many; beyond it far views use clusters. */
export const CLUSTER_THRESHOLD = 400;

/**
 * Level of detail for a camera `distance` from the centre (the star cube spans -1..1)
 * and the number of stars shown. Small sets never cluster; names appear only up close.
 */
export function lodFor(distance: number, count: number): Lod {
  if (count <= 0) return "points";
  if (count > CLUSTER_THRESHOLD && distance > 3.2) return "clusters";
  if (count <= 60) return distance <= 4.2 ? "labels" : "points";
  return distance <= 1.7 ? "labels" : "points";
}

/** Cluster cell size for a star count: more stars, finer cells, bounded cluster count. */
export function clusterCellSize(count: number): number {
  if (count > 20000) return 0.25;
  if (count > 4000) return 0.34;
  return 0.5;
}
