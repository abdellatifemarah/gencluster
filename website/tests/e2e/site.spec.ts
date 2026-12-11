import { expect, test, type Page } from "@playwright/test";

const hero = (page: Page) => page.getByTestId("hero");
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const morph = async (page: Page) => Number(await hero(page).getAttribute("data-morph"));

async function openHome(page: Page, path = "/uk") {
  await page.goto(path);
  await expect(hero(page)).toHaveAttribute("data-mode", "animated", { timeout: 20_000 });
}

test.describe("homepage hero", () => {
  test("runs sphere -> portrait -> sphere and moves on to the next person", async ({ page }) => {
    await openHome(page);
    // The page opens on the approved still: Lesya Ukrainka, fully formed.
    await expect(hero(page)).toHaveAttribute("data-slug", "lesya-ukrainka");
    await expect(hero(page)).toHaveAttribute("data-phase", "portrait");
    await expect(page.getByTestId("hero-count")).toContainText("01 / 05");

    for (const phase of ["dispersing", "sphere", "converging", "portrait"]) {
      await expect(hero(page)).toHaveAttribute("data-phase", phase, { timeout: 15_000 });
      if (phase === "sphere") {
        // The person changes only here, with every particle on the sphere.
        await expect(hero(page)).toHaveAttribute("data-slug", "ivan-franko");
        expect(await morph(page)).toBe(0);
      }
    }
    await expect(page.locator(".hero-name")).toHaveText("Іван Франко");
    await expect(page.getByTestId("hero-count")).toContainText("02 / 05");
  });

  test("particles really move between frames while converging", async ({ page }) => {
    await openHome(page);
    await page.getByTestId("hero-pause").click();
    const shot = async (ms: number) => {
      await page.evaluate((t) => window.__gcHero!.seek(t), ms);
      await page.waitForTimeout(250);
      return page.locator(".hero-canvas").screenshot();
    };
    const [a, b, c] = [await shot(2200), await shot(3300), await shot(4400)];
    expect(a.equals(b)).toBe(false);
    expect(b.equals(c)).toBe(false);
  });

  test("pause freezes the animation and play resumes it", async ({ page }) => {
    await openHome(page);
    await page.evaluate(() => window.__gcHero!.seek(2000));
    const pause = page.getByTestId("hero-pause");
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    const frozen = await page.evaluate(() => window.__gcHero!.state().t);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.__gcHero!.state().t)).toBe(frozen);
    await pause.click();
    await page.waitForTimeout(400);
    const after = (await page.evaluate(() => window.__gcHero!.state().t)) as number;
    expect(after).toBeGreaterThan(frozen as number);
    expect(after - (frozen as number)).toBeLessThan(1500); // resumed, did not skip ahead
  });

  test("selecting a portrait goes through the sphere without a jump", async ({ page }) => {
    await openHome(page);
    await page.getByTestId("hero-thumb-vasyl-stus").click();
    await expect(hero(page)).toHaveAttribute("data-pending", "4");
    await expect(hero(page)).toHaveAttribute("data-slug", "lesya-ukrainka"); // old face until dispersed
    expect(await morph(page)).toBeGreaterThan(0.85);
    await expect(hero(page)).toHaveAttribute("data-slug", "vasyl-stus", { timeout: 8000 });
    await expect(hero(page)).toHaveAttribute("data-phase", "sphere");
    await expect(page.getByTestId("hero-thumb-vasyl-stus")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".hero-name")).toHaveText("Василь Стус");
    await expect(page.locator(".hero-years")).toHaveText("1938 — 1985");
  });

  test("previous / next and the keyboard work", async ({ page }) => {
    await openHome(page);
    await page.evaluate(() => window.__gcHero!.seek(300)); // sphere: switches at once
    await page.getByTestId("hero-next").click();
    await expect(hero(page)).toHaveAttribute("data-slug", "ivan-franko");
    await page.evaluate(() => window.__gcHero!.seek(300));
    await page.getByTestId("hero-prev").click();
    await page.evaluate(() => window.__gcHero!.seek(300));
    await page.getByTestId("hero-prev").click();
    await expect(hero(page)).toHaveAttribute("data-slug", "mykhailo-hrushevsky");

    await page.evaluate(() => window.__gcHero!.seek(300));
    await page.getByTestId("hero-thumb-taras-shevchenko").focus();
    await page.keyboard.press("Enter");
    await expect(hero(page)).toHaveAttribute("data-slug", "taras-shevchenko");
    await page.evaluate(() => window.__gcHero!.seek(300));
    await page.keyboard.press("ArrowRight");
    await expect(hero(page)).toHaveAttribute("data-slug", "mykhailo-hrushevsky");
  });

  test("the surrounding page does not move while the hero changes", async ({ page }) => {
    await openHome(page);
    const fixed = [
      ".site-header",
      ".hero-title",
      ".hero-cta",
      ".hero-cards",
      ".hero-selector li:nth-child(1)",
      ".hero-selector li:nth-child(5)",
      ".hero-pager",
      ".hero-scroll",
      ".hero-eyebrow",
    ];
    const boxes = () => Promise.all(fixed.map((s) => page.locator(s).first().boundingBox()));
    await page.getByTestId("hero-pause").click();
    const atPortrait = await boxes();
    await page.evaluate(() => window.__gcHero!.seek(3000));
    await page.waitForTimeout(200);
    expect(await boxes()).toEqual(atPortrait);
    await page.getByTestId("hero-pause").click();
    await page.evaluate(() => window.__gcHero!.seek(100));
    await page.getByTestId("hero-thumb-mykhailo-hrushevsky").click();
    await expect(page.locator(".hero-name")).toHaveText("Михайло Грушевський");
    expect(await boxes()).toEqual(atPortrait);
  });

  test("reduced motion shows a static portrait with manual navigation", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1536, height: 864 } });
    const page = await context.newPage();
    await page.goto("/uk");
    await expect(hero(page)).toHaveAttribute("data-mode", "static");
    await expect(page.locator(".hero-canvas")).toBeHidden();
    await expect(page.locator(".hero-portrait")).toBeVisible();
    await expect(page.getByTestId("hero-pause")).toHaveCount(0);
    await page.getByTestId("hero-next").click();
    await expect(hero(page)).toHaveAttribute("data-slug", "ivan-franko");
    await expect(page.locator(".hero-portrait")).toHaveAttribute("src", /ivan-franko/);
    await page.getByTestId("hero-thumb-taras-shevchenko").click();
    await expect(page.locator(".hero-name")).toHaveText("Тарас Шевченко");
    await context.close();
  });

  test("falls back to the static portrait when WebGL is unavailable", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1536, height: 864 } });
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
    await page.goto("/uk");
    await expect(hero(page)).toHaveAttribute("data-mode", "static", { timeout: 20_000 });
    await expect(page.locator(".hero-portrait")).toBeVisible();
    await page.getByTestId("hero-next").click();
    await expect(hero(page)).toHaveAttribute("data-slug", "ivan-franko");
    await context.close();
  });

  test("plays no audio or video and every hero link leads somewhere real", async ({ page }) => {
    await openHome(page);
    expect(await page.locator("audio, video").count()).toBe(0);
    for (const [name, url] of [
      ["Відкрити всесвіт пам’яті", "/uk/memory"],
      ["Історії видатних особистостей", "/uk/heritage"],
      ["Пам’ять про людей, яких забрала війна", "/uk/memorial"],
    ]) {
      await page.goto("/uk");
      await page.getByRole("link", { name, exact: false }).first().click();
      await expect(page).toHaveURL(new RegExp(`${url}$`));
      await expect(page.locator("h1")).toBeVisible();
    }
  });
});

