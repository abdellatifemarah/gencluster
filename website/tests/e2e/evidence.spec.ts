import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Produces the review evidence kept in docs/: reference-size screenshots, a recording of
 * one full cycle plus a manual selection, and measured frame rates. Numbers are written
 * exactly as measured on the machine that ran the test.
 */
const docs = path.resolve(__dirname, "../../docs");
const ready = { timeout: 20_000 };

test("screenshots at the reference sizes", async ({ page }) => {
  for (const [name, width, height, url] of [
    ["home-1536x864-uk", 1536, 864, "/uk"],
    ["home-1536x864-en", 1536, 864, "/en"],
    ["home-1440x900-uk", 1440, 900, "/uk"],
    ["home-768x1024-uk", 768, 1024, "/uk"],
    ["home-390x844-uk", 390, 844, "/uk"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(url);
    await expect(page.getByTestId("hero")).toHaveAttribute("data-mode", "animated", ready);
    await page.getByTestId("hero-pause").click();
    await page.evaluate(() => window.__gcHero!.seek(7000));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(docs, "screenshots", `${name}.png`) });
    if (name === "home-1536x864-uk") {
      for (const [label, ms] of [
        ["sphere", 700],
        ["converging", 3400],
      ] as const) {
        await page.evaluate((t) => window.__gcHero!.seek(t), ms);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(docs, "screenshots", `home-1536x864-${label}.png`) });
      }
    }
    if (width === 390)
      await page.screenshot({ path: path.join(docs, "screenshots", "home-390-full.png"), fullPage: true });
  }
  for (const [name, url] of [
    ["heritage-1440", "/uk/heritage"],
    ["memorial-empty-1440", "/uk/memorial"],
    ["memory-1440", "/uk/memory"],
    ["profile-1440", "/uk/people/ivan-franko"],
    ["submit-demo-1440", "/uk/submit"],
  ] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url);
    await page.screenshot({ path: path.join(docs, "screenshots", `${name}.png`), fullPage: true });
  }
});

test("recording: one full cycle and a manual selection", async ({ browser }) => {
  test.setTimeout(90_000);
  const dir = path.join(docs, "recordings");
  const context = await browser.newContext({
    viewport: { width: 1536, height: 864 },
    recordVideo: { dir, size: { width: 1536, height: 864 } },
  });
  const page = await context.newPage();
  await page.goto("/uk");
  await expect(page.getByTestId("hero")).toHaveAttribute("data-mode", "animated", ready);
  await page.waitForTimeout(17_500); // hold -> disperse -> sphere -> next portrait forms and holds
  await page.getByTestId("hero-thumb-taras-shevchenko").click();
  await page.waitForTimeout(10_000);
  const video = page.video();
  await context.close();
  const target = path.join(dir, "hero-cycle-and-selection.webm");
  fs.rmSync(target, { force: true });
  fs.renameSync(await video!.path(), target);
  expect(fs.statSync(target).size).toBeGreaterThan(100_000);
});

test("measured frame rate", async ({ page }) => {
  test.setTimeout(90_000);
  const results: Record<string, unknown>[] = [];
  for (const [label, width, height] of [
    ["desktop 1536x864", 1536, 864],
    ["phone-sized viewport 390x844 (desktop hardware, not a real phone)", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/uk");
    await expect(page.getByTestId("hero")).toHaveAttribute("data-mode", "animated", ready);
    await page.evaluate(() => window.__gcHero!.seek(1200));
    const m = await page.evaluate(
      () =>
        new Promise<{ frames: number; ms: number; worstGapMs: number }>((resolve) => {
          const start = performance.now();
          let frames = 0;
          let last = start;
          let worst = 0;
          const tick = (now: number) => {
            frames++;
            worst = Math.max(worst, now - last);
            last = now;
            if (now - start >= 6000) resolve({ frames, ms: now - start, worstGapMs: Math.round(worst) });
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    const state = await page.evaluate(() => window.__gcHero!.state());
    results.push({
      viewport: label,
      points: state.points,
      averageFps: Math.round((m.frames / m.ms) * 10000) / 10,
      worstFrameGapMs: m.worstGapMs,
      webglRenderer: state.renderer,
    });
  }
  const out = {
    measuredAt: new Date().toISOString(),
    browser: `${test.info().project.name || "chrome"} headless, ${await page.evaluate(() => navigator.userAgent)}`,
    note: "Window covering sphere -> converge -> hold (6 s). Measured on the development machine only; no real phone or other browser was tested.",
    results,
  };
  fs.writeFileSync(path.join(docs, "performance.json"), JSON.stringify(out, null, 2) + "\n");
  expect(results).toHaveLength(2);
});
