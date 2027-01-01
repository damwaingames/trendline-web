import { readFileSync } from "node:fs";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  card,
  comeBack,
  database,
  date,
  download,
  failLater,
  IPHONE,
  lastBackup,
  marks,
  noCalendar,
  on,
  openBackup,
  picker,
  pretend,
  restore,
  setUp,
  shareSheet,
  untouched,
  upload,
  weight,
} from "./app";

/**
 * One in each format. Never change or delete them, as people will still have files like
 * them. If the format changes, add another.
 */
const samples = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((format) =>
  readFileSync(new URL(`backup-${format}.json`, import.meta.url), "utf8").trim(),
);
const MADE = 48;
/** By name, as the terminal app has them. */
const { charts } = JSON.parse(
  readFileSync(new URL("charts.json", import.meta.url), "utf8"),
).people[0];

const days = (count: number) =>
  Array.from({ length: count }, (_, day) => ({
    date: date(day),
    weight_kg: day % 7 === 6 ? null : (190 - day * 0.13) * 0.45359237,
    kcal: day % 9 === 8 ? null : 2150 + ((day * 37) % 200),
  }));
const own = { kind: "own", goal: "lose", rate: 0.5, floor_kcal: 1500 };
const settings = {
  unit: "kg",
  length_unit: "cm",
  guess_kcal: 2500,
  plan: own,
  ...untouched,
};
const file = {
  app: "trendline",
  format: samples.length,
  made: date(20),
  settings,
  days: days(20),
  weeks: [] as object[],
  calendar: noCalendar,
  renamed_scales: [] as object[],
  home: ["weight"],
};
const week = {
  goal: "lose",
  rate: 0.5,
  start: date(14),
  since: date(14),
  kcal: 2000,
  days: Array(7).fill(2000),
  floor_kcal: 1500,
  limit: null,
  without_kcal: 2000,
  change_kg: -0.4,
};

/** Every number on the main screen, with the table open. */
async function everything(page: Page) {
  await page.goto("/#home");
  await expect(card(page, "Trend weight")).toBeVisible();
  await page.getByText("Show as a table").click();
  await expect(page.getByRole("table")).toBeVisible();
  const text = await page.getByRole("main").innerText();
  await page.getByText("Show as a table").click();
  return text;
}
const records = async (page: Page) => {
  const {
    settings,
    days,
    weeks,
    calendar = noCalendar,
    renamed_scales = [],
    home = ["weight"],
  } = await database(page);
  // The rest of what's in settings is about this browser.
  const own = settings.filter((one) => typeof one === "object");
  return { settings: own, days, weeks, calendar, renamed_scales, home };
};
const question = (page: Page) =>
  page.getByRole("region", { name: /^Restore the backup/ });

for (const unit of ["kg", "lb"] as const) {
  test(`restores exactly into an empty browser, in ${unit}`, async ({
    page,
    browser,
  }) => {
    await page.clock.setFixedTime(on(40));
    await setUp(page, { unit, weight: unit === "kg" ? "84.1" : "185.4", burn: "2500" });
    await comeBack(page, days(40));
    await page.getByRole("button", { name: "Accept" }).click();
    await expect(card(page, "This week's target")).toContainText(
      "The next one is due on",
    );
    await page.clock.setFixedTime(on(47));
    await comeBack(page, days(47).slice(41));
    await page.getByRole("button", { name: "Accept" }).click();
    // Or the backup could be made before it's saved.
    await expect(page.getByText("Accepted:")).toBeVisible();
    await openBackup(page);
    const { name, text } = await download(page);
    expect(name).toBe(`trendline-backup-${date(47)}.json`);
    const before = await records(page);
    expect(before.weeks).toHaveLength(2);
    expect(before.days).toHaveLength(47);
    const screen = await everything(page);
    expect(screen).toContain(` ${unit}`);
    expect(screen).toContain("Last backup: Sat 21 February");

    const context = await browser.newContext();
    const empty = await context.newPage();
    await empty.clock.setFixedTime(on(47));
    await empty.goto("/");
    await empty.getByRole("link", { name: "Restore a backup" }).click();
    await picker(empty).setInputFiles(upload(text));
    await expect(question(empty)).toBeFocused();
    await expect(question(empty)).toContainText("It has 47 days and 2 weekly targets.");
    await expect(question(empty)).not.toContainText("replaces");
    await empty.getByRole("button", { name: "Restore", exact: true }).click();
    const done = empty.getByText("Restored 47 days and 2 weekly targets");
    await expect(done).toBeFocused();
    expect(await records(empty)).toEqual(before);
    expect(await everything(empty)).toBe(screen);
    await context.close();
  });
}

