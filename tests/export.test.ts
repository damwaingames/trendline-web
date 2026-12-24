import { readFileSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  card,
  csv,
  csvPicker,
  database,
  date,
  download,
  type Entry,
  IPHONE,
  on,
  openBackup,
  openImport,
  picker,
  pretend,
  restore,
  setUp,
  shareSheet,
} from "./app";

const EXPORT = "Export as CSV";
/** Someone who's set up, with only these logged. */
const begin = (page: Page, days: Entry[] = [], unit = "kg") =>
  restore(page, {
    app: "trendline",
    format: 2,
    made: date(0),
    settings: {
      unit,
      guess_kcal: null,
      plan: { kind: "own", goal: "lose", rate: 0.5, floor_kcal: 1500 },
    },
    days,
    weeks: [],
  });
async function bring(page: Page, content: string, says: string | RegExp) {
  await openImport(page);
  await csvPicker(page).setInputFiles(csv(content));
  if (says !== NOTHING) {
    await page.getByRole("button", { name: "Import", exact: true }).click();
  }
  await expect(page.getByText(says)).toBeVisible();
}
const NOTHING = "Everything in this file is already here. Nothing changed.";
async function exported(page: Page) {
  await openBackup(page);
  return download(page, EXPORT);
}
/** What an app with nothing logged has after importing it. */
async function inEmptyApp(browser: Browser, content: string, now: Date) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  await begin(page);
  await bring(page, content, /^Added [\d,]+ days?\./);
  const { days } = await database(page);
  await context.close();
  return days;
}
/** Each day's numbers, read without any of the app's code. */
function numbers(content: string) {
  const [titles, ...rows] = content
    .trim()
    .split(/\r?\n/)
    .map((row) => row.split(","));
  const number = (cell: string) => (cell ? Number(cell) : null);
  const [day, kg, kcal] = ["date", "weight_kg", "kcal"].map((is) => titles.indexOf(is));
  return rows
    .map((row) => [row[day], number(row[kg]), number(row[kcal])])
    .filter(([, kg, kcal]) => kg !== null || kcal !== null);
}

test.beforeEach(({ page }) => page.clock.setFixedTime(on(20)));

test("exports exactly what the terminal app gave it", async ({ page, browser }) => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
  const sample = read("history.csv");
  const now = new Date(`${JSON.parse(read("history.json")).today}T12:00`);
  await page.clock.setFixedTime(now);
  await begin(page);
  await bring(page, sample, "Added 34 days.");
  const { name, text } = await exported(page);
  expect(name).toBe("trendline-2026-02-09.csv");
  expect(numbers(text)).toHaveLength(34);
  expect(numbers(text)).toEqual(numbers(sample));

  const { days } = await database(page);
  await bring(page, text, NOTHING);
  expect((await database(page)).days).toEqual(days);
  expect(await inEmptyApp(browser, text, now)).toEqual(days);
});

const TITLES = "date,weight_kg,kcal\r\n";
for (const [name, days, rows] of [
  [
    "every decimal, in kg and oldest first",
    [
      { date: date(3), weight_kg: 177.2 * 0.45359237, kcal: 0.1 + 0.2 },
      { date: date(1), weight_kg: 0.0000001, kcal: 1_000_000 },
      { date: date(2), weight_kg: 80.42567, kcal: 2018.125 },
      { date: "1950-01-01", weight_kg: 80, kcal: 0 },
    ],
    [
      "1950-01-01,80,0",
      "2026-01-06,1e-7,1000000",
      "2026-01-07,80.42567,2018.125",
      "2026-01-08,80.376567964,0.30000000000000004",
    ],
  ],
  [
    "only weights",
    [
      { date: date(1), weight_kg: 80.4, kcal: null },
      { date: date(3), weight_kg: 80.1, kcal: null },
    ],
    ["2026-01-06,80.4,", "2026-01-08,80.1,"],
  ],
  [
    "only calories",
    [
      { date: date(1), weight_kg: null, kcal: 2100.5 },
      { date: date(3), weight_kg: null, kcal: 0 },
    ],
    ["2026-01-06,,2100.5", "2026-01-08,,0"],
  ],
] as const) {
  test(`exports ${name}`, async ({ page, browser }) => {
    await begin(page, [...days], "lb");
    const { text } = await exported(page);
    expect(text).toBe(TITLES + rows.map((row) => `${row}\r\n`).join(""));
    const kept = (await database(page)).days;
    expect(kept).toHaveLength(days.length);
    await bring(page, text, NOTHING);
    expect(await inEmptyApp(browser, text, on(20))).toEqual(kept);
  });
}

