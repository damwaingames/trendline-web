import { defineConfig, devices } from "@playwright/test";

const site = "http://localhost:4173";

export default defineConfig({
  testDir: "tests",
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: site,
    locale: "en-GB",
    timezoneId: "Europe/London",
    // So that every test gets the files as they are now. The offline ones allow them.
    serviceWorkers: "block",
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  projects: [
    { name: "chromium", use: devices["Pixel 7"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["iPhone 15"] },
  ],
  webServer: { command: "pnpm vite preview --port 4173 --strictPort", url: site },
});
