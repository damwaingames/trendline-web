import { expect, type Page, test } from "@playwright/test";
import {
  card,
  csv,
  database,
  date,
  importPicker,
  lastBackup,
  logged,
  noCalendar,
  on,
  openDays,
  openImport,
  untouched,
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
/** What 0.8.0 can save that the ones before it couldn't. */
const later = {
  settings: { ...settings, length_unit: "in" },
  days: days.map((day, n) => ({
    ...day,
    protein_g: 110.5,
    waist_cm: 88.9,
    ...(n === 3 && {
      body_fat: [
        { method: "dexa", device: "", low: 31.5, high: 31.5 },
        { method: "scale", device: "Gym", low: 33.1, high: 33.1 },
      ],
    }),
  })),
};
/** Before 0.11.0, there were no sizes, and before 1.2.0 no way to count carbs. */
const { sizes, macros, ...rest } = untouched;
const { carb_style, ...unstyled } = macros;
const unsized = { ...rest, macros: unstyled };
const goals = { weight_kg: 62.5, bmi: null, body_fat: { low: 25, high: 28 } };
/** What 0.9.0 can save as well, with the last week given again partway through. */
const latest = {
  settings: { ...later.settings, ...unsized, height_cm: 171.45, goals },
  days: later.days,
  weeks: weeks.map((week, n) => ({
    ...week,
    ...(n > 1 && {
      now: { date: week.start, trend_kg: 80.123456789 },
      macros: { kg: 55.5, protein: { low: 1.6, high: 2 }, fat_floor: 0.6, lean: null },
      fibre_g: 30,
    }),
    ...(n === 3 && {
      since: date(23),
      days: [...Array(2).fill(2100), ...week.days.slice(2)],
    }),
  })),
};
/** What 0.10.0 can save as well. */
const { not_breaks, ...older } = noCalendar;
const calendar = {
  ...older,
  day_types: [{ name: "Gym", extra_kcal: 400 }],
  usual_week: [...Array(6).fill(""), "Gym"],
  breaks: [{ first: date(40), last: date(53) }],
};
/**
 * What each version of the database has: 2 is 0.2.0 to 0.6.0, 4 is 0.8.0, 5 is 0.9.0, 6
 * is 0.10.0, 7 is 0.11.0, 8 is 0.12.0, and 9 is 0.13.0 to 1.1.0.
 */
const saves = {
  1: { settings, days, weeks: [] },
  2: { settings, days, weeks },
  4: { ...later, weeks },
  5: latest,
  6: latest,
  7: { ...latest, settings: { ...latest.settings, sizes: { ...sizes, bra: "UK" } } },
  8: { ...latest, settings: { ...latest.settings, sizes: { ...sizes, bra: "UK" } } },
  9: { ...latest, settings: { ...latest.settings, sizes: { ...sizes, bra: "UK" } } },
};
/** What 0.11.0 can save as well. */
const renamed = [{ from: "Bathroom", to: "Gym" }];
async function olderVersion(page: Page, version: keyof typeof saves, keep = false) {
  await page.clock.setFixedTime(on(30));
  await page.goto("/icon.svg");
  await page.evaluate(
    ([settings, days, weeks, calendar, renamed, version, keep]) =>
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
            if (version > 5)
              transaction.objectStore("settings").put(calendar, "calendar");
            if (version > 6)
              transaction.objectStore("settings").put(renamed, "renamed scales");
            if (version > 7)
              transaction.objectStore("settings").put(["weight", "tdee"], "home");
            for (const week of weeks) transaction.objectStore("weeks").put(week);
          }
          transaction.oncomplete = () => {
            if (keep) Object.assign(window, { database });
            else database.close();
            resolve();
          };
        };
      }),
    [
      saves[version].settings,
      saves[version].days,
      saves[version].weeks,
      version > 8 ? { ...calendar, not_breaks } : calendar,
      renamed,
      version,
      keep,
    ] as const,
  );
}

