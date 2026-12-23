import { expect, test } from "@playwright/test";
import {
  calories,
  comeBack,
  database,
  dialog,
  fillIn,
  logged,
  problems,
  save,
  setUp,
  start,
  weight,
} from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(2026, 0, 5, 9)));

test("still has entries after a reload", async ({ page }) => {
  await setUp(page);
  await calories(page).fill("2100");
  await save(page);
  const rows = [/Mon 5 January\s*80.4 kg/, /Sun 4 January\s*2,100 kcal/];
  await expect(logged(page)).toHaveText(rows);
  await page.reload();
  await expect(logged(page)).toHaveText(rows);
  await expect(weight(page)).toHaveValue("80.4");
  await expect(calories(page)).toHaveValue("2100");
});

test("logs, changes and removes any day up to today", async ({ page }) => {
  await setUp(page);
  await page.getByRole("button", { name: "Log another day" }).click();
  const day = dialog(page).getByLabel("Day");
  await day.fill("2026-01-06");
  await expect(dialog(page).getByRole("button", { name: "Save" })).toBeHidden();
  await expect(problems(page)).toHaveText("Choose a day from 1950 up to today.");
  await day.fill("2025-12-24");
  await dialog(page).getByLabel("Weight").fill("80.9");
  await dialog(page).getByLabel("Calories").fill("2300");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden();
  const row = logged(page).nth(1);
  await expect(row).toHaveText(/Wed 24 December 2025\s*80.9 kg\s*2,300 kcal/);

  await row.getByRole("button").click();
  await expect(dialog(page).getByLabel("Weight")).toHaveValue("80.9");
  await dialog(page).getByLabel("Weight").fill("81");
  await dialog(page).getByLabel("Calories").fill("");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(row).toHaveText(/Wed 24 December 2025\s*81.0 kg\s*$/);

  await row.getByRole("button").click();
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(dialog(page).getByRole("button", { name: "Keep it" })).toBeFocused();
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(logged(page)).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Logged days" })).toBeFocused();
  expect((await database(page)).days).toHaveLength(1);
});

test("keeps the weight already saved for a day when its calories are added", async ({
  page,
}) => {
  await setUp(page);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 9));
  await page.reload();
  await calories(page).fill("2100");
  await save(page);
  await expect(logged(page)).toHaveText(/Mon 5 January\s*80.4 kg\s*2,100 kcal/);
});

test("doesn't save to the wrong day after midnight", async ({ page }) => {
  await setUp(page);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 0, 5));
  await weight(page).fill("80.1");
  await save(page);
  await expect(page.getByText("Check them, then save again.")).toBeVisible();
  await expect(page.getByText("Weight today, Tue 6 January")).toBeVisible();
  await expect(page.getByText("Calories yesterday, Mon 5 January")).toBeVisible();
  await expect(weight(page)).toHaveValue("80.1");
  await expect(logged(page)).toHaveText(/Mon 5 January\s*80.4 kg/);
  await save(page);
  await expect(logged(page)).toHaveText([
    /Tue 6 January\s*80.1 kg/,
    /Mon 5 January\s*80.4 kg/,
  ]);
});

test("moves on to the next day, unless something typed isn't saved", async ({
  page,
}) => {
  await setUp(page);
  const day = (date: string) => page.getByText(`Weight today, ${date}`);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 9));
  await comeBack(page);
  await expect(day("Tue 6 January")).toBeVisible();

  await weight(page).fill("80.1");
  await page.clock.setFixedTime(new Date(2026, 0, 7, 9));
  await comeBack(page);
  // Long enough for it to have moved on if it was going to.
  await page.waitForTimeout(200);
  await expect(day("Tue 6 January")).toBeVisible();

  await weight(page).fill("");
  await comeBack(page);
  await expect(day("Wed 7 January")).toBeVisible();
});

test("keeps what's typed when another day is chosen", async ({ page }) => {
  await setUp(page);
  await calories(page).fill("2100");
  await save(page);
  await expect(logged(page)).toHaveCount(2);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 9));
  await page.reload();
  await page.getByRole("button", { name: "Log another day" }).click();
  const day = dialog(page).getByLabel("Day");
  await dialog(page).getByLabel("Weight").fill("95");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  const question = page.getByText("Save 95.0 kg?");
  await expect(question).toBeVisible();

  await day.fill("");
  await day.fill("2026-01-04");
  await expect(dialog(page).getByLabel("Weight")).toHaveValue("95");
  await expect(dialog(page).getByLabel("Calories")).toHaveValue("2100");
  // It was about the other day.
  await expect(question).toBeHidden();
});

test("doesn't let the date change while asking whether to remove a day", async ({
  page,
}) => {
  await setUp(page);
  await page.getByRole("button", { name: "Log another day" }).click();
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(dialog(page).getByLabel("Day")).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Keep it" }).click();
  await expect(dialog(page).getByLabel("Day")).toBeEnabled();
});

