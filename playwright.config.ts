import { defineConfig, devices } from "@playwright/test";

const site = "http://localhost:4173";
// Only for calling the app's own modules, which the built site doesn't expose.
const modules = "http://localhost:5173";

export default defineConfig({
  testDir: "tests",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: site, locale: "en-GB", timezoneId: "Europe/London" },
  projects: [
    { name: "chromium", use: devices["Pixel 7"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["iPhone 15"] },
  ],
  webServer: [
    { command: "pnpm vite preview --port 4173 --strictPort", url: site },
    { command: "pnpm vite --port 5173 --strictPort", url: modules },
  ],
});
