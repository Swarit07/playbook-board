import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:4173";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // CI also writes the HTML report, which the workflow keeps when a run fails.
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    // A tablet held upright: the desktop layout at its narrowest, used by touch.
    {
      name: "tablet",
      use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true },
    },
  ],
  webServer: {
    command: "npm run build && npm run preview",
    // Obviously fake values: the auth backend is mocked in tests/e2e/fixtures.ts and no
    // request leaves the machine. playbook-e2e.test is a reserved domain that never resolves.
    env: {
      VITE_SUPABASE_URL: "https://playbook-e2e.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_fake",
    },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
