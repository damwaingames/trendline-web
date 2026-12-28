import { expect, type Page, test } from "@playwright/test";
import {
  card,
  csv,
  database,
  date,
  importPicker,
  lastBackup,
  logged,
  on,
  openDays,
  openImport,
  weight,
} from "./app";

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

const weeks = [0, 7, 14, 21].map((start, n) => ({
  goal: "lose",
  rate: 0.5,
  start: date(start),
  since: date(start),
  kcal: 2000 + n * 10,
  days: Array(7).fill(2000 + n * 10),
  floor_kcal: 1500,
  limit: n ? null : "cap",
  without_kcal: 2000 + n * 10,
  change_kg: -0.4,
}));

/**
 * What an older live version saves, made the way it makes it, on a page of the site
 * that doesn't open the app. With `keep`, its connection stays open.
 */
const firstVersion = (page: Page, keep = false) => olderVersion(page, 1, keep);
/** Version 2 is what 0.2.0 to 0.6.0 save. */
async function olderVersion(page: Page, version: 1 | 2, keep = false) {
  await page.clock.setFixedTime(on(30));
  await page.goto("/icon.svg");
  await page.evaluate(
    ([settings, days, weeks, version, keep]) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline", version);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("days", { keyPath: "date" });
          request.result.createObjectStore("settings");
          if (version > 1) {
            request.result.createObjectStore("weeks", { keyPath: "start" });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(
            database.objectStoreNames,
            "readwrite",
          );
          transaction.objectStore("settings").put(settings, "settings");
          for (const day of days) transaction.objectStore("days").put(day);
          if (version > 1) {
            transaction.objectStore("settings").put("2026-01-20", "last backup");
            transaction.objectStore("settings").put(true, "don't suggest installing");
            for (const week of weeks) transaction.objectStore("weeks").put(week);
          }
          transaction.oncomplete = () => {
            if (keep) Object.assign(window, { database });
            else database.close();
            resolve();
          };
        };
      }),
    [settings, days, weeks, version, keep] as const,
  );
}

test("keeps everything from the first version", async ({ page }) => {
  await firstVersion(page);
  await page.goto("/");
  await expect(card(page, "Trend weight")).toContainText(/17\d\.\d lb/);
  expect(await database(page)).toEqual({
    version: 4,
    days,
    settings: [{ ...settings, length_unit: "cm" }],
    weeks: [],
  });
  await openDays(page);
  await page.getByRole("button", { name: "Show more" }).click();
  // Today is there too, with nothing logged.
  await expect(logged(page)).toHaveCount(31);
  await expect(logged(page).last()).toContainText("180.0 lb");
});

test("keeps everything from 0.6.0, and adds to it without changing it", async ({
  page,
}) => {
  await olderVersion(page, 2);
  const before = await database(page);
  expect(before.days).toEqual(days);
  await page.goto("/");
  await expect(card(page, "Trend weight")).toContainText(/17\d\.\d lb/);
  await expect(lastBackup(page)).toHaveText("Last backup: Tue 20 January");
  const upgraded = { ...before.settings.find((one) => typeof one === "object") };
  const settings = before.settings.map((one) =>
    typeof one === "object" ? { ...upgraded, length_unit: "cm" } : one,
  );
  expect(await database(page)).toEqual({ ...before, version: 4, settings });

  // The file they imported then has more in it than 0.6.0 kept.
  await openImport(page);
  const rows = days.map(
    ({ date, weight_kg, kcal }) => `${date},${weight_kg ?? ""},${kcal ?? ""},110.5,88`,
  );
  const file = ["date,weight_kg,kcal,protein_g,waist_cm", ...rows].join("\n");
  await importPicker(page).setInputFiles(csv(file));
  await expect(page.getByText(/^30 days here would get/)).toHaveText(
    "30 days here would get macros and measurements that they don't have.",
  );
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Filled in 30 days.")).toBeVisible();
  expect(await database(page)).toEqual({
    ...before,
    version: 4,
    settings,
    days: days.map((day) => ({ ...day, protein_g: 110.5, waist_cm: 88 })),
  });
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
  expect(after.settings).toEqual([{ ...settings, length_unit: "cm" }]);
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
