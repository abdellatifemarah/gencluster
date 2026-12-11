import { defineConfig } from "@playwright/test";

const PORT = 3210;

/**
 * End-to-end tests run against a production build in read-only demo mode (no secrets).
 * They use the locally installed Google Chrome; GPU flags let headless Chrome use real
 * WebGL where the machine has it.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1536, height: 864 } },
  projects: [
    {
      name: "chrome",
      // The 3D universe needs its feature flag at build time: see playwright.universe.config.ts.
      testIgnore: /universe(-perf)?\.spec\.ts/,
      use: {
        channel: "chrome",
        launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=default"] },
      },
    },
    // Firefox runs the site tests only (run with --project=firefox); evidence capture stays on Chrome.
    { name: "firefox", use: { browserName: "firefox" }, testMatch: /site\.spec\.ts/ },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/uk`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "" },
  },
});
