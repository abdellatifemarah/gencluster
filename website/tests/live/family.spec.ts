import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";

/**
 * Phase 2 on a real Supabase project: private family space, consent, constellation,
 * Threads of Life, invitations and the isolation of all of it from outsiders and the public.
 * Skipped when the project has the features switched off (as production does).
 */
const url = process.env.LIVE_SUPABASE_URL ?? "";
const anonKey = process.env.LIVE_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.LIVE_SUPABASE_SERVICE_KEY ?? "";
test.skip(!url || !anonKey || !serviceKey, "LIVE_SUPABASE_* variables are not set");

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const run = Date.now().toString(36);
const SPACE = `E2E родина ${run}`;
const LIVING = `E2E-LIVING-${run}`;
const userIds: string[] = [];
let spaceId = "";

async function link(email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  if (!userIds.includes(data.user.id)) userIds.push(data.user.id);
  return data;
}

async function signIn(browser: Browser, email: string): Promise<Page> {
  const data = await link(email);
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/auth/callback?token_hash=${data.properties.hashed_token}&next=/uk/account`);
  await expect(page).toHaveURL(/\/uk\/account$/);
  return page;
}

const saveOk = async (page: Page) => {
  await Promise.race([
    page.waitForURL(/notice=saved/, { timeout: 30_000 }),
    page.locator(".notice--error").first().waitFor({ timeout: 30_000 }),
  ]);
  expect(await page.locator(".notice--error").allInnerTexts()).toEqual([]);
};

/** Drops "?notice=saved" left by the previous save, so the next save can be awaited reliably. */
const fresh = async (page: Page) => {
  if (page.url().includes("notice=")) await page.goto(page.url().split("?")[0]);
};

async function addPerson(page: Page, fields: Record<string, string>, checks: string[] = []) {
  await fresh(page);
  const form = page.locator("#person-form");
  if (!(await form.evaluate((d: HTMLDetailsElement) => d.open))) await form.locator("summary").click();
  for (const [name, value] of Object.entries(fields)) await form.locator(`[name="${name}"]`).fill(value);
  for (const name of checks) await form.locator(`[name="${name}"]`).check();
  await form.getByRole("button", { name: "Зберегти" }).click();
}

test.beforeAll(async () => {
  const { data } = await admin.from("feature_flags").select("key, enabled");
  const on = new Set((data ?? []).filter((f) => f.enabled).map((f) => f.key));
  test.skip(!on.has("family_spaces") || !on.has("threads_of_life"), "family features are switched off on this project");
});

test.afterAll(async () => {
  if (spaceId) {
    const { data: files } = await admin.storage.from("family-media").list(spaceId);
    if (files?.length) await admin.storage.from("family-media").remove(files.map((f) => `${spaceId}/${f.name}`));
    await admin.from("family_spaces").delete().eq("id", spaceId);
  }
  for (const id of new Set(userIds)) await admin.auth.admin.deleteUser(id);
});

test("a family builds its private space; nobody outside can see any of it", async ({ browser, page: anon }) => {
  // --- owner creates the space
  const owner = await signIn(browser, `e2e-fam-owner-${run}@example.test`);
  await owner.goto("/uk/family");
  await expect(owner.getByTestId("family-none")).toBeVisible();
  await owner.locator('[name="name"]').fill(SPACE);
  await owner.getByRole("button", { name: "Створити простір" }).click();
  await owner.waitForURL(/\/uk\/family\/[0-9a-f-]{36}$/);
  spaceId = owner.url().split("/").pop()!;
  await expect(owner.locator("h1")).toHaveText(SPACE);
  await expect(owner.getByRole("link", { name: "Родина" })).toBeVisible(); // nav entry

  // --- people: a living person needs consent
  await addPerson(owner, {
    full_name: "E2E Бабуся",
    birth_day: "9",
    birth_month: "3",
    birth_year: "1930",
    death_year: "2001",
  });
  await saveOk(owner);
  await addPerson(owner, { full_name: LIVING, birth_year: "1990" }, ["is_living"]);
  await expect(owner.locator("#person-form .notice--error")).toContainText("згоду");
  await owner.reload();
  await addPerson(owner, { full_name: LIVING, birth_year: "1990", consent_note: "Погодилася особисто, грудень 2026" }, [
    "is_living",
    "consent_given",
  ]);
  await saveOk(owner);
  await addPerson(owner, { full_name: "E2E Мама", birth_year: "1958" });
  await saveOk(owner);
  await expect(owner.getByTestId("family-people").locator("> li")).toHaveCount(3);
  await expect(owner.getByTestId("family-people")).toContainText("Згоду зафіксовано");

  // --- a tie, entered by hand
  await fresh(owner);
  const rel = owner.locator("#relations details.family-form");
  await rel.locator("summary").click();
  await rel.locator('[name="from"]').selectOption({ label: "E2E Бабуся" });
  await rel.locator('[name="type"]').selectOption("parent");
  await rel.locator('[name="to"]').selectOption({ label: "E2E Мама" });
  await rel.getByRole("button", { name: "Додати зв’язок" }).click();
  await expect(owner.getByTestId("family-relations").locator("> li")).toHaveCount(1);
  await expect(owner.getByTestId("family-relations")).toContainText("E2E Бабуся батько / мати для E2E Мама");

  // --- constellation: three stars, one line; arrange by keyboard and save
  const sky = owner.getByTestId("family-constellation");
  await expect(sky.locator("g.star")).toHaveCount(3);
  await expect(sky.locator("line")).toHaveCount(1);
  const star = sky.locator("g.star", { hasText: "E2E Мама" });
  const before = await star.getAttribute("transform");
  await star.focus();
  for (let i = 0; i < 4; i++) await owner.keyboard.press("ArrowRight");
  expect(await star.getAttribute("transform")).not.toBe(before);
  await owner.getByTestId("layout-save").click();
  await expect(sky.getByRole("status")).toHaveText("Розташування збережено.");
  await expect
    .poll(
      async () =>
        (await admin.from("family_persons").select("layout_x").eq("space_id", spaceId).not("layout_x", "is", null)).data
          ?.length,
    )
    .toBe(1);
  await owner.getByTestId("constellation-3d").click();
  await expect(owner.getByTestId("constellation-3d-view").locator("canvas")).toBeVisible();
  await owner.getByRole("button", { name: "Схема" }).click();

  // --- Threads of Life: a letter about two people, with a real photograph
  await fresh(owner);
  const story = owner.locator("#story-form");
  await story.locator("summary").click();
  await story.locator('[name="kind"]').selectOption("letter");
  await story.locator('[name="title"]').fill("E2E лист із 1975 року");
  await story.locator('[name="body"]').fill(`E2E-STORY-${run}`);
  await story.locator('[name="event_year"]').fill("1975");
  await story.getByLabel("E2E Бабуся").check();
  await story.getByRole("button", { name: "Зберегти запис" }).click();
  await saveOk(owner);
  const entry = owner.getByTestId("family-stories").locator("> li").first();
  await expect(entry).toContainText("Про кого: E2E Бабуся");
  await expect(owner.getByTestId("family-relations").locator("> li")).toHaveCount(1); // a story never creates a tie
  await expect(owner.getByTestId("family-timeline").locator("li")).toHaveCount(5);
  await expect(owner.getByTestId("family-calendar")).toContainText("9 березня");

  const upload = entry.locator("details.family-form");
  await upload.locator("summary").click();
  await upload
    .locator('input[type="file"]')
    .setInputFiles({ name: "fake.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("this is not audio at all") });
  await upload.locator('[name="original"]').check();
  await upload.getByRole("button", { name: "Завантажити" }).click();
  await expect(upload.locator(".notice--error")).toBeVisible();
  const photo = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#557733" } })
    .withExif({ IFD0: { Artist: "EXIF-FAMILY-SECRET" } })
    .jpeg()
    .toBuffer();
  await upload
    .locator('input[type="file"]')
    .setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await upload.locator('[name="caption"]').fill("E2E фото");
  await upload.locator('[name="original"]').check(); // the form resets after each submission
  await upload.getByRole("button", { name: "Завантажити" }).click();
  await expect(entry.locator("img")).toBeVisible({ timeout: 30_000 });
  expect(await entry.locator("img").evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const { data: files } = await admin.storage.from("family-media").list(spaceId);
  expect(files).toHaveLength(1);
  const key = `${spaceId}/${files![0].name}`;
  expect((await fetch(`${url}/storage/v1/object/public/family-media/${key}`)).ok).toBe(false);
  const bytes = Buffer.from(await (await admin.storage.from("family-media").download(key)).data!.arrayBuffer());
  expect(bytes.includes(Buffer.from("EXIF-FAMILY-SECRET"))).toBe(false);

  // --- original audio: a real (silent) WAV recording is stored privately and plays from a signed link
  const wav = Buffer.alloc(44 + 8000);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + 8000, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(8000, 40);
  wav.fill(128, 44);
  if (!(await upload.evaluate((d: HTMLDetailsElement) => d.open))) await upload.locator("summary").click();
  await upload.locator('input[type="file"]').setInputFiles({ name: "voice.wav", mimeType: "audio/wav", buffer: wav });
  await upload.locator('[name="caption"]').fill("E2E голос");
  await upload.locator('[name="original"]').check();
  await upload.getByRole("button", { name: "Завантажити" }).click();
  const player = entry.locator("audio");
  await expect(player).toHaveCount(1, { timeout: 30_000 });
  const audioSrc = (await player.getAttribute("src"))!;
  expect(audioSrc).toContain("/object/sign/family-media/");
  const played = await fetch(audioSrc);
  expect(played.ok).toBe(true);
  expect(
    Buffer.from(await played.arrayBuffer())
      .subarray(0, 4)
      .toString(),
  ).toBe("RIFF");
  const audioKey = audioSrc.split("/family-media/")[1].split("?")[0];
  expect(audioKey).toMatch(new RegExp(`^${spaceId}/[0-9a-f-]{36}\\.wav$`));
  expect((await fetch(`${url}/storage/v1/object/public/family-media/${audioKey}`)).ok).toBe(false);
  expect((await fetch(audioSrc.split("?")[0])).ok).toBe(false); // no token, no file
  expect((await admin.storage.from("family-media").list(spaceId)).data).toHaveLength(2);

  // --- accessibility of the full page, both languages
  for (const lang of ["uk", "en"]) {
    await owner.goto(`/${lang}/family/${spaceId}`);
    const results = await new AxeBuilder({ page: owner })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes[0].target.join(" ")}`),
      lang,
    ).toEqual([]);
    expect(await owner.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await expect(owner.locator("h2", { hasText: "Family constellation" })).toBeVisible();
  await owner.goto(`/uk/family/${spaceId}`);

  // --- invitation: single use; the guest joins as a viewer and cannot edit
  await owner.getByRole("button", { name: "Створити посилання" }).click();
  const invite = await owner.getByTestId("invite-link").inputValue();
  expect(invite).toMatch(/\/uk\/family\/join\?token=[0-9a-f]{64}$/);
  const guest = await signIn(browser, `e2e-fam-guest-${run}@example.test`);
  await guest.goto(`/uk/family/${spaceId}`);
  await expect(guest.locator("h1")).toHaveText("Сторінку не знайдено"); // not a member yet
  await guest.goto(invite);
  await guest.locator('[name="display_name"]').fill("E2E Гість");
  await guest.getByRole("button", { name: "Прийняти запрошення" }).click();
  await guest.waitForURL(new RegExp(`/uk/family/${spaceId}$`));
  await expect(guest.getByTestId("family-people").locator("> li")).toHaveCount(3);
  await expect(guest.locator("#person-form")).toHaveCount(0);
  await expect(guest.getByTestId("layout-save")).toHaveCount(0);
  await expect(guest.locator("#invitations")).toHaveCount(0);
  await expect(guest.getByTestId("family-members")).toContainText("E2E Гість (ви)");

  // --- an outsider: the page, the API and the files are all closed; the invitation is spent
  const outsider = await signIn(browser, `e2e-fam-outsider-${run}@example.test`);
  expect((await outsider.goto(`/uk/family/${spaceId}`))?.status()).toBe(404);
  await outsider.goto(invite);
  await outsider.getByRole("button", { name: "Прийняти запрошення" }).click();
  await expect(outsider.locator(".notice--error")).toContainText("недійсне");
  const session = createClient(url, anonKey, { auth: { persistSession: false } });
  const otp = await link(`e2e-fam-outsider-${run}@example.test`);
  expect((await session.auth.verifyOtp({ token_hash: otp.properties.hashed_token, type: "email" })).error).toBeNull();
  for (const table of [
    "family_spaces",
    "family_members",
    "family_persons",
    "family_relations",
    "family_stories",
    "family_media",
    "family_audit",
  ]) {
    expect((await session.from(table).select("*")).data ?? [], table).toEqual([]);
  }
  expect((await session.storage.from("family-media").download(key)).error).not.toBeNull();
  expect((await session.storage.from("family-media").download(audioKey)).error).not.toBeNull();
  expect(
    (
      await session.storage
        .from("family-media")
        .upload(`${spaceId}/11111111-2222-4333-8444-555555555555.webp`, bytes, { contentType: "image/webp" })
    ).error,
  ).not.toBeNull();
  expect(
    (await session.rpc("save_family_person", { p_space: spaceId, p_id: null, p: { full_name: "intruder" } })).error
      ?.message,
  ).toMatch(/not_found/);

  // --- the public sees nothing
  await anon.goto(`/uk/memory?q=${encodeURIComponent(LIVING)}`);
  await expect(anon.locator(".person-card")).toHaveCount(0);
  const publicClient = createClient(url, anonKey, { auth: { persistSession: false } });
  expect((await publicClient.rpc("search_profiles", { p_query: "E2E" })).data ?? []).toEqual([]);
  expect((await publicClient.from("family_persons").select("*")).data ?? []).toEqual([]);
  await anon.goto(`/uk/family/${spaceId}`);
  await expect(anon).toHaveURL(/\/uk\/sign-in/);

  // --- consent withdrawn: the living person's record is gone
  await owner.goto(`/uk/family/${spaceId}`);
  await owner
    .getByTestId("family-people")
    .locator("> li", { hasText: LIVING })
    .getByRole("button", { name: /Відкликати згоду/ })
    .click();
  await expect(owner.getByTestId("family-people").locator("> li")).toHaveCount(2, { timeout: 30_000 });
  expect((await admin.from("family_persons").select("id").eq("space_id", spaceId).eq("is_living", true)).data).toEqual(
    [],
  );

  // --- deleting the space removes its data and its files
  const danger = owner.locator(".danger-zone");
  await danger.locator('[name="confirm"]').fill("wrong name");
  await danger.getByRole("button", { name: "Видалити простір назавжди" }).click();
  await expect(danger.locator(".notice--error")).toBeVisible();
  await danger.locator('[name="confirm"]').fill(SPACE);
  await danger.getByRole("button", { name: "Видалити простір назавжди" }).click();
  await owner.waitForURL(/\/uk\/family$/);
  expect((await admin.from("family_spaces").select("id").eq("id", spaceId)).data).toEqual([]);
  expect((await admin.storage.from("family-media").list(spaceId)).data ?? []).toEqual([]);
  expect(
    (await admin.from("family_audit").select("action").eq("space_id", spaceId).eq("action", "space_deleted")).data,
  ).toHaveLength(1);
});