test("shows more days when asked", async ({ page }) => {
  await setUp(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline");
        request.onsuccess = () => {
          const transaction = request.result.transaction("days", "readwrite");
          for (let day = 1; day <= 31; day++) {
            const date = `2025-12-${String(day).padStart(2, "0")}`;
            transaction.objectStore("days").put({ date, weight_kg: null, kcal: 2100 });
          }
          transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await expect(logged(page)).toHaveCount(30);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(logged(page)).toHaveCount(32);
});

test("asks before saving a weight far from the trend", async ({ page }) => {
  await setUp(page);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 9));
  await page.reload();
  await weight(page).fill("90.4");
  await save(page);
  const question = page.getByText(/^Save 90.4 kg\? It's [\d.]+ kg above the [\d.]+ kg/);
  await expect(question).toBeVisible();
  expect((await database(page)).days).toHaveLength(1);

  await page.getByRole("button", { name: "Go back" }).click();
  await expect(weight(page)).toBeFocused();
  await expect(weight(page)).toHaveValue("90.4");
  await weight(page).fill("80.1");
  await save(page);
  await expect(logged(page)).toHaveCount(2);
  await expect(question).toBeHidden();

  await weight(page).fill("90.4");
  await save(page);
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(logged(page).first()).toContainText("90.4 kg");
});

test("only says the trend will leave out a weight that it will", async ({ page }) => {
  await setUp(page);
  await page.clock.setFixedTime(new Date(2026, 0, 6, 9));
  await page.reload();
  const leftOut = page.getByText("The trend will leave it out");
  await weight(page).fill("85.4");
  await save(page);
  await expect(page.getByText("Save 85.4 kg?")).toBeVisible();
  await expect(leftOut).toBeHidden();
  await weight(page).fill("90.4");
  await save(page);
  await expect(leftOut).toBeVisible();
});

test("doesn't compare a weight with weigh-ins from after it", async ({ page }) => {
  await setUp(page, { weight: "90" });
  await page.getByRole("button", { name: "Log another day" }).click();
  await dialog(page).getByLabel("Day").fill("2026-01-03");
  await dialog(page).getByLabel("Weight").fill("80.4");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(logged(page)).toHaveCount(2);
});

test("asks about more than 10,000 kcal, and refuses more than a million", async ({
  page,
}) => {
  await setUp(page);
  await calories(page).fill("10000");
  await save(page);
  await expect(logged(page)).toHaveCount(2);
  await calories(page).fill("21000");
  await save(page);
  await expect(page.getByText("Save 21,000 kcal?")).toBeVisible();
  await calories(page).fill("1000001");
  await save(page);
  await expect(problems(page)).toHaveText("This has to be from 0 to 1,000,000 kcal.");
  await expect(calories(page)).toBeFocused();
  await expect(logged(page).nth(1)).toContainText("10,000 kcal");
});

test("says what the weight limit is in lb", async ({ page }) => {
  await setUp(page, { unit: "lb", weight: "180" });
  await weight(page).fill("1544");
  await save(page);
  await expect(problems(page)).toHaveText(
    "Weight has to be above 0 and under 1,543 lb.",
  );
});

test("reads a decimal comma, and doesn't read 2.000 as two calories", async ({
  page,
}) => {
  await setUp(page, { weight: "80,4" });
  await expect(logged(page)).toContainText("80.4 kg");
  for (const text of ["2.100", "2.000"]) {
    await calories(page).fill(text);
    await save(page);
    await expect(problems(page)).toHaveText(
      "Type calories as a whole number, like 2100.",
    );
  }
  for (const text of ["2,000", "2 001", "2002"]) {
    await calories(page).fill(text);
    await save(page);
    await expect(calories(page)).toHaveValue(text.replace(/\D/, ""));
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  }
  await weight(page).fill("80.425");
  await save(page);
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect((await database(page)).days).toContainEqual({
    date: "2026-01-05",
    weight_kg: 80.425,
    kcal: null,
  });
});

test("doesn't change a weight by showing it in another unit", async ({ page }) => {
  await setUp(page, { weight: "80.4" });
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "lb", exact: true }).check();
  await save(page);
  await expect(weight(page)).toHaveValue("177.25");
  await calories(page).fill("2100");
  await save(page);
  await expect(logged(page)).toHaveCount(2);
  expect((await database(page)).days).toContainEqual({
    date: "2026-01-05",
    weight_kg: 80.4,
    kcal: null,
  });
});

test("keeps days where they are when they travel", async ({ browser, baseURL }) => {
  // 09:00 on the 5th in Auckland is 12:00 on the 4th in Los Angeles.
  const moment = new Date("2026-01-04T20:00:00Z");
  const home = await browser.newContext({ baseURL, timezoneId: "Pacific/Auckland" });
  const before = await home.newPage();
  await before.clock.setFixedTime(moment);
  await setUp(before);
  await calories(before).fill("2100");
  await save(before);
  const rows = [/Mon 5 January\s*80.4 kg/, /Sun 4 January\s*2,100 kcal/];
  await expect(logged(before)).toHaveText(rows);
  const storageState = await home.storageState({ indexedDB: true });
  await home.close();

  const away = await browser.newContext({
    baseURL,
    storageState,
    timezoneId: "America/Los_Angeles",
  });
  const after = await away.newPage();
  await after.clock.setFixedTime(moment);
  await after.goto("/");
  await expect(logged(after)).toHaveText(rows);
  await expect(after.getByText("Weight today, Sun 4 January")).toBeVisible();
  await away.close();
});

test("counts days across a clock change", async ({ page }) => {
  // The clocks go forward in London on Sunday 29 March 2026.
  await page.clock.setFixedTime(new Date("2026-03-29T23:30:00Z"));
  await setUp(page);
  await expect(page.getByText("Weight today, Mon 30 March")).toBeVisible();
  await expect(page.getByText("Calories yesterday, Sun 29 March")).toBeVisible();
});

test("fits a narrow phone, in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const colours: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    if (colorScheme === "light") {
      await fillIn(page);
      await start(page);
    }
    await expect(logged(page)).toHaveCount(1);
    colours.push(
      await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
    );
    for (const hash of ["#settings", "#home"]) {
      await page.goto(`/${hash}`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(320);
    }
  }
  expect(new Set(colours).size).toBe(2);
});
