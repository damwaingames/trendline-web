import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  csv,
  database,
  date,
  download,
  importPicker,
  noCalendar,
  offer,
  on,
  openBackup,
  openImport,
  own,
  restore,
  untouched,
} from "./app";

/** The columns the terminal app writes, which are all that 0.6.0 of it can read. */
const [TITLES] = readFileSync(new URL("history.csv", import.meta.url), "utf8").split(
  /\r?\n/,
);
const blanks = ",".repeat(26);
const toFat = ",".repeat(24);
/** What either app writes for these. One break starts between two logged days. */
const FILE = [
  `${TITLES},break_until`,
  `${date(0)},80.4,2200${blanks},${date(13)}`,
  `${date(1)},,2300${toFat}30,eye,,`,
  `${date(1)},,${toFat}31,scale,Bathroom,`,
  `${date(56)},,${blanks},${date(69)}`,
  `${date(57)},80.1,${blanks},`,
  `${date(118)},,${blanks},${date(131)}`,
  `${date(200)},,${blanks},${date(206)}`,
  "",
].join("\r\n");
const DAYS = [
  { date: date(0), weight_kg: 80.4, kcal: 2200 },
  {
    ...{ date: date(1), weight_kg: null, kcal: 2300 },
    body_fat: [
      { method: "eye", device: "", low: 30, high: 30 },
      { method: "scale", device: "Bathroom", low: 31, high: 31 },
    ],
  },
  { date: date(57), weight_kg: 80.1, kcal: null },
];
const BREAKS = [
  { first: date(0), last: date(13) },
  { first: date(56), last: date(69) },
  { first: date(118), last: date(131) },
  { first: date(200), last: date(206) },
];

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const choose = (page: Page, content: string) =>
  importPicker(page).setInputFiles(csv(content));
const breaks = async (page: Page) => (await database(page)).calendar?.breaks;

test.beforeEach(({ page }) => page.clock.setFixedTime(on(120)));

test("takes breaks from the terminal app and gives them back unchanged", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  await choose(page, FILE);
  await press(page, "Import");
  await expect(page.getByText("Added 3 days")).toBeFocused();
  expect(await breaks(page)).toEqual(BREAKS);
  expect((await database(page)).days).toEqual(DAYS);
  await openBackup(page);
  await expect(card(page, "Export as CSV")).toContainText("version 0.7.0 or newer");
  expect((await download(page, "Export as CSV")).text).toBe(FILE);
});

const NOTHING = "Everything in this file is already here. Nothing changed.";
const OVERLAPS =
  "The break from Tue 10 March 2026 to Fri 20 March 2026 is left out, as it overlaps the one you have from Mon 2 March 2026 to Sun 15 March 2026.";

test("only adds breaks that fit with the ones here, and says why it leaves any out", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  await choose(page, `date,break_until\n${date(56)},${date(69)}`);
  await press(page, "Import");
  await expect(page.getByText("Added your break from Mon 2 March 2026")).toBeFocused();
  await choose(page, `date,break_until\n${date(56)},${date(69)}`);
  await expect(page.getByText(NOTHING)).toBeFocused();

  const file = `date,kcal,break_until\n${date(0)},2300,${date(13)}\n${date(64)},,${date(74)}`;
  await choose(page, file);
  const question = page.getByRole("region", { name: "Import this file?" });
  await expect(question).toContainText(
    "1 break is new: Mon 5 January 2026 to Sun 18 January 2026.",
  );
  await expect(question).toContainText(OVERLAPS);
  await press(page, "Import");
  await expect(page.getByText(OVERLAPS)).toBeFocused();
  const added = [
    { first: date(0), last: date(13) },
    { first: date(56), last: date(69) },
  ];
  expect(await breaks(page)).toEqual(added);

  await choose(page, file);
  await expect(page.getByText(OVERLAPS)).toBeFocused();
  await expect(page.getByText("Everything else in this file is already")).toBeVisible();
  await expect(page.getByText("Nothing changed.")).toBeVisible();
  expect(await breaks(page)).toEqual(added);
});

