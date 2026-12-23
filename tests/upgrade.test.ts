import { expect, type Page, test } from "@playwright/test";
import { card, database, date, logged, on, openDays, weight } from "./app";

const settings = {
  unit: "lb",
  guess_kcal: 2400,
  plan: { kind: "own", goal: "lose", rate: 0.5, floor_kcal: 1500 },
};
const days = Array.from({ length: 30 }, (_, day) => ({
  date: date(day),
  weight_kg: day % 7 === 6 ? null : 180 * 0.45359237 - day * 0.05,
  kcal: day % 5 === 4 ? null : 2100 + day,
}));

/**
 * What the first live version saves, made the way it makes it, on a page of the site
 * that doesn't open the app. With `keep`, its connection stays open.
 */
async function firstVersion(page: Page, keep = false) {
  await page.clock.setFixedTime(on(30));
  await page.goto("/icon.svg");
  await page.evaluate(
    ([settings, days, keep]) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("days", { keyPath: "date" });
          request.result.createObjectStore("settings");
        };
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(["days", "settings"], "readwrite");
          transaction.objectStore("settings").put(settings, "settings");
          for (const day of days) transaction.objectStore("days").put(day);
          transaction.oncomplete = () => {
            if (keep) Object.assign(window, { database });
            else database.close();
            resolve();
          };
        };
      }),
    [settings, days, keep] as const,
  );
}

test("keeps everything from the first version", async ({ page }) => {
  await firstVersion(page);
  await page.goto("/");
  await expect(card(page, "Trend weight")).toContainText(/17\d\.\d lb/);
  expect(await database(page)).toEqual({
    version: 2,
    days,
    settings: [settings],
    weeks: [],
  });
  await openDays(page);
  await expect(logged(page)).toHaveCount(30);
  await expect(logged(page).last()).toContainText("180.0 lb");
});

test("waits for an old tab that's using the database, which then can't write to it", async ({
  page,
  context,
}) => {
  await firstVersion(page, true);
  const updated = await context.newPage();
  await updated.clock.setFixedTime(on(30));
  await updated.goto("/");
  await expect(updated.getByText("Opening…")).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { database: IDBDatabase }).database.close(),
  );
  await expect(weight(updated)).toBeVisible();

  const refused = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("trendline", 1);
        request.onsuccess = () => resolve("opened");
        request.onerror = () => resolve(request.error?.name);
      }),
  );
  expect(refused).toBe("VersionError");
  const after = await database(updated);
  expect(after.days).toEqual(days);
  expect(after.settings).toEqual([settings]);
});

test("says what to do if a newer version has been here", async ({ page }) => {
  await page.goto("/icon.svg");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline", 99);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
      }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText(
    "This is an old version of the app. Close its other tabs, then reload this one.",
  );
});