for (const [n, sample] of samples.entries()) {
  test(`reads a file in format ${n + 1}, and writes the same one in every browser`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(on(MADE));
    await setUp(page, { unit: "kg" });
    await restore(page, sample);
    const latest = sample
      .replace(/"format":\d+/, `"format":${samples.length}`)
      // Measurements were only shown in cm before format 4.
      .replace('"unit":"lb","guess', '"unit":"lb","length_unit":"cm","guess');
    const parsed = JSON.parse(latest);
    // Before format 5, nobody could change these.
    const now = {
      calendar: noCalendar,
      renamed_scales: [],
      home: ["weight"],
      ...parsed,
      settings: { ...untouched, ...parsed.settings },
    };
    // Before format 10, nobody had said how their labels count carbs.
    now.settings.macros = { carb_style: "UK/EU", ...now.settings.macros };
    // Before format 9, it never asked about these.
    now.calendar = { not_breaks: [], ...now.calendar };
    const { settings, days, weeks, calendar, renamed_scales, home } = now;
    expect(await records(page)).toEqual({
      settings: [settings],
      days,
      weeks,
      calendar,
      renamed_scales,
      home,
    });
    await expect(card(page, "Trend weight")).toContainText("189.4 lb");
    await expect(card(page, "TDEE")).toContainText("2,743 kcal");
    await expect(card(page, "This week's target")).toContainText("2,233 kcal a day");
    await openBackup(page);
    // Whichever it came from, the new one is in the latest format.
    const { text } = await download(page);
    expect(JSON.parse(text)).toEqual(now);
    // Every sample has its settings in the order that they're written in.
    if (n + 1 === samples.length) expect(text).toBe(sample);
  });
}

test("restores everything the app can save", async ({ page }) => {
  await page.clock.setFixedTime(on(20));
  const west = { ...week, start: date(20), since: date(19) };
  const { rate: _, ...stay } = own;
  const { rate: __, ...stayed } = week;
  for (const change of [
    {
      settings: {
        unit: "lb",
        length_unit: "in",
        guess_kcal: null,
        plan: { kind: "supervised", kcal: 800 },
        ...untouched,
        // From before they ticked the box, in case they untick it.
        goals: { weight_kg: 60.5, bmi: null, body_fat: { low: 0.5, high: 99.5 } },
      },
    },
    {
      settings: { ...settings, guess_kcal: 1, plan: { kind: "supervised", kcal: 1e6 } },
    },
    { settings: { ...settings, plan: { ...stay, goal: "stay", floor_kcal: 1200 } } },
    { settings: { ...settings, plan: { ...own, goal: "gain", rate: 100 } } },
    // They logged and accepted these somewhere it was already tomorrow.
    { days: days(22), weeks: [west] },
    {
      weeks: [
        { ...stayed, goal: "stay", limit: "floor", without_kcal: -50, change_kg: 0 },
      ],
    },
    {
      settings: {
        ...settings,
        height_cm: 499.9,
        goals: { weight_kg: 0.1, bmi: 1e6, body_fat: null },
        macros: {
          protein: { low: 0.1 + 0.2, high: 1e9 },
          fat_floor: 0,
          fibre_g: 0.1,
          carb_style: "US",
          lean_loss: { low: 0.1, high: 99.9 },
          use_scale: false,
        },
      },
      weeks: [
        { ...week, fibre_g: 30, now: { date: date(13), trend_kg: 80.123456789 } },
        {
          ...week,
          start: date(21),
          since: date(21),
          macros: {
            kg: -3.5,
            protein: { low: 1, high: 2 },
            fat_floor: 0,
            lean: { method: "dexa", device: "", day: date(4), low_kg: -9, high_kg: 2 },
            carbs: { style: "UK/EU", fibre_g: 0 },
          },
        },
      ],
    },
    { weeks: [week, { ...week, start: date(17), since: date(19), limit: "cap" }] },
    {
      days: [
        { date: "1950-01-01", weight_kg: 699.999, kcal: 1e6 },
        { date: "1952-02-29", weight_kg: 0.0001, kcal: null },
        { date: "1952-03-01", weight_kg: 80.42567, kcal: 0.1 + 0.2 },
        { date: date(20), weight_kg: null, kcal: 0 },
      ],
    },
    {
      days: [
        {
          date: date(18),
          weight_kg: null,
          kcal: null,
          body_fat: [
            { method: "dexa", device: "", low: 0.1 + 0.2, high: 99.9 },
            { method: "scale", device: "", low: 31.4, high: 31.4 },
            { method: "scale", device: ' "Gym", up ', low: 28, high: 28 },
          ],
        },
        { date: date(19), weight_kg: null, kcal: null, fibre_g: 0, carbs_g: 1e9 },
        { date: date(20), weight_kg: 80, kcal: null, right_ankle_cm: 9.1 * 2.54 },
      ],
    },
    {
      weeks: [{ ...week, types: ["Gym", ...Array(6).fill("")] }],
      calendar: {
        day_types: [
          { name: "a".repeat(200), extra_kcal: 1e6 },
          { name: "Plain days", extra_kcal: 0 },
        ],
        usual_week: [...Array(6).fill("Plain days"), ""],
        changed: [
          { date: "1950-01-01", type: "a".repeat(200) },
          { date: "2099-12-31", type: "" },
        ],
        breaks: [
          { first: "1950-01-01", last: "2026-01-20" },
          { first: "2026-01-21", last: "2026-01-21" },
          { first: "2026-01-22", last: "2099-12-31" },
        ],
        turned_down: date(3),
        not_breaks: [],
      },
    },
    {
      settings: {
        ...settings,
        sizes: { dress: "UK", bra: "EU", trousers: "EU", shirt: "cm", jacket: "EU" },
      },
      renamed_scales: [
        { from: "", to: "a".repeat(200) },
        { from: "a".repeat(200), to: ' "Gym", up ' },
      ],
    },
    // Everything there is.
    { home: Object.keys(charts).concat("rate", "changes", "breaks", "unlogged") },
    { days: [] },
    // This goes last, as the ones after it would keep these.
    {
      calendar: {
        ...noCalendar,
        not_breaks: [
          { first: "1950-01-01", last: "2026-01-20" },
          { first: "2026-01-20", last: "2099-12-31" },
        ],
      },
    },
  ]) {
    const changed = { ...file, ...change };
    await restore(page, changed);
    const { settings, days, weeks, calendar, renamed_scales, home } = changed;
    expect(await records(page)).toEqual({
      settings: [settings],
      days,
      weeks,
      calendar,
      renamed_scales,
      home,
    });
    await openBackup(page);
    expect(JSON.parse((await download(page)).text)).toEqual(changed);
  }
});