/** The settings with anything that's new, among everything else that's kept with them. */
const withNew = (one: unknown) => {
  if (typeof one !== "object") return one;
  const old = one as typeof latest.settings;
  return { sizes, ...old, macros: { ...old.macros, carb_style } };
};

test("keeps everything from the first version", async ({ page }) => {
  await firstVersion(page);
  await page.goto("/");
  await expect(card(page, "Trend weight")).toContainText(/17\d\.\d lb/);
  expect(await database(page)).toEqual({
    version: 10,
    days,
    settings: [{ ...settings, length_unit: "cm", ...untouched }],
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
    typeof one === "object" ? { ...upgraded, length_unit: "cm", ...untouched } : one,
  );
  expect(await database(page)).toEqual({ ...before, version: 10, settings });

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
    version: 10,
    settings,
    days: days.map((day) => ({ ...day, protein_g: 110.5, waist_cm: 88 })),
  });
});

test("keeps everything from 0.8.0, and only adds macros to a week when asked", async ({
  page,
}) => {
  await olderVersion(page, 4);
  // Four weeks were accepted, and the last isn't over.
  await page.clock.setFixedTime(on(27));
  const before = await database(page);
  await page.goto("/");
  const target = card(page, "This week's target");
  await expect(target).toContainText("2,030 kcal a day");
  const settings = before.settings.map((one) =>
    typeof one === "object" ? { ...one, ...untouched } : one,
  );
  const after = { ...before, version: 10, settings };
  expect(await database(page)).toEqual(after);

  await target.getByRole("button", { name: "Use these this week" }).click();
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  const { weeks, ...rest } = await database(page);
  expect({ ...rest, weeks: before.weeks }).toEqual(after);
  expect(weeks.slice(0, 3)).toEqual(before.weeks.slice(0, 3));
  expect(weeks[3]).toEqual({
    ...(before.weeks[3] as object),
    now: { date: date(21), trend_kg: expect.any(Number) },
    macros: expect.any(Object),
  });
});

test("keeps everything from 0.9.0, whatever's planned afterwards", async ({ page }) => {
  await olderVersion(page, 5);
  await page.clock.setFixedTime(on(27));
  const before = await database(page);
  await page.goto("/");
  await expect(card(page, "This week's target")).toContainText("2,030 kcal a day");
  const settings = before.settings.map(withNew);
  expect(await database(page)).toEqual({ ...before, version: 10, settings });

  await page.goto("/#plan");
  await page.getByRole("button", { name: "Add a day type" }).click();
  await page.getByLabel("Name").fill("Gym");
  await page.getByLabel("Extra calories").fill("400");
  await page.getByRole("checkbox", { name: "Sunday" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Add a break" }).click();
  await page.getByLabel("First day").fill(date(10));
  await page.getByLabel("Last day").fill(date(40));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Saved your break/)).toBeVisible();
  const { calendar, ...rest } = await database(page);
  expect(rest).toEqual({ ...before, version: 10, settings, calendar: undefined });
  expect(calendar).toMatchObject({
    day_types: [{ name: "Gym", extra_kcal: 400 }],
    breaks: [{ first: date(10), last: date(40) }],
  });
});

