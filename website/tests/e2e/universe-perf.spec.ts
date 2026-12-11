import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Performance record for the optional 3D universe (Phase 2). Opt-in, because it takes
 * minutes and measures rather than gates:
 *   UNIVERSE_PERF=1 npx playwright test -c playwright.universe.config.ts universe-perf
 * The stars are synthetic points generated here, in the test page only. Nothing like them
 * exists in the application or its data. Results go to docs/performance-phase2.json.
 */
test.skip(!process.env.UNIVERSE_PERF, "set UNIVERSE_PERF=1 to record 3D universe performance");

const VIEWPORTS = [
  { width: 1536, height: 864 },
  { width: 390, height: 844 },
];
const COUNTS = [5_000, 20_000, 50_000];
const CLUSTER_THRESHOLD = 400; // src/lib/universe: larger sets are clustered when seen from afar
const MEASURE_MS = 4_000;

type Row = {
  viewport: string;
  stars: number;
  mode: "far" | "near";
  lod: string;
  fps: number;
  worstFrameMs: number;
  frames: number;
  clusters: number;
};
const results: Row[] = [];
let userAgent = "";
let renderer = "";

const state = (page: Page) => page.evaluate(() => window.__gcUniverse!.state());

test.afterAll(() => {
  if (results.length === 0) return;
  const file = path.resolve(__dirname, "../../docs/performance-phase2.json");
  const report = {
    generatedAt: new Date().toISOString(),
    note: "Synthetic test points, generated in the browser by tests/e2e/universe-perf.spec.ts. Not application data.",
    userAgent,
    renderer,
    measureMs: MEASURE_MS,
    results,
  };
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
});

for (const viewport of VIEWPORTS) {
  for (const count of COUNTS) {
    test(`3D universe with ${count} stars at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(viewport);
      await page.goto("/uk/memory");
      await page.getByTestId("universe-3d-button").click();
      await expect(page.getByTestId("universe-view")).toHaveAttribute("data-mode", "3d");
      await expect(page.locator(".universe3d-stage canvas")).toBeVisible({ timeout: 20_000 });
      await expect.poll(async () => (await state(page)).mode, { timeout: 20_000 }).toBe("3d");

      // Deterministic points across the same -1..1 cube that real star coordinates use.
      await page.evaluate((n) => {
        let seed = 0x9e3779b9 ^ n;
        const rnd = () => {
          seed = (seed + 0x6d2b79f5) | 0;
          let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const list = Array.from({ length: n }, (_, i) => ({
          id: `perf-${i}`,
          slug: `perf-${i}`,
          name: `Test star ${i}`,
          x: rnd() * 2 - 1,
          y: rnd() * 2 - 1,
          z: rnd() * 2 - 1,
          region: null,
          category: i % 3 === 0 ? ("heritage" as const) : ("memorial" as const),
        }));
        window.__gcUniverse!.setStars!(list);
      }, count);
      await expect
        .poll(
          async () => {
            const s = await state(page);
            return s.mode === "3d" ? s.points : -1;
          },
          { timeout: 30_000 },
        )
        .toBe(count);

      const stage = page.locator(".universe3d-stage");
      await stage.scrollIntoViewIfNeeded();
      await stage.focus();
      const record = async (mode: "far" | "near") => {
        const m = await page.evaluate((ms) => window.__gcUniverse!.measure!(ms), MEASURE_MS);
        const s = await state(page);
        expect(s.points).toBe(count);
        expect(m.fps).toBeGreaterThan(5);
        results.push({
          viewport: `${viewport.width}x${viewport.height}`,
          stars: count,
          mode,
          lod: s.lod,
          ...m,
          clusters: s.clusters,
        });
        return s;
      };

      // Far: the start distance. Large sets are drawn as clusters here.
      await page.keyboard.press("0");
      await page.waitForTimeout(300);
      const far = await record("far");
      if (count > CLUSTER_THRESHOLD) {
        expect(far.lod).toBe("clusters");
        expect(far.clusters).toBeGreaterThan(0);
        expect(far.clusters).toBeLessThan(count);
      }

      // Near: four zoom steps in, where every star is drawn individually with name labels.
      for (let i = 0; i < 4; i++) await page.keyboard.press("+");
      await page.waitForTimeout(300);
      const near = await record("near");
      expect(near.lod).not.toBe("clusters");

      const ua = await page.evaluate(() => navigator.userAgent);
      userAgent = ua;
      renderer = near.renderer;
    });
  }
}