/** Saves a backup from the app, and restores it into another browser. */
async function move(page: Page, browser: Browser, day: number) {
  await openBackup(page);
  const { text } = await download(page);
  const before = await records(page);
  const context = await browser.newContext();
  const empty = await context.newPage();
  await empty.clock.setFixedTime(on(day));
  await restore(empty, text);
  expect(await records(empty)).toEqual(before);
  await context.close();
  return before;
}

test("restores what's logged and accepted while the date was wrong", async ({
  page,
  browser,
}) => {
  await page.clock.setFixedTime(on(30));
  await setUp(page, { burn: "2500" });
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(card(page, "This week's target")).toContainText(
    "The next one is due on",
  );
  await openBackup(page);
  const { text } = await download(page);
  const early = await records(page);

  await page.clock.setFixedTime(on(0));
  const { days, weeks } = await move(page, browser, 0);
  expect(days).toMatchObject([{ date: date(30) }]);
  expect(weeks).toMatchObject([{ start: date(30), since: date(30) }]);
  // The one they made before putting the date right works too.
  await restore(page, text);
  expect(await records(page)).toEqual(early);

  // The app used to offer that week again, so it was given long before it starts.
  await restore(page, {
    ...file,
    weeks: [{ ...week, start: date(30), since: date(0) }],
  });
  const again = await move(page, browser, 0);
  expect(again.weeks).toMatchObject([{ start: date(30), since: date(0) }]);
});

test("restores a target far from what they burn", async ({ page, browser }) => {
  await page.clock.setFixedTime(on(0));
  await setUp(page, { burn: "2500", floor: "800000" });
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(card(page, "This week's target")).toContainText("800,000 kcal a day");
  const { weeks } = await move(page, browser, 0);
  expect((weeks[0] as { change_kg: number }).change_kg).toBeGreaterThan(700);
});

for (const [name, first] of [
  ["one day near each end", null],
  ["every day", "1950-01-01"],
] as const) {
  test(`still works with ${name} of the dates it takes`, async ({ page }) => {
    test.slow();
    await page.clock.setFixedTime(on(0));
    const all: object[] = [];
    const days: string[] = [];
    const [start, end] = [Date.parse("1950-01-01"), Date.parse("2099-12-31")];
    for (let at = start; at <= end; at += first ? 864e5 : end - start) {
      const day = new Date(at).toISOString().slice(0, 10);
      days.push(day);
      all.push({ date: day, weight_kg: 80 + Math.sin(at / 4e9), kcal: 2200 });
    }
    await restore(page, { ...file, days: all });
    await expect(card(page, "TDEE")).toContainText("kcal");
    const everything = page.getByRole("button", { name: "Everything" });
    const took = await everything.evaluate(async (button: HTMLElement) => {
      const before = performance.now();
      button.click();
      await new Promise((next) => setTimeout(next));
      return performance.now() - before;
    });
    // Safari took over a minute to draw these, and it's one or two seconds now.
    expect(took).toBeLessThan(15_000);
    // Charts stop at today.
    const past = days.filter((day) => day <= date(0));
    await expect.poll(() => marks(page, "dots")).toBe(past.length);
  });
}