test("exports 20 years of days", async ({ page, browser }) => {
  test.slow();
  const count = 20 * 365;
  const days = Array.from({ length: count }, (_, n) => ({
    date: date(21 - count + n),
    weight_kg: 90 + 8 * Math.sin(n / 200),
    kcal: 2300 + ((n * 37) % 300) / 7,
  }));
  await begin(page, days);
  const { text } = await exported(page);
  expect(await inEmptyApp(browser, text, on(20))).toEqual(days);
  await bring(page, text, NOTHING);
});

test("says what's in it, and that it isn't a backup", async ({ page }) => {
  await page.goto("/#backup");
  await expect(picker(page)).toBeVisible();
  // There's nothing to export before setup.
  await expect(card(page, EXPORT)).toBeHidden();
  await setUp(page);
  await openBackup(page);
  for (const says of [
    "your weights, in kg, and calories only",
    "terminal app and spreadsheets can open it",
    "It isn't a backup, as it has no settings or targets",
  ]) {
    await expect(card(page, EXPORT)).toContainText(says);
  }
  const { name } = await download(page, EXPORT);
  expect(name).toBe(`trendline-${date(20)}.csv`);
  await expect(card(page, EXPORT).getByRole("status")).toHaveText(
    "The CSV file has gone to your browser's downloads. Check that it's there.",
  );
  // The other one is still the backup.
  await expect(page.getByText("No backup yet.")).toBeVisible();
  expect(JSON.stringify(await database(page))).not.toContain("last_backup");
  await download(page);
  await page.clock.setFixedTime(on(21));
  await download(page, EXPORT);
  await expect(page.getByText("Last backup: Sun 25 January.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Last backup: Sun 25 January.")).toBeVisible();
});

test("doesn't make a file when nothing's logged, or if it can't be read", async ({
  page,
}) => {
  let files = 0;
  page.on("download", () => {
    files += 1;
  });
  await begin(page);
  await openBackup(page);
  const button = page.getByRole("button", { name: EXPORT });
  const status = card(page, EXPORT).getByRole("status");
  await button.click();
  await expect(status).toHaveText(
    "Nothing's logged yet, so there's nothing to export.",
  );
  await page.evaluate(() => {
    IDBObjectStore.prototype.getAll = () => {
      throw new DOMException("No", "UnknownError");
    };
  });
  await button.click();
  await expect(status).toHaveText(
    "Something went wrong, so the CSV file may not have been saved.",
  );
  await page.reload();
  // This would come after any that the others made.
  await download(page);
  expect(files).toBe(1);
});

test("goes to the share sheet on an iPhone", async ({ page }) => {
  await pretend(page, IPHONE, 5);
  const { answer, last } = await shareSheet(page);
  await begin(page, [{ date: date(1), weight_kg: 80.4, kcal: 2018.4 }]);
  await openBackup(page);
  const none = page.getByText(/Last backup: Mon 5 January\./);
  await expect(none).toBeVisible();
  const section = card(page, EXPORT);
  const button = section.getByRole("button", { name: EXPORT });
  const status = section.getByRole("status");

  await answer("AbortError");
  await button.click();
  await expect(status).toHaveText(
    "The share sheet was closed, so no CSV file was made.",
  );
  await answer("NotAllowedError");
  await button.click();
  await expect(status).toHaveText("This couldn't be shared.");
  const { text } = await download(page, "Download it instead");
  await expect(status).toContainText("Check that it's there.");

  await answer("");
  await button.click();
  await expect(status).toHaveText("CSV file made. Check that it's where you saved it.");
  expect(await last()).toEqual({
    keys: ["files"],
    name: `trendline-${date(20)}.csv`,
    text: `${TITLES}2026-01-06,80.4,2018.4\r\n`,
  });
  expect(text).toBe((await last()).text);
  await expect(none).toBeVisible();
});

test("can be exported by keyboard alone", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await setUp(page);
  await openBackup(page);
  await picker(page).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: EXPORT })).toBeFocused();
  await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  await expect(card(page, EXPORT).getByRole("status")).toContainText(
    "Check that it's there",
  );
});
