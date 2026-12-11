import { describe, expect, it } from "vitest";
import { starCoordinates } from "@/lib/star";
import {
  clusterCellSize,
  clusterStars,
  createSpatialIndex,
  lodFor,
  pickAlongRay,
  type UniversePoint,
} from "@/lib/universe";

/** Deterministic pseudo-random points (mulberry32), so the tests never flake. */
function make(n: number, seed = 7): UniversePoint[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const regions = ["UA-05", "UA-46", "UA-32", null];
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    x: rnd() * 2 - 1,
    y: rnd() * 2 - 1,
    z: rnd() * 2 - 1,
    region: regions[Math.floor(rnd() * regions.length)],
    category: rnd() < 0.5 ? ("heritage" as const) : ("memorial" as const),
  }));
}
const brute = (pts: UniversePoint[], c: { x: number; y: number; z: number }, r: number) =>
  pts.map((p, i) => [i, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z)] as const).filter(([, d]) => d <= r);

describe("spatial index", () => {
  it("handles empty and single-point sets", () => {
    const empty = createSpatialIndex([]);
    expect(empty.query({ x: 0, y: 0, z: 0 }, 5)).toEqual([]);
    expect(empty.nearest({ x: 0, y: 0, z: 0 }, 5)).toBeNull();
    const single = createSpatialIndex([{ x: 0.5, y: -0.5, z: 0 }]);
    expect(single.query({ x: 0.5, y: -0.5, z: 0 }, 0)).toEqual([0]);
    expect(single.nearest({ x: 0, y: 0, z: 0 }, 0.1)).toBeNull();
    expect(single.nearest({ x: 0, y: 0, z: 0 }, 1)).toBe(0);
    expect(() => createSpatialIndex([], 0)).toThrow();
  });

  it("returns exactly what a brute-force scan returns, including negative coordinates and big radii", () => {
    const pts = make(3000);
    const index = createSpatialIndex(pts, 0.2);
    for (const [c, r] of [
      [{ x: 0, y: 0, z: 0 }, 0.3],
      [{ x: -0.95, y: 0.9, z: -0.99 }, 0.25],
      [{ x: 0.4, y: -0.2, z: 0.7 }, 0.05],
      [{ x: 0, y: 0, z: 0 }, 10],
      [{ x: 5, y: 5, z: 5 }, 0.5],
    ] as const) {
      const expected = brute(pts, c, r);
      expect(index.query(c, r)).toEqual(expected.map(([i]) => i));
      const best = expected.sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
      expect(index.nearest(c, r)).toBe(best ? best[0] : null);
    }
  });

  it("picks the star under a ray, and nothing when the ray misses", () => {
    const pts = [
      { x: 0, y: 0, z: 0 },
      { x: 0.5, y: 0.5, z: 0 },
      { x: 0, y: 0, z: -0.8 },
    ];
    const index = createSpatialIndex(pts);
    const tol = () => 0.06;
    expect(pickAlongRay(index, pts, { x: 0.5, y: 0.52, z: 3 }, { x: 0, y: 0, z: -1 }, 6, tol)).toBe(1);
    expect(pickAlongRay(index, pts, { x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: -2 }, 6, tol)).toBe(0); // nearer of two on the ray
    expect(pickAlongRay(index, pts, { x: -0.6, y: 0.6, z: 3 }, { x: 0, y: 0, z: -1 }, 6, tol)).toBeNull();
    expect(pickAlongRay(index, pts, { x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 1 }, 6, tol)).toBeNull(); // behind the viewer
    expect(pickAlongRay(index, pts, { x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 0 }, 6, tol)).toBeNull();
  });
});