test.describe("languages", () => {
  test("Ukrainian by default; English persists and translates the interface; old /ru links still work", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/uk$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await page.goto("/uk/people/ivan-franko");
    await page.getByTestId("lang-en").click();
    await expect(page).toHaveURL(/\/en\/people\/ivan-franko$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toContainText("Ivan Franko");
    await expect(page.getByTestId("born")).toHaveText("27 August 1856");
    await page.getByRole("link", { name: "Universe of memory" }).click();
    await expect(page).toHaveURL(/\/en\/memory$/);
    await page.goto("/"); // remembered
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator(".hero-title")).toContainText("who shaped");
    await expect(page.locator("main")).not.toContainText(/[А-Яа-яІіЇїЄє]/);
    await page.goto("/heritage?q=x");
    await expect(page).toHaveURL(/\/en\/heritage\?q=x$/);
    await expect(page.getByRole("status")).toHaveText("Nothing matches your search.");
    await page.goto("/ru/people/ivan-franko");
    await expect(page).toHaveURL(/\/en\/people\/ivan-franko$/);
    await page.getByTestId("lang-uk").click();
    await expect(page.locator("h1")).toContainText("Іван Франко");
  });

  test("unknown pages get a localized 404", async ({ page }) => {
    for (const path of ["/uk/people/nobody-here", "/uk/no-such-page"]) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.locator("h1")).toHaveText("Сторінку не знайдено");
    }
    await page.goto("/en/people/nobody-here");
    await expect(page.locator("h1")).toHaveText("Page not found");
  });
});

