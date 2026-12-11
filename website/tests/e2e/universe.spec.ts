import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Optional 3D universe. Run with: npx playwright test -c playwright.universe.config.ts */

const view = (page: Page) => page.getByTestId("universe-view");
const state = (page: Page) => page.evaluate(() => window.__gcUniverse!.state());
const axe = async (page: Page) => {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations.map(
    (v) =>
      `${v.id} (${v.nodes.length}): ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(" | ")}`,
  );
};
async function open3d(page: Page) {
  await page.getByTestId("universe-3d-button").click();
  await expect(view(page)).toHaveAttribute("data-mode", "3d");
  await expect(page.locator(".universe3d-stage canvas")).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await state(page)).mode, { timeout: 20_000 }).toBe("3d");
}

test("the flat map is the default and the list stays the equivalent", async ({ page }) => {
  await page.goto("/uk/memory");
  await expect(view(page)).toHaveAttribute("data-mode", "2d");
  await expect(page.getByTestId("universe-2d")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("universe-3d-button")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".star-map a")).toHaveCount(5);
  await expect(page.locator(".universe3d-stage")).toHaveCount(0);
  await expect(page.locator(".person-card")).toHaveCount(5);
  expect((await state(page)).mode).toBe("2d");
});

test("3D shows one star per published profile and can be driven without a mouse", async ({ page }) => {
  await page.goto("/uk/memory");
  await open3d(page);
  const s = await state(page);
  expect(s.points).toBe(5);
  expect(s.clusters).toBeGreaterThan(0);
  expect(s.clusters).toBeLessThanOrEqual(5);
  expect(s.lod).toBe("labels"); // five stars are never clustered
  expect(s.renderer).not.toBe("");
  await expect(page.locator(".person-card")).toHaveCount(5); // list unchanged
  await expect(page.locator(".universe-label:not([hidden])").first()).toBeVisible();

  // The picture really changes when the view is turned from the keyboard.
  const stage = page.locator(".universe3d-stage");
  await stage.focus();
  await page.keyboard.press("0");
  await page.waitForTimeout(300);
  const before = await stage.screenshot();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("+");
  await page.waitForTimeout(400);
  expect((await stage.screenshot()).equals(before)).toBe(false);

  await page.getByRole("button", { name: "Віддалити" }).click();
  await page.getByRole("button", { name: "Скинути вигляд" }).click();
  await page.getByTestId("universe-2d").click();
  await expect(view(page)).toHaveAttribute("data-mode", "2d");
  await expect(page.locator(".star-map a")).toHaveCount(5);
  expect((await state(page)).mode).toBe("2d");
});

test("selecting a star offers a link to that person's page", async ({ page }) => {
  await page.goto("/en/memory");
  await open3d(page);
  const stage = page.locator(".universe3d-stage");
  await stage.focus();
  await page.keyboard.press("0"); // stops the idle drift so labels hold still
  await page.waitForTimeout(400);
  const label = page.locator(".universe-label:not([hidden])").first();
  const name = (await label.textContent())!;
  const box = (await label.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y - 12); // the star sits just above its name
  const card = page.getByTestId("universe-selection");
  await expect(card).toContainText(name);
  await card.getByRole("link", { name: "Open page" }).click();
  await expect(page).toHaveURL(/\/en\/people\/[a-z-]+$/);
  await expect(page.locator("h1")).toContainText(name);
});

test("reduced motion keeps the flat map and explains why 3D is off", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/uk/memory");
  await expect(page.getByTestId("universe-3d-button")).toBeDisabled();
  await expect(page.getByTestId("universe-blocked")).toContainText("зменшення руху");
  await expect(view(page)).toHaveAttribute("data-mode", "2d");
  await expect(page.locator(".star-map a")).toHaveCount(5);
  await context.close();
});

test("without WebGL the 3D button falls back to the map", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (HTMLCanvasElement.prototype as any).getContext = function (type: string, ...rest: unknown[]) {
      if (type.startsWith("webgl")) return null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (original as any).call(this, type, ...rest);
    };
  });
  const page = await context.newPage();
  await page.goto("/en/memory");
  await page.getByTestId("universe-3d-button").click();
  await expect(page.getByTestId("universe-blocked")).toContainText("isn’t available");
  await expect(view(page)).toHaveAttribute("data-mode", "2d");
  await expect(page.locator(".star-map a")).toHaveCount(5);
  await context.close();
});

for (const width of [390, 1440]) {
  test(`no horizontal scroll at ${width}px in either mode`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await page.goto("/uk/memory");
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await open3d(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
    const stage = (await page.locator(".universe3d-stage").boundingBox())!;
    expect(stage.x + stage.width).toBeLessThanOrEqual(width);
  });
}

for (const path of ["/uk/memory", "/en/memory"]) {
  test(`axe: no WCAG A/AA violations in map and 3D modes on ${path}`, async ({ page }) => {
    await page.goto(path);
    expect(await axe(page)).toEqual([]);
    await open3d(page);
    await page.locator(".universe3d-stage").focus();
    await page.keyboard.press("0");
    await page.waitForTimeout(300);
    expect(await axe(page)).toEqual([]);
  });
}
