import { expect, test } from "@playwright/test";

test.skip(({ browserName }) => browserName !== "firefox", "Only Firefox can be set to");
test.use({
  // Blocks cookies, and with them everything else a site can save.
  launchOptions: { firefoxUserPrefs: { "network.cookie.cookieBehavior": 2 } },
});

test("says so when the browser won't let it save", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText(
    "This browser won't let the app save anything, so it can't be used here.",
  );
});