test.describe("directories and profiles", () => {
  test("heritage search and filters", async ({ page }) => {
    await page.goto("/uk/heritage");
    await expect(page.locator(".person-card")).toHaveCount(5);
    await page.getByRole("searchbox", { name: "Пошук за ім’ям" }).fill("франк");
    await page.getByRole("button", { name: "Шукати" }).click();
    await expect(page).toHaveURL(/q=/);
    await expect(page.locator(".person-card")).toHaveCount(1);
    await expect(page.locator(".person-card h2")).toHaveText("Іван Франко");
    await page.goto("/uk/heritage?region=UA-05");
    await expect(page.locator(".person-card h2")).toHaveText("Василь Стус");
    await page.goto("/uk/heritage?from=1920&to=1990");
    await expect(page.locator(".person-card")).toHaveCount(2);
    await page.goto("/uk/heritage?q=%25");
    await expect(page.locator(".person-card")).toHaveCount(0);
    await page.goto("/uk/heritage?q=<script>alert(1)</script>&region=bogus&from=abc");
    await expect(page.getByRole("status")).toHaveText("За цим запитом нічого не знайдено.");
  });

  test("the memorial is separate and honestly empty", async ({ page }) => {
    await page.goto("/uk/memorial");
    await expect(page.getByTestId("memorial-empty")).toBeVisible();
    await expect(page.locator(".person-card")).toHaveCount(0);
    await page.getByRole("link", { name: "Створити сторінку пам’яті" }).click();
    await expect(page).toHaveURL(/\/uk\/submit$/);
    await page.goto("/uk/memory?category=memorial");
    await expect(page.locator(".person-card")).toHaveCount(0);
  });

  test("the memory page has a star map and an equivalent list", async ({ page }) => {
    await page.goto("/uk/memory");
    await expect(page.locator(".star-map a")).toHaveCount(5);
    await expect(page.locator(".person-card")).toHaveCount(5);
    await page.locator(".star-map a", { hasText: "Василь Стус" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/uk\/people\/vasyl-stus$/);
  });

  test("a profile shows dates, sources, labelled demo art and only approved links", async ({ page }) => {
    await page.goto("/uk/people/ivan-franko");
    await expect(page.locator("h1")).toContainText("Іван Франко");
    await expect(page.getByTestId("born")).toHaveText("27 серпня 1856");
    await expect(page.getByTestId("died")).toHaveText("28 травня 1916");
    await expect(page.locator(".profile-art figcaption")).toContainText("не документальна фотографія");
    await expect(page.locator(".profile-art img")).toHaveAttribute("alt", /демонстраційне художнє зображення/);
    await expect(page.getByTestId("relations").locator("li")).toHaveCount(2);
    await expect(page.locator(".constellation svg")).toBeVisible();
    const star = await page.getByTestId("star").textContent();
    await page.reload();
    expect(await page.getByTestId("star").textContent()).toBe(star); // the star never moves
    await page.getByTestId("relations").getByRole("link", { name: "Леся Українка" }).click();
    await expect(page).toHaveURL(/\/uk\/people\/lesya-ukrainka$/);
    await page.getByRole("link", { name: "Запропонувати виправлення" }).click();
    await expect(page).toHaveURL(/kind=correction&profile=lesya-ukrainka/);
    await expect(page.getByLabel("Адреса сторінки (ідентифікатор)")).toHaveValue("lesya-ukrainka");
  });
});

test.describe("demo mode never fakes a write", () => {
  test("submit, sign-in, account and admin say the backend is not connected", async ({ page }) => {
    await page.goto("/uk");
    await expect(page.getByTestId("demo-banner")).toBeVisible();
    await page.goto("/uk/submit");
    await expect(page.getByTestId("backend-off")).toBeVisible();
    await expect(page.locator("form.form fieldset")).toHaveAttribute("disabled", "");
    await expect(page.getByRole("button", { name: "Надіслати на модерацію" })).toBeDisabled();
    await page.goto("/uk/sign-in");
    await expect(page.getByTestId("backend-off")).toBeVisible();
    await expect(page.getByLabel("Електронна пошта")).toBeDisabled();
    for (const path of ["/uk/account", "/uk/admin"]) {
      await page.goto(path);
      await expect(page.getByTestId("backend-off")).toBeVisible();
      await expect(page.locator("form")).toHaveCount(0);
    }
  });

  test("legal pages carry the full policy and terms, and the contact page admits it has no address yet", async ({
    page,
  }) => {
    for (const path of ["/uk/privacy", "/en/privacy", "/uk/terms", "/en/terms"]) {
      await page.goto(path);
      await expect(page.getByTestId("legal-draft")).toHaveCount(0);
      expect(await page.getByTestId("legal-text").locator("h2").count()).toBeGreaterThanOrEqual(10);
      expect((await page.getByTestId("legal-text").innerText()).length).toBeGreaterThan(3000);
    }
    await page.goto("/en/privacy");
    await expect(page.getByTestId("legal-text")).toContainText("12 December 2026");
    await expect(page.getByTestId("legal-text")).toContainText("Ukrainian Parliament Commissioner for Human Rights");
    await page.goto("/uk/contact");
    await expect(page.getByTestId("contact-missing")).toBeVisible();
    await page.goto("/uk/about");
    await expect(page.locator("h1")).toHaveText("Про проєкт");
  });
});

test.describe("responsive and keyboard", () => {
  for (const width of [390, 768, 1180, 1280, 1366, 1440, 1536]) {
    test(`no horizontal scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      for (const path of [
        "/uk",
        "/en",
        "/en/people/lesya-ukrainka",
        "/uk/heritage",
        "/uk/memory",
        "/uk/people/lesya-ukrainka",
        "/uk/submit?kind=correction",
        "/uk/about",
      ]) {
        await page.goto(path);
        expect(await overflowX(page), `${path} @ ${width}`).toBeLessThanOrEqual(0);
        // The page clips horizontal overflow, so also check that the header's last item fits.
        const right = await page.evaluate(() => {
          const el = document.querySelector(".account-link, .menu-toggle");
          const visible = [...document.querySelectorAll<HTMLElement>(".account-link, .menu-toggle")].filter(
            (e) => e.offsetParent !== null,
          );
          return Math.max(
            0,
            ...(visible.length ? visible : el ? [el as HTMLElement] : []).map((e) => e.getBoundingClientRect().right),
          );
        });
        expect(right, `header fits: ${path} @ ${width}`).toBeLessThanOrEqual(width);
      }
    });
  }

  test("phone layout is stacked, readable and navigable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/uk");
    await expect(hero(page)).toHaveAttribute("data-mode", "animated", { timeout: 20_000 });
    expect(await page.evaluate(() => window.__gcHero!.state().points)).toBe(6000);
    const title = await page.locator(".hero-title").boundingBox();
    const visual = await page.locator(".hero-visual").boundingBox();
    expect(visual!.y).toBeGreaterThan(title!.y + title!.height); // stacked, not overlapped
    const smallest = await page.evaluate(() =>
      Math.min(
        ...[...document.querySelectorAll(".hero-stage *")]
          .filter((e) => e.childElementCount === 0 && e.textContent?.trim())
          .map((e) => parseFloat(getComputedStyle(e).fontSize)),
      ),
    );
    expect(smallest).toBeGreaterThanOrEqual(9);
    await expect(page.locator("#site-nav")).toBeHidden();
    await page.getByRole("button", { name: "Меню" }).click();
    await page.getByRole("link", { name: "Про проєкт" }).first().click();
    await expect(page).toHaveURL(/\/uk\/about$/);
    await expect(page.locator("#site-nav")).toBeHidden();
  });

  test("keyboard: skip link first, visible focus, controls reachable", async ({ page }) => {
    await page.goto("/uk");
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip-link")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
    const names: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      names.push(
        await page.evaluate(() =>
          (document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent || "").trim(),
        ),
      );
    }
    for (const expected of ["Попередня постать", "Наступна постать", "Зупинити анімацію", "Т. Шевченко", "В. Стус"]) {
      expect(
        names.some((n) => n.includes(expected)),
        expected,
      ).toBe(true);
    }
    const outline = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-testid=hero-next]")!;
      el.focus();
      return el.matches(":focus-visible") ? getComputedStyle(el).outlineStyle : "not-focus-visible";
    });
    expect(["solid", "not-focus-visible"]).toContain(outline);
  });
});

test("Phase 2 stays closed until it is switched on", async ({ page }) => {
  // Demo mode has no backend, so family spaces are unavailable and say so.
  await page.goto("/uk/family");
  await expect(page.getByTestId("backend-off")).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto("/en/family/join?token=" + "a".repeat(64));
  await expect(page.getByTestId("backend-off")).toBeVisible();
  await page.goto("/uk/family/11111111-2222-4333-8444-555555555555");
  await expect(page).toHaveURL(/\/uk\/family$/);
  // No family link in the header, and the 3D universe toggle is absent by default.
  await page.goto("/uk/memory");
  await expect(page.getByRole("link", { name: "Родина" })).toHaveCount(0);
  await expect(page.getByTestId("universe-view")).toHaveCount(0);
});
