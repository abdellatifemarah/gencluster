import { defineConfig } from "@playwright/test";

/**
 * Live-backend test: the real contributor -> moderator -> publication flow against a real
 * Supabase project. Needs LIVE_SUPABASE_URL, LIVE_SUPABASE_ANON_KEY and, for the test
 * harness only (creating throw-away users and cleaning up), LIVE_SUPABASE_SERVICE_KEY.
 * The application itself never receives the service key.
 */
const PORT = 3220;
/** Set LIVE_BASE_URL to test an already deployed site instead of a local build. */
const deployed = process.env.LIVE_BASE_URL;
export default defineConfig({
  testDir: "tests/live",
  timeout: 180_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results-live",
  use: { baseURL: deployed ?? `http://localhost:${PORT}`, channel: "chrome", viewport: { width: 1440, height: 900 } },
  webServer: deployed
    ? undefined
    : {
        command: `npm run build && npx next start -p ${PORT}`,
        url: `http://localhost:${PORT}/uk`,
        timeout: 240_000,
        reuseExistingServer: false,
        env: {
          NEXT_PUBLIC_SUPABASE_URL: process.env.LIVE_SUPABASE_URL ?? "",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.LIVE_SUPABASE_ANON_KEY ?? "",
          NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
        },
      },
});