test("works with a large history", async ({ page }) => {
  test.slow();
  const first = -20 * 365;
  const history = Array.from({ length: 20 * 365 }, (_, n) => ({
    date: date(first + n),
    weight_kg: 90 + Math.round(80 * Math.sin(n / 200)) / 10,
    kcal: 2300 + ((n * 37) % 300),
  }));
  const weeks = Array.from({ length: 1000 }, (_, n) => {
    const start = date(first + 100 + n * 7);
    return { ...week, start, since: start };
  });
  const large = { ...file, made: date(0), days: history, weeks };
  await page.clock.setFixedTime(on(0));
  await restore(page, large);
  expect(await records(page)).toEqual({
    settings: [settings],
    days: history,
    weeks,
    calendar: noCalendar,
    renamed_scales: [],
    home: ["weight"],
  });
  await openBackup(page);
  expect((await download(page)).text).toBe(JSON.stringify(large));
});

test("refuses a file with anything wrong, says what, and changes nothing", async ({
  page,
}) => {
  test.slow();
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await openBackup(page);
  const before = await database(page);
  const day = file.days[0];
  const oneDay = (changes: object) => ({ ...file, days: [{ ...day, ...changes }] });
  const fat = { method: "scale", device: "Bathroom", low: 31, high: 32 };
  const oneFat = (changes: object) => oneDay({ body_fat: [{ ...fat, ...changes }] });
  const plan = (changes: object) => ({
    ...file,
    settings: { ...settings, plan: { ...own, ...changes } },
  });
  const oneWeek = (changes: object) => ({ ...file, weeks: [{ ...week, ...changes }] });
  const macros = (changes: object) => ({
    ...file,
    settings: { ...settings, macros: { ...untouched.macros, ...changes } },
  });
  const goals = (changes: object) => ({
    ...file,
    settings: { ...settings, goals: { ...untouched.goals, ...changes } },
  });
  const basis = { kg: 60, protein: { low: 1, high: 2 }, fat_floor: 0.6, lean: null };
  const lean = { method: "dexa", device: "", day: date(4), low_kg: 59, high_kg: 61 };
  const oneLean = (changes: object) =>
    oneWeek({ macros: { ...basis, lean: { ...lean, ...changes } } });
  const { sizes, ...unsized } = settings;
  const { height_cm, goals: _goals, macros: _macros, ...inFormat4 } = unsized;
  const { home: _home, renamed_scales: _renamed, ...before7 } = file;
  const { not_breaks: _not, ...older } = noCalendar;
  const { carb_style: _style, ...unstyled } = untouched.macros;
  const inFormat9 = { ...file, format: 9, settings: { ...settings, macros: unstyled } };
  const inFormat8 = { ...inFormat9, format: 8, calendar: older };
  const inFormat6 = {
    ...before7,
    calendar: older,
    settings: { ...unsized, macros: unstyled },
    format: 6,
  };
  const { calendar, ...inFormat5 } = inFormat6;
  const oldWeek = {
    ...inFormat5,
    weeks: [{ ...week, fibre_g: 30 }],
    format: 4,
    settings: inFormat4,
  };
  const planned = (changes: object) => ({
    ...file,
    calendar: { ...noCalendar, ...changes },
  });
  const sized = (changes: object) => ({
    ...file,
    settings: { ...settings, sizes: { ...sizes, ...changes } },
  });
  const gym = { name: "Gym", extra_kcal: 300 };
  const rest = { first: date(3), last: date(9) };
  const raw = (old: string, next: string) =>
    JSON.stringify(file).replace(old, () => next);
  const { kcal: _, ...noKcal } = day;
  const wrong: [string, string | object, string][] = [
    ["empty", "", "isn't a trendline backup, or it's damaged"],
    ["a picture", "\x89PNG", "isn't a trendline backup, or it's damaged"],
    ["cut short", JSON.stringify(file).slice(0, -9), "or it's damaged"],
    ["very deep", "[".repeat(1e6), "or it's damaged"],
    ["another app's", { days: [] }, "isn't a trendline backup."],
    ["null", "null", "isn't a trendline backup."],
    ["a list", "[]", "isn't a trendline backup."],
    ["format 0", { ...file, format: 0 }, "isn't a trendline backup."],
    ["format as text", { ...file, format: "1" }, "isn't a trendline backup."],
    ["huge", " ".repeat(50_000_001), "over 50 MB"],
    [
      "newer",
      { app: "trendline", format: samples.length + 1, new: 1 },
      "It's from a newer version of the app. Close the app and open it again to update it",
    ],
    ["extra", { ...file, secret: 1 }, 'something this app doesn\'t know: "secret"'],
    ["long extra", { ...file, ["x".repeat(999)]: 1 }, `"${"x".repeat(40)}…"`],
    ["extra in settings", { ...file, settings: { ...settings, sex: 1 } }, '"sex"'],
    ["extra in plan", plan({ boost: 1 }), '"boost"'],
    ["extra in a day", oneDay({ note: "" }), '"note"'],
    ["extra in a week", oneWeek({ note: "" }), '"note"'],
    ["__proto__", raw('"unit"', '"__proto__":{},"unit"'), '"__proto__"'],
    ["no days", { ...file, days: undefined }, 'no "days"'],
    ["no kcal", { ...file, days: [noKcal] }, 'no "kcal"'],
    ["days as an object", { ...file, days: {} }, "list of days can't be read"],
    ["a day as a number", { ...file, days: [1] }, "Day 1 in the file can't be read"],
    ["made", { ...file, made: "yesterday" }, "a date that doesn't exist"],
    ["30 February", oneDay({ date: "2026-02-30" }), "a date that doesn't exist"],
    ["month 13", oneDay({ date: "2025-13-01" }), "a date that doesn't exist"],
    ["date as a number", oneDay({ date: 20260105 }), "a date that doesn't exist"],
    ["date with a time", oneDay({ date: "2026-01-05T00:00" }), "doesn't exist"],
    ["1949", oneDay({ date: "1949-12-31" }), "from 1950 to 2099"],
    ["2100", oneDay({ date: "2100-01-01" }), "from 1950 to 2099"],
    ["twice", { ...file, days: [day, day] }, "Mon 5 January 2026 is there twice"],
    ["nothing", oneDay({ weight_kg: null, kcal: null }), "has nothing logged"],
    [
      "weight as text",
      oneDay({ weight_kg: "80" }),
      "Mon 5 January 2026 isn't a number",
    ],
    ["no weight", oneDay({ weight_kg: 0 }), "above 0 and under 700 kg"],
    ["heavy", oneDay({ weight_kg: 700 }), "above 0 and under 700 kg"],
    ["infinite", raw('"kcal":2150', '"kcal":1e999'), "from 0 to 1,000,000 kcal"],
    ["calories as text", oneDay({ kcal: "2000" }), "isn't a number"],
    ["just below 0", oneDay({ kcal: -0.4 }), "from 0 to 1,000,000 kcal"],
    ["too much", oneDay({ kcal: 1_000_000.4 }), "from 0 to 1,000,000 kcal"],
    ["protein below 0", oneDay({ protein_g: -1 }), "0 g or more"],
    ["infinite fat", raw('"kcal":2150', '"kcal":1,"fat_g":1e999'), "0 g or more"],
    ["protein as text", oneDay({ protein_g: "120" }), "isn't a number"],
    ["no waist", oneDay({ waist_cm: 0 }), "above 0 and under 500 cm"],
    ["big waist", oneDay({ waist_cm: 500 }), "above 0 and under 500 cm"],
    ["body fat as a number", oneDay({ body_fat: 30 }), "body fat can't be read"],
    ["body fat of 0", oneFat({ low: 0 }), "above 0% and under 100%"],
    ["body fat of 100", oneFat({ high: 100 }), "above 0% and under 100%"],
    ["backwards range", oneFat({ low: 33 }), "the lower number first"],
    ["body fat method", oneFat({ method: "guess" }), "a method this app doesn't know"],
    ["body fat device", oneFat({ device: 5 }), "a scale's name that can't be read"],
    ["extra in body fat", oneFat({ note: "" }), '"note"'],
    [
      "same source twice",
      oneDay({ body_fat: [fat, fat] }),
      "two body fat readings from the same source",
    ],
    ["unit", { ...file, settings: { ...settings, unit: "st" } }, "a unit this app"],
    [
      "unit for measurements",
      { ...file, settings: { ...settings, length_unit: "ft" } },
      "a unit this app",
    ],
    [
      "no unit for measurements",
      { ...file, settings: { ...settings, length_unit: undefined } },
      'no "length_unit"',
    ],
    ["guess", { ...file, settings: { ...settings, guess_kcal: 0 } }, "from 1 to"],
    [
      "part of a kcal in the guess",
      { ...file, settings: { ...settings, guess_kcal: 2000.5 } },
      "isn't a whole number",
    ],
    [
      "part of a kcal in the floor",
      plan({ floor_kcal: 1500.5 }),
      "isn't a whole number",
    ],
    ["part of a kcal in a target", oneWeek({ kcal: 2000.5 }), "isn't a whole number"],
    [
      "floor",
      plan({ floor_kcal: 1199 }),
      "calorie floor can't be used. This has to be from 1,200",
    ],
    ["goal", plan({ goal: "shred" }), "a goal this app doesn't know"],
    ["kind", plan({ kind: "coach" }), "a plan this app doesn't know"],
    ["rate", plan({ rate: 0 }), "above 0% and up to 100%"],
    ["rate to stay", plan({ goal: "stay" }), '"rate"'],
    ["no plan", { ...file, settings: { ...settings, plan: null } }, "a goal this app"],
    [
      "same week",
      { ...file, weeks: [week, week] },
      "Mon 19 January 2026 is there twice",
    ],
    ["six days", oneWeek({ days: Array(6).fill(2000) }), "doesn't have seven days"],
    ["low day", oneWeek({ days: [1199, ...Array(6).fill(2000)] }), "from 1,200"],
    ["low week", oneWeek({ kcal: 1199 }), "from 1,200"],
    ["low floor", oneWeek({ floor_kcal: 1000 }), "calorie floor can't be used"],
    ["limit", oneWeek({ limit: "moon" }), "a rule this app doesn't know"],
    ["given late", oneWeek({ since: date(21) }), "was given after it ended"],
    [
      "change",
      raw('"weeks":[]', `"weeks":[${JSON.stringify(week).replace("-0.4", "1e999")}]`),
      "the change expected can't be used",
    ],
    ["no change", oneWeek({ change_kg: null }), "the change expected isn't a number"],
    [
      "no goals",
      { ...file, settings: { ...settings, goals: undefined } },
      'no "goals"',
    ],
    ["goals in an old file", { ...inFormat5, format: 4 }, '"height_cm"'],
    ["tall", { ...file, settings: { ...settings, height_cm: 500 } }, "under 500 cm"],
    ["goal weight", goals({ weight_kg: 0 }), "above 0 and under 700 kg"],
    ["goal BMI", goals({ bmi: 0 }), "has to be above 0"],
    ["goal body fat", goals({ body_fat: { low: 20, high: 100 } }), "under 100%"],
    [
      "goals backwards",
      goals({ body_fat: { low: 9, high: 8 } }),
      "higher number first",
    ],
    ["extra in goals", goals({ sex: 1 }), '"sex"'],
    ["protein", macros({ protein: { low: 0, high: 1 } }), "has to be above 0"],
    ["protein backwards", macros({ protein: { low: 2, high: 1 } }), "number first"],
    ["least fat", macros({ fat_floor: -1 }), "has to be 0 or more"],
    ["fibre", macros({ fibre_g: 0 }), "has to be above 0"],
    ["share", macros({ lean_loss: { low: 0, high: 25 } }), "above 0% and under 100%"],
    ["scale", macros({ use_scale: "yes" }), "whether to use the scale"],
    ["extra in macros", macros({ note: "" }), '"note"'],
    ["fibre in a week", oneWeek({ fibre_g: "30" }), "fibre isn't a number"],
    ["trend in a week", oneWeek({ now: { date: date(1), trend_kg: 0 } }), "the trend"],
    ["macros in a week", oneWeek({ macros: { ...basis, kg: null } }), "isn't a number"],
    ["extra in those", oneWeek({ macros: { ...basis, note: "" } }), '"note"'],
    ["fat-free method", oneLean({ method: "guess" }), "a method this app doesn't know"],
    ["fat-free day", oneLean({ day: "2026-02-30" }), "a date that doesn't exist"],
    ["fat-free mass", oneLean({ low_kg: "59" }), "isn't a number"],
    ["fibre in an old week", oldWeek, '"fibre_g"'],
    ["no breaks", planned({ breaks: undefined }), 'no "breaks"'],
    ["breaks in an old file", { ...inFormat5, format: 5, calendar }, '"calendar"'],
    [
      "types in an old week",
      { ...inFormat5, format: 5, weeks: [{ ...week, types: Array(7).fill("") }] },
      '"types"',
    ],
    ["sizes in an old file", { ...inFormat6, settings: inFormat9.settings }, '"sizes"'],
    [
      "renames in an old file",
      { ...inFormat6, renamed_scales: [] },
      '"renamed_scales"',
    ],
    ["another garment's system", sized({ jacket: "AU/NZ" }), "a system this app"],
    ["a garment missing", sized({ bra: undefined }), 'no "bra"'],
    ["extra in sizes", sized({ sex: 1 }), '"sex"'],
    ["a chosen screen in an old file", { ...inFormat8, format: 7 }, '"home"'],
    [
      "something to show it can't",
      { ...file, home: ["weight", "sex"] },
      "doesn't know",
    ],
    ["something to show twice", { ...file, home: ["bmi", "bmi"] }, "twice"],
    ["nothing to show", { ...file, home: [] }, "is empty"],
    ["a rename", { ...file, renamed_scales: [{ from: "Gym" }] }, 'no "to"'],
    ["a name", { ...file, renamed_scales: [{ from: "", to: 1 }] }, "can't be read"],
    ["six types", oneWeek({ types: Array(6).fill("") }), "aren't for seven days"],
    ["type as a number", oneWeek({ types: Array(7).fill(1) }), "can't be read"],
    ["type without a name", planned({ day_types: [{ ...gym, name: " " }] }), "no name"],
    [
      "extra below 0",
      planned({ day_types: [{ ...gym, extra_kcal: -1 }] }),
      "from 0 to",
    ],
    [
      "same type twice",
      planned({ day_types: [gym, { ...gym, name: "GYM" }] }),
      '"GYM" is there twice',
    ],
    ["short week", planned({ usual_week: [""] }), "doesn't have seven days"],
    [
      "unknown type",
      planned({ usual_week: ["Gym", ...Array(6).fill("")] }),
      'no day type called "Gym"',
    ],
    [
      "unknown type on a date",
      planned({ changed: [{ date: date(3), type: "Gym" }] }),
      'no day type called "Gym"',
    ],
    [
      "same date twice",
      planned({ changed: Array(2).fill({ date: date(3), type: "" }) }),
      "Thu 8 January 2026 is there twice",
    ],
    [
      "backwards break",
      planned({ breaks: [{ ...rest, last: date(2) }] }),
      "ends before",
    ],
    [
      "breaks that overlap",
      planned({ breaks: [{ first: date(9), last: date(12) }, rest] }),
      "overlaps another",
    ],
    ["times in an old file", { ...inFormat9, format: 8 }, '"not_breaks"'],
    ["a carb style", macros({ carb_style: "EU" }), "a way to count carbs this app"],
    ["a carb style in an old file", { ...file, format: 9 }, '"carb_style"'],
    [
      "a week's carb style",
      oneWeek({ macros: { ...basis, carbs: { style: "UK", fibre_g: 30 } } }),
      "a way to count carbs this app",
    ],
    [
      "fibre below 0 in a week",
      oneWeek({ macros: { ...basis, carbs: { style: "UK/EU", fibre_g: -1 } } }),
      "has to be 0 or more",
    ],
    [
      "what came off carbs in an old week",
      { ...inFormat9, weeks: [{ ...week, macros: { ...basis, carbs: null } }] },
      '"carbs"',
    ],
    ["no times", planned({ not_breaks: undefined }), 'no "not_breaks"'],
    ["a time", planned({ not_breaks: [{ first: date(3) }] }), 'no "last"'],
    [
      "a backwards time",
      planned({ not_breaks: [{ ...rest, last: date(2) }] }),
      "ends before",
    ],
  ];
  for (const [name, content, says] of wrong) {
    await picker(page).setInputFiles(upload(content, `${name}.json`));
    const alert = page.getByRole("alert");
    await expect(alert, name).toContainText(says);
    await expect(alert, name).toContainText(
      "can't be restored, so nothing has changed",
    );
    await expect(question(page), name).toBeHidden();
    // So that the next one can't pass because of this one.
    await picker(page).setInputFiles(upload(file));
    await expect(question(page), name).toBeVisible();
    await expect(alert, name).toBeEmpty();
  }
  expect(await database(page)).toEqual(before);
});

