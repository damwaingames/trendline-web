import { expect, type Page, test } from "@playwright/test";
import { card, setUp } from "./app";

/** Cuts the calculations short, the first time or every time, and counts the requests. */
async function cutShort(page: Page, when: "first" | "always") {
  const asked = { times: 0 };
  await page.route("**/*.wasm", async (route) => {
    asked.times += 1;
    const response = await route.fetch();
    const body = await response.body();
    const cut = when === "always" || asked.times === 1;
    await route.fulfill({
      contentType: "application/wasm",
      body: cut ? body.subarray(0, body.length / 2) : body,
    });
  });
  return asked;
}

test("tries again if the calculations are cut short", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const asked = await cutShort(page, "first");
  await setUp(page);
  await expect(card(page, "Trend weight")).toContainText("80.4 kg");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(asked.times).toBe(2);
  expect(problems).toEqual([]);
});

test("says so if the calculations are cut short twice", async ({ page }) => {
  const asked = await cutShort(page, "always");
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText(
    "The calculations couldn't load. Check your connection, then reload.",
  );
  // Long enough for a third try to show up.
  await page.waitForTimeout(500);
  expect(asked.times).toBe(2);
});
