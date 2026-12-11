import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

/** Anyone can create an account with an email and a password, then sign in with it. */
const url = process.env.LIVE_SUPABASE_URL ?? "";
const serviceKey = process.env.LIVE_SUPABASE_SERVICE_KEY ?? "";
test.skip(!url || !serviceKey, "LIVE_SUPABASE_* variables are not set");

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const email = `e2e-register-${Date.now().toString(36)}@example.test`;
const password = `pw-${Math.random().toString(36).slice(2)}-A1`;

test.afterAll(async () => {
  const { data } = await admin.from("user_profiles").select("id").eq("email", email);
  for (const u of data ?? []) await admin.auth.admin.deleteUser(u.id as string);
});

test("register with a password, sign out, sign back in; a new account is not a moderator", async ({ page }) => {
  await page.goto("/uk/sign-in");
  await page.getByLabel("Електронна пошта").fill(email);
  await page.getByLabel("Пароль").fill("short");
  await page.getByRole("button", { name: "Зареєструватися" }).click();
  await expect(page.locator(".notice--error")).toContainText("8 символів");

  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Зареєструватися" }).click();
  await expect(page).toHaveURL(/\/uk\/account$/, { timeout: 30_000 });
  await expect(page.locator("main")).toContainText(email);
  await page.goto("/uk/submit");
  await expect(page.locator('form [name="display_name_uk"]')).toBeEnabled();
  await page.goto("/uk/admin");
  await expect(page.locator("main")).toContainText("лише модераторам");

  await page.goto("/uk/account");
  await page.getByRole("button", { name: "Вийти" }).click();
  await expect(page).toHaveURL(/\/uk$/);

  await page.goto("/uk/sign-in");
  await page.getByLabel("Електронна пошта").fill(email);
  await page.getByLabel("Пароль").fill("wrong-password-1");
  await page.getByRole("button", { name: "Увійти", exact: true }).click();
  await expect(page.locator(".notice--error")).toContainText("не збігаються");
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Увійти", exact: true }).click();
  await expect(page).toHaveURL(/\/uk\/account$/, { timeout: 30_000 });

  // The same address cannot be registered twice.
  await page.getByRole("button", { name: "Вийти" }).click();
  await page.goto("/uk/sign-in");
  await page.getByLabel("Електронна пошта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Зареєструватися" }).click();
  await expect(page.locator(".notice--error")).toContainText("вже існує");
});