test("says how many days it replaces, and backs up what's here even if it's cancelled", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await comeBack(page, days(20));
  await expect(lastBackup(page)).toHaveText("No backup yet");
  await page.getByRole("link", { name: "Back up", exact: true }).click();
  await picker(page).setInputFiles(upload({ ...file, days: days(15) }));
  await expect(question(page)).toContainText("Restore the backup from Sun 25 January?");
  await expect(question(page)).toContainText(
    "This replaces everything here: your settings and 21 days. 6 days here aren't in the backup, so they would go.",
  );
  const before = await records(page);
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Back up what's here now" }).click(),
  ]);
  const text = readFileSync(await saved.path(), "utf8");
  await expect(question(page).getByRole("status")).toContainText(
    "Check that it's there",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(question(page)).toBeHidden();
  await expect(picker(page)).toBeFocused();
  expect(await records(page)).toEqual(before);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(lastBackup(page)).toHaveText("Last backup: Sun 25 January");

  await restore(page, { ...file, made: date(3), days: days(15) });
  expect((await records(page)).days).toEqual(days(15));
  // It's when the file was made, as nothing since then is in one.
  await expect(lastBackup(page)).toHaveText("Last backup: Thu 8 January");
  await restore(page, text);
  expect(await records(page)).toEqual(before);
});

