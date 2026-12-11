import { defineConfig } from "@playwright/test";

const PORT = 3230;

/**
 * Browser tests for the optional 3D universe (Phase 2). The feature is off by default, so
 * this config builds the site in demo mode with the flag switched on:
 *   npx playwright test -c playwright.universe.config.ts
 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /universe(-perf)?\.spec\.ts/,
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=default"] },
  },
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/uk`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_DEMO_FEATURES: "universe_3d" },
  },
});