test("keeps everything from 0.10.0, whatever's set and renamed afterwards", async ({
  page,
}) => {
  await olderVersion(page, 6);
  await page.clock.setFixedTime(on(27));
  const before = await database(page);
  expect(before.calendar).toEqual(calendar);
  await page.goto("/");
  await expect(card(page, "This week's target")).toContainText("2,030 kcal a day");
  const after = {
    ...before,
    version: 10,
    settings: before.settings.map(withNew),
    calendar: { ...calendar, not_breaks },
  };
  expect(await database(page)).toEqual(after);

  await page.goto("/#settings");
  await page.getByText("Height and clothing sizes", { exact: true }).click();
  await page.getByLabel("Jacket size").selectOption("EU");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "Log")).toBeVisible();
  await page.goto("/#body");
  await page.getByRole("button", { name: "Rename Gym" }).click();
  await page.getByLabel("New name").fill("Pool");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Pool" })).toBeVisible();
  const { settings, days, renamed_scales, ...rest } = await database(page);
  const { settings: _, days: __, renamed_scales: ___, ...same } = after;
  expect(rest).toEqual(same);
  expect(settings).toContainEqual({
    ...latest.settings,
    macros,
    sizes: { ...sizes, jacket: "EU" },
  });
  const renamed = JSON.stringify(before.days).replaceAll('"Gym"', '"Pool"');
  expect(days).toEqual(JSON.parse(renamed));
  expect(renamed_scales).toEqual([{ from: "Gym", to: "Pool" }]);
});

test("keeps everything from 0.11.0, whatever's chosen for the main screen afterwards", async ({
  page,
}) => {
  await olderVersion(page, 7);
  await page.clock.setFixedTime(on(27));
  const before = await database(page);
  expect(before).toMatchObject({
    calendar,
    renamed_scales: renamed,
    weeks: latest.weeks,
  });
  await page.goto("/");
  await expect(card(page, "This week's target")).toContainText("2,030 kcal a day");
  await expect(card(page, "Trend weight").getByRole("slider")).toBeVisible();
  const after = {
    ...before,
    version: 10,
    settings: before.settings.map(withNew),
    calendar: { ...calendar, not_breaks },
  };
  expect(await database(page)).toEqual(after);

  await page.goto("/#choose");
  await page.getByLabel("Something to add").selectOption("Protein");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.goto("/#home");
  await expect(card(page, "Protein")).toContainText("111 g");
  expect(await database(page)).toEqual({ ...after, home: ["weight", "protein_g"] });
});

test("keeps everything from 0.12.0, and only adds what wasn't a break", async ({
  page,
}) => {
  await olderVersion(page, 8);
  const before = await database(page);
  expect(before).toMatchObject({ calendar, home: ["weight", "tdee"] });
  await page.goto("/");
  await expect(card(page, "TDEE").getByRole("slider")).toBeVisible();
  const after = {
    ...before,
    version: 10,
    settings: before.settings.map(withNew),
    calendar: { ...calendar, not_breaks },
  };
  expect(await database(page)).toEqual(after);

  await openImport(page);
  const rows = Array.from({ length: 80 }, (_, n) => {
    const isBreak = n >= 40 && n < 54;
    return `${date(n - 80)},${88 - n * 0.06},${isBreak ? 2500 : 1900 + (n % 3) * 50}`;
  });
  const file = ["date,weight_kg,kcal", ...rows].join("\n");
  await importPicker(page).setInputFiles(csv(file));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText("won't ask about that again")).toBeFocused();
  const { days: _, ...rest } = await database(page);
  const { days: __, ...same } = after;
  const no = [{ first: date(-40), last: date(-27) }];
  expect(rest).toEqual({ ...same, calendar: { ...calendar, not_breaks: no } });
});

test("keeps everything from 1.1.0, and the carbs of a week they've accepted", async ({
  page,
}) => {
  await olderVersion(page, 9);
  await page.clock.setFixedTime(on(27));
  const before = await database(page);
  await page.goto("/");
  const target = card(page, "This week's target");
  // 2,030 kcal, less 89 to 111 g of protein and 33.3 g of fat.
  await expect(target.getByText("at most 322 to 344 g")).toBeVisible();
  const after = { ...before, version: 10, settings: before.settings.map(withNew) };
  expect(await database(page)).toEqual(after);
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
  // It only explains the wait if it's a long one. In Firefox it can be 15 seconds.
  const announced = updated.getByRole("status").filter({ hasText: /\S/ });
  await expect(announced).toHaveCount(0);
  await expect(announced).toBeVisible();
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
  expect(after.settings).toEqual([{ ...settings, length_unit: "cm", ...untouched }]);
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
