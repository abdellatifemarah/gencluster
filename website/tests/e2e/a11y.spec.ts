import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pages = [
  "/uk",
  "/uk/heritage",
  "/uk/memorial",
  "/uk/memory",
  "/uk/people/ivan-franko",
  "/uk/submit",
  "/uk/sign-in",
  "/uk/about",
  "/uk/privacy",
  "/uk/contact",
  "/en",
  "/en/people/ivan-franko",
  "/en/submit",
  "/uk/family",
  "/en/family",
  "/uk/family/join",
];

for (const path of pages) {
  test(`axe: no WCAG A/AA violations (including contrast) on ${path}`, async ({ page }) => {
    await page.goto(path);
    if (path === "/uk" || path === "/en") {
      await expect(page.getByTestId("hero")).toHaveAttribute("data-mode", "animated", { timeout: 20_000 });
      await page.getByTestId("hero-pause").click();
    }
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const summary = results.violations.map(
      (v) =>
        `${v.id} (${v.nodes.length}): ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ")}`,
    );
    expect(summary).toEqual([]);
  });
}

test("the hero stops while the tab is hidden and does not skip ahead afterwards", async ({ page }) => {
  await page.goto("/uk");
  await expect(page.getByTestId("hero")).toHaveAttribute("data-mode", "animated", { timeout: 20_000 });
  await page.evaluate(() => window.__gcHero!.seek(2000));
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await page.waitForTimeout(300);
  const t0 = (await page.evaluate(() => window.__gcHero!.state().t)) as number;
  await page.waitForTimeout(2500);
  const t1 = (await page.evaluate(() => window.__gcHero!.state().t)) as number;
  expect(t1 - t0).toBeLessThan(120); // frozen while hidden
  await setHidden(false);
  await page.waitForTimeout(500);
  const t2 = (await page.evaluate(() => window.__gcHero!.state().t)) as number;
  expect(t2).toBeGreaterThan(t1);
  expect(t2 - t1).toBeLessThan(1500); // resumed from where it stopped
});