test("asks again if something's logged in another tab first", async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await openBackup(page);
  await picker(page).setInputFiles(upload(file));
  await expect(question(page)).toContainText("your settings and 1 day.");
  const other = await context.newPage();
  await other.clock.setFixedTime(on(20));
  await other.goto("/");
  await comeBack(other, [{ date: date(19), weight_kg: 81, kcal: null }]);
  await page.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText("What's here has changed")).toBeVisible();
  await expect(question(page)).toContainText("your settings and 2 days.");
  expect((await records(page)).days).toHaveLength(2);
  await page.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText("Restored 20 days")).toBeFocused();
});

for (const how of ["throws", "aborts"] as const) {
  test(`changes nothing if saving ${how} partway through`, async ({ page }) => {
    await page.clock.setFixedTime(on(20));
    const fail = await failLater(page, how);
    await setUp(page);
    await comeBack(page, [{ date: date(19), weight_kg: 81, kcal: 1900 }]);
    await openBackup(page);
    const before = await database(page);
    await picker(page).setInputFiles(upload(file));
    await expect(question(page)).toBeVisible();
    await fail();
    await page.getByRole("button", { name: "Replace everything" }).click();
    await expect(
      page.getByText("couldn't be restored, so nothing has changed"),
    ).toBeVisible();
    expect(await database(page)).toEqual(before);
  });
}