describe("clustering", () => {
  it("handles 0, 1 and 5 stars and keeps every star exactly once", () => {
    expect(clusterStars([], 0.5)).toEqual([]);
    const one = clusterStars(make(1), 0.5);
    expect(one).toHaveLength(1);
    expect(one[0].count).toBe(1);
    const five = make(5);
    const clusters = clusterStars(five, 0.5);
    expect(clusters.flatMap((c) => c.members).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    expect(clusters.reduce((n, c) => n + c.count, 0)).toBe(5);
    for (const c of clusters) expect(c.heritage + c.memorial).toBe(c.count);
  });

  it("puts the centroid at the mean of real star positions", () => {
    const pts: UniversePoint[] = [
      { id: "a", x: 0.1, y: 0.1, z: 0.1, region: "UA-46", category: "heritage" },
      { id: "b", x: 0.3, y: 0.2, z: 0.4, region: "UA-46", category: "memorial" },
      { id: "c", x: -0.6, y: 0.2, z: 0.4, region: null, category: "memorial" },
    ];
    const clusters = clusterStars(pts, 0.5);
    expect(clusters).toHaveLength(2);
    const pair = clusters.find((c) => c.count === 2)!;
    expect(pair.x).toBeCloseTo(0.2);
    expect(pair.y).toBeCloseTo(0.15);
    expect(pair.z).toBeCloseTo(0.25);
    expect([pair.region, pair.regionCount, pair.heritage, pair.memorial]).toEqual(["UA-46", 2, 1, 1]);
  });

  it("names a region only from profile data: none known means none shown, ties resolve alphabetically", () => {
    const at = (region: string | null, i: number): UniversePoint => ({
      id: `r${i}`,
      x: 0.1,
      y: 0.1,
      z: 0.1 + i * 0.01,
      region,
      category: "heritage",
    });
    expect(clusterStars([at(null, 0), at(null, 1)], 0.5)[0]).toMatchObject({ region: null, regionCount: 0 });
    expect(clusterStars([at("UA-46", 0), at("UA-05", 1), at(null, 2)], 0.5)[0]).toMatchObject({
      region: "UA-05",
      regionCount: 1,
    });
    expect(clusterStars([at("UA-46", 0), at("UA-05", 1), at("UA-46", 2)], 0.5)[0]).toMatchObject({
      region: "UA-46",
      regionCount: 2,
    });
  });

  it("is deterministic and independent of input order", () => {
    const pts = make(500);
    const a = clusterStars(pts, 0.4);
    const shuffled = [...pts].reverse();
    const b = clusterStars(shuffled, 0.4);
    const shape = (cs: ReturnType<typeof clusterStars>, src: UniversePoint[]) =>
      cs.map((c) => [
        c.count,
        c.region,
        c.regionCount,
        c.members
          .map((i) => src[i].id)
          .sort()
          .join("|"),
        c.x.toFixed(9),
        c.y.toFixed(9),
        c.z.toFixed(9),
      ]);
    expect(shape(b, shuffled)).toEqual(shape(a, pts));
    expect(clusterStars(pts, 0.4)).toEqual(a);
  });

  it("scales to 50,000 stars", () => {
    const pts = make(50_000, 99);
    const start = performance.now();
    const index = createSpatialIndex(pts, 0.1);
    const clusters = clusterStars(pts, clusterCellSize(pts.length));
    for (let i = 0; i < 200; i++) index.nearest(pts[i * 13], 0.05);
    const picked = pickAlongRay(index, pts, { x: 0.1, y: 0.2, z: 4 }, { x: 0, y: 0, z: -1 }, 8, (t) => 0.004 * t);
    const ms = performance.now() - start;
    expect(index.size).toBe(50_000);
    expect(clusters.reduce((n, c) => n + c.count, 0)).toBe(50_000);
    expect(clusters.length).toBeLessThanOrEqual(8 ** 3); // 2 / 0.25 cells per axis
    expect(picked === null || (picked >= 0 && picked < 50_000)).toBe(true);
    expect(ms).toBeLessThan(3000); // generous: typically well under 300 ms
  });

  it("works on real star coordinates, which stay inside the cube", () => {
    const pts: UniversePoint[] = Array.from({ length: 200 }, (_, i) => {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      return { id, ...starCoordinates(id), region: null, category: "heritage" as const };
    });
    const clusters = clusterStars(pts, 0.5);
    expect(clusters.reduce((n, c) => n + c.count, 0)).toBe(200);
    for (const c of clusters) for (const v of [c.x, c.y, c.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });
});

describe("level of detail", () => {
  it("never clusters a small set and shows names only up close", () => {
    expect(lodFor(3.4, 0)).toBe("points");
    expect(lodFor(3.4, 1)).toBe("labels");
    expect(lodFor(3.4, 5)).toBe("labels");
    expect(lodFor(7, 5)).toBe("points");
    expect(lodFor(8, 400)).toBe("points");
    expect(lodFor(3.4, 300)).toBe("points");
    expect(lodFor(1.5, 300)).toBe("labels");
  });

  it("clusters large sets from far away and resolves them as the camera approaches", () => {
    expect(lodFor(6, 50_000)).toBe("clusters");
    expect(lodFor(3.3, 50_000)).toBe("clusters");
    expect(lodFor(2.5, 50_000)).toBe("points");
    expect(lodFor(1.2, 50_000)).toBe("labels");
    expect(clusterCellSize(100)).toBeGreaterThan(clusterCellSize(50_000));
  });
});