/** Someone who's set up, with these days and breaks. */
const have = (page: Page, calendar: object, more: object = {}) =>
  restore(page, {
    app: "trendline",
    format: 10,
    made: date(120),
    settings: {
      unit: "kg",
      length_unit: "cm",
      guess_kcal: null,
      plan: own,
      ...untouched,
    },
    days: [],
    weeks: [],
    calendar: { ...noCalendar, ...calendar },
    renamed_scales: [],
    home: ["weight"],
    ...more,
  });

test("doesn't bring back a break they've said wasn't one", async ({ page }) => {
  const not_breaks = [
    { first: date(56), last: date(69) },
    { first: date(90), last: date(103) },
  ];
  await have(page, { not_breaks });
  await openImport(page);
  await choose(
    page,
    `date,break_until\n${date(56)},${date(69)}\n${date(89)},${date(103)}`,
  );
  await press(page, "Import");
  await expect(
    page.getByText("The break from Mon 2 March 2026 to Sun 15 March 2026 is left out"),
  ).toBeFocused();
  const { calendar } = await database(page);
  expect(calendar?.breaks).toEqual([{ first: date(89), last: date(103) }]);
  expect(calendar?.not_breaks).toEqual(not_breaks);
});

test("keeps breaks for someone on a supervised diet, and gives them no targets", async ({
  page,
}) => {
  const old = { first: date(56), last: date(69) };
  await have(
    page,
    { breaks: [old] },
    {
      settings: {
        unit: "kg",
        length_unit: "cm",
        guess_kcal: null,
        plan: { kind: "supervised", kcal: 800 },
        ...untouched,
      },
    },
  );
  const days = Array.from({ length: 40 }, (_, n) => `${date(80 + n)},80,1900,`);
  await openImport(page);
  await choose(
    page,
    ["date,weight_kg,kcal,break_until", ...days, `${date(120)},80,,${date(133)}`].join(
      "\n",
    ),
  );
  await expect(page.getByRole("region", { name: "Import this file?" })).toContainText(
    "Breaks don't show or change anything while you're on a medically supervised diet.",
  );
  await press(page, "Import");
  await expect(page.getByText("Added 41 days.")).toBeFocused();
  const after = await database(page);
  expect(after.calendar?.breaks).toEqual([old, { first: date(120), last: date(133) }]);
  await page.getByRole("link", { name: "See your entries" }).click();
  await expect(card(page, "Log")).toBeVisible();
  await expect(offer(page)).toBeHidden();
  await expect(page.getByText("break", { exact: false })).toBeHidden();
  expect(after.weeks).toEqual([]);
});

test("exports breaks when nothing's logged", async ({ page }) => {
  await have(page, { breaks: [{ first: date(200), last: date(206) }] });
  await openBackup(page);
  expect((await download(page, "Export as CSV")).text).toBe(
    `${TITLES},break_until\r\n${date(200)},,${blanks},${date(206)}\r\n`,
  );
});

test("offers the same new target as a break added by hand, and keeps accepted weeks", async ({
  page,
}) => {
  const week = {
    ...{ goal: "lose", rate: 0.5, start: date(117), since: date(117), kcal: 1900 },
    ...{ days: Array(7).fill(1900), floor_kcal: 1500, limit: null },
    ...{ without_kcal: 1900, change_kg: -0.4 },
  };
  const days = Array.from({ length: 120 }, (_, n) => ({
    date: date(n),
    weight_kg: 90 - n * 0.05,
    kcal: 2000,
  }));
  const add = {
    async "by hand"() {
      await page.goto("/#plan");
      await press(page, "Add a break");
      await page.getByLabel("First day").fill(date(120));
      await press(page, "Save");
      await expect(page.getByText("Saved your break")).toBeVisible();
    },
    async "from a file"() {
      await openImport(page);
      await choose(page, `date,break_until\n${date(120)},${date(133)}`);
      await press(page, "Import");
      await expect(page.getByText("Added your break")).toBeVisible();
    },
  };
  const found = [];
  for (const how of ["by hand", "from a file"] as const) {
    await have(page, { turned_down: date(110) }, { days, weeks: [week] });
    await add[how]();
    const { weeks, calendar } = await database(page);
    expect(weeks).toEqual([week]);
    await page.goto("/#home");
    await expect(offer(page)).toContainText("kcal a day");
    found.push({ calendar, offer: await offer(page).textContent() });
  }
  expect(found[1]).toEqual(found[0]);
});