test("shares the file on an iPhone, and only counts it if it's finished", async ({
  page,
}) => {
  await pretend(page, IPHONE, 5);
  const { answer, last } = await shareSheet(page);
  const none = page.getByText("No backup yet.");
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await openBackup(page);
  await expect(page.getByText("choose Save to Files.").first()).toBeVisible();
  const button = page.getByRole("button", { name: "Save a backup" });

  await answer("AbortError");
  await button.click();
  await expect(page.getByText("so no backup was made")).toBeVisible();
  await expect(none).toBeVisible();
  await expect(page.getByRole("button", { name: "Download it instead" })).toBeHidden();

  await answer("NotAllowedError");
  await button.click();
  await expect(page.getByText("This couldn't be shared.")).toBeVisible();
  await expect(none).toBeVisible();
  // Only the button that failed offers it, and it says so there.
  await picker(page).setInputFiles(upload(file));
  const instead = (where: Locator) =>
    where.getByRole("button", { name: "Download it instead" });
  const top = card(page, "Save a backup");
  await expect(instead(top)).toBeVisible();
  await expect(instead(question(page))).toBeHidden();
  await answer("AbortError");
  await button.click();
  await expect(top).toContainText("The share sheet was closed");
  await expect(instead(top)).toBeHidden();

  await answer("NotAllowedError");
  await page.getByRole("button", { name: "Back up what's here now" }).click();
  await expect(question(page)).toContainText("This couldn't be shared.");
  await expect(instead(page.getByRole("main"))).toHaveCount(1);
  await Promise.all([page.waitForEvent("download"), instead(question(page)).click()]);
  await expect(question(page)).toContainText("Check that it's there.");
  await expect(page.getByText("This couldn't be shared.")).toBeHidden();
  await expect(top).toContainText("The share sheet was closed");
  await expect(page.getByText("Last backup: Sun 25 January.")).toBeVisible();

  await page.clock.setFixedTime(on(21));
  await answer("");
  await button.click();
  await expect(page.getByText("Check that it's where you saved it.")).toBeVisible();
  await expect(page.getByText("Last backup: Mon 26 January.")).toBeVisible();
  const { keys, name, text } = await last();
  // With a title or text, iPhones save those as another file.
  expect(keys).toEqual(["files"]);
  expect(name).toBe(`trendline-backup-${date(21)}.json`);
  expect(JSON.parse(text).days).toEqual((await records(page)).days);
});

