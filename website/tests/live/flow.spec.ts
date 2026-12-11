import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";

const url = process.env.LIVE_SUPABASE_URL ?? "";
const anonKey = process.env.LIVE_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.LIVE_SUPABASE_SERVICE_KEY ?? "";
test.skip(!url || !anonKey || !serviceKey, "LIVE_SUPABASE_* variables are not set");

// Harness-only admin client: creates throw-away users and removes test data afterwards.
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const run = Date.now().toString(36);
const slug = `e2e-test-${run}`;
const NAME = `Тестовий запис ${run} (автоматична перевірка, не реальна людина)`;
const emails = { contributor: `e2e-contributor-${run}@example.test`, moderator: `e2e-moderator-${run}@example.test` };
const userIds: string[] = [];

/** Signs a browser context in through the site's own /auth/callback, as an emailed link would. */
async function signIn(browser: Browser, email: string): Promise<Page> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  userIds.push(data.user.id);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/auth/callback?token_hash=${data.properties.hashed_token}&next=/uk/account`);
  await expect(page).toHaveURL(/\/uk\/account$/);
  return page;
}

test.afterAll(async () => {
  const { data: profile } = await admin.from("profiles").select("id").eq("slug", slug).maybeSingle();
  const folders: [string, string][] = userIds.map((id) => ["submission-uploads", id]);
  if (profile) folders.push(["public-media", profile.id]);
  for (const [bucket, folder] of folders) {
    const { data: files } = await admin.storage.from(bucket).list(folder);
    if (files?.length) await admin.storage.from(bucket).remove(files.map((f) => `${folder}/${f.name}`));
  }
  // Test rows are removed directly; triggers that protect real data are bypassed only by deleting whole rows.
  if (profile) await admin.from("profiles").delete().eq("id", profile.id);
  if (userIds.length) await admin.from("submissions").delete().in("author_id", userIds);
  for (const id of new Set(userIds)) await admin.auth.admin.deleteUser(id);
});

test("contributor submits, moderator approves, the public sees only what was approved", async ({
  browser,
  page: anon,
}) => {
  // --- the live site is not in demo mode and starts with whatever is published
  await anon.goto("/uk");
  await expect(anon.getByTestId("demo-banner")).toHaveCount(0);
  await anon.goto("/uk/account");
  await expect(anon).toHaveURL(/\/uk\/sign-in/);
  await anon.goto("/uk/admin");
  await expect(anon).toHaveURL(/\/uk\/sign-in/);

  // --- contributor: draft with a photo, then submit
  const contributor = await signIn(browser, emails.contributor);
  await contributor.goto("/uk/admin");
  await expect(
    contributor.locator("form[action]").filter({ has: contributor.locator('input[name="op"]') }),
  ).toHaveCount(0);

  await contributor.goto("/uk/submit");
  await expect(contributor.getByTestId("backend-off")).toHaveCount(0);
  await contributor.locator('[name="name_original"]').fill(NAME);
  await contributor.locator('[name="display_name_uk"]').fill(NAME);
  await contributor.locator('[name="birth_year"]').fill("1990");
  await contributor.locator('[name="death_year"]').fill("2023");
  await contributor.locator('[name="death_month"]').fill("3");
  await contributor.locator('[name="summary_uk"]').fill("Запис створено автоматичним тестом і буде видалено.");
  await contributor
    .locator('[name="biography_uk"]')
    .fill("Це не реальна людина. Запис перевіряє роботу подання та модерації.");
  await contributor.locator('[name="sources"]').fill("Автоматичний тест");
  await contributor.locator('[name="evidence_note"]').fill("PRIVATE-NOTE-" + run);
  const photo = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#335577" } })
    .withExif({ IFD0: { Artist: "EXIF-SECRET-" + run } })
    .jpeg()
    .toBuffer();
  await contributor
    .locator('input[type="file"]')
    .setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await contributor.locator('[name="photo_alt"]').fill("Тестове зображення");
  await contributor.locator('[name="rights"]').check();
  await contributor.locator('button[name="intent"][value="save"]').click();
  await Promise.race([
    contributor.waitForURL(/account\?notice=saved/, { timeout: 45_000 }),
    contributor.locator(".notice--error").waitFor({ timeout: 45_000 }),
  ]);
  expect(await contributor.locator(".notice--error").allInnerTexts(), "save error").toEqual([]);

  const { data: drafts } = await admin.from("submissions").select("id, status, payload").in("author_id", userIds);
  expect(drafts).toHaveLength(1);
  expect(drafts![0].status).toBe("draft");
  const key = (drafts![0].payload as { media?: { key: string }[] }).media?.[0]?.key ?? "";
  expect(key.startsWith(userIds[0] + "/")).toBe(true);
  // The stored upload was re-encoded: private bucket, WebP, no EXIF.
  expect((await fetch(`${url}/storage/v1/object/public/submission-uploads/${key}`)).ok).toBe(false);
  const stored = await admin.storage.from("submission-uploads").download(key);
  const storedBytes = Buffer.from(await stored.data!.arrayBuffer());
  expect((await sharp(storedBytes).metadata()).format).toBe("webp");
  expect(storedBytes.includes(Buffer.from("EXIF-SECRET"))).toBe(false);

  await contributor.goto(`/uk/submit?id=${drafts![0].id}`);
  await expect(contributor.locator('[name="display_name_uk"]')).toHaveValue(NAME);
  await contributor.locator('[name="rights"]').check();
  await contributor.locator('button[name="intent"][value="submit"]').click();
  await expect
    .poll(
      async () => (await admin.from("submissions").select("status").eq("id", drafts![0].id).single()).data?.status,
      { timeout: 30_000 },
    )
    .toBe("submitted");
  await contributor.goto("/uk/account");
  await expect(contributor.locator("main")).toContainText(NAME);

  // --- nothing is public yet
  expect((await anon.goto(`/uk/people/${slug}`))?.status()).toBe(404);
  const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
  expect((await anonClient.from("submissions").select("id")).data ?? []).toHaveLength(0);
  expect(
    (await anonClient.from("profiles").insert({ slug: "x", category: "memorial", name_original: "x" })).error,
  ).not.toBeNull();

  // --- moderator approves
  const moderator = await signIn(browser, emails.moderator);
  await admin.from("user_profiles").update({ role: "moderator" }).eq("id", userIds[1]);
  await moderator.goto("/uk/admin");
  const card = moderator
    .locator("article, li, section")
    .filter({ hasText: NAME })
    .filter({ has: moderator.locator('input[name="slug"]') })
    .last();
  await expect(card).toContainText("PRIVATE-NOTE-" + run); // moderators see the private note
  await card.locator('input[name="slug"]').fill(slug);
  await card.locator('form:has(input[name="op"][value="approve_profile"]) button[type="submit"]').click();
  await expect
    .poll(async () => (await admin.from("profiles").select("status").eq("slug", slug).maybeSingle()).data?.status, {
      timeout: 30_000,
    })
    .toBe("published");

  // --- public page: content yes, private note no, photo not until cleared
  await anon.goto(`/uk/people/${slug}`);
  await expect(anon.locator("h1")).toContainText(NAME);
  await expect(anon.getByTestId("born")).toHaveText("1990");
  await expect(anon.getByTestId("died")).toHaveText("березень 2023");
  await expect(anon.locator("body")).not.toContainText("PRIVATE-NOTE");
  await expect(anon.locator(".profile-art img")).toHaveCount(0);
  await anon.goto("/uk/memorial");
  await expect(anon.locator(".person-card", { hasText: NAME })).toHaveCount(1);
  await anon.goto("/uk/heritage");
  await expect(anon.locator(".person-card", { hasText: NAME })).toHaveCount(0);

  // --- moderator clears the photo; it becomes public
  await moderator.goto("/uk/admin");
  const approveMedia = moderator
    .locator('form:has(input[name="op"][value="media_approve"]) button[type="submit"]')
    .first();
  await approveMedia.click();
  await expect
    .poll(
      async () =>
        (
          await admin
            .from("media")
            .select("status, profiles!inner(slug)")
            .eq("profiles.slug", slug)
            .eq("status", "approved")
        ).data?.length ?? 0,
      { timeout: 30_000 },
    )
    .toBe(1);
  await anon.goto(`/uk/people/${slug}`);
  const img = anon.locator(".profile-art img");
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  // --- unpublish takes it down at once
  await moderator.goto("/uk/admin");
  await moderator
    .locator(`form:has(input[name="op"][value="unpublish"])`)
    .filter({ has: moderator.locator("xpath=ancestor::*[contains(., '" + slug + "')]") })
    .first()
    .locator('button[type="submit"]')
    .click();
  await expect
    .poll(async () => (await admin.from("profiles").select("status").eq("slug", slug).single()).data?.status, {
      timeout: 30_000,
    })
    .toBe("unpublished");
  expect((await anon.goto(`/uk/people/${slug}`))?.status()).toBe(404);

  // --- audit trail exists
  const { data: audit } = await admin.from("audit_log").select("action").in("actor_id", userIds);
  expect((audit ?? []).length).toBeGreaterThanOrEqual(4);
});
