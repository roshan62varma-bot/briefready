import { defineConfig, devices } from "@playwright/test";

const ci = !!process.env.CI;
const port = Number(process.env.E2E_PORT ?? 3000);
const url = `http://localhost:${port}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  retries: ci ? 1 : 0,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: url,
    trace: "retain-on-failure",
    // Locally, use the installed Edge/Chrome; CI installs Playwright's Chromium.
    ...(ci ? {} : { channel: "msedge" }),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...(ci ? {} : { channel: "msedge" }) } },
    { name: "mobile", use: { ...devices["Pixel 7"], ...(ci ? {} : { channel: "msedge" }) } },
  ],
  webServer: { command: `npx next start -p ${port}`, url, reuseExistingServer: !ci, timeout: 120_000 },
});