test("dates a backup from when it was made, if the share sheet is open at midnight", async ({
  page,
}) => {
  await pretend(page, IPHONE, 5);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "canShare", { value: () => true });
    Object.defineProperty(Navigator.prototype, "share", {
      value: ({ files }: ShareData) => {
        document.title = files?.[0].name ?? "";
        return new Promise((done) => addEventListener("shared", done));
      },
    });
  });
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await openBackup(page);
  await page.getByRole("button", { name: "Save a backup" }).click();
  await expect(page).toHaveTitle(`trendline-backup-${date(20)}.json`);
  await page.clock.setFixedTime(on(21));
  await page.evaluate(() => dispatchEvent(new Event("shared")));
  await expect(page.getByText("Last backup: Sun 25 January.")).toBeVisible();
});

test("says plainly that the file isn't encrypted", async ({ page }) => {
  await setUp(page);
  await openBackup(page);
  await expect(card(page, "Save a backup")).toContainText("It isn't encrypted.");
  await expect(card(page, "Save a backup")).toContainText(
    "can't see where the file went",
  );
});

test("can be done by keyboard alone", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  // Playwright only starts catching these once something listens, which can be too late.
  const choosing = page.waitForEvent("filechooser");
  await page.clock.setFixedTime(on(20));
  await setUp(page);
  await page.getByRole("link", { name: "Back up", exact: true }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Backup", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  await expect(page.getByText("Check that it's there")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(picker(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await (await choosing).setFiles(upload(file));
  await expect(question(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Restored 20 days")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "trendline" })).toBeFocused();
  await expect(weight(page)).toBeVisible();
});
