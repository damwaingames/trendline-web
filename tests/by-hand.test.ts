import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  calories,
  database,
  date,
  dialog,
  download,
  logged,
  on,
  openBackup,
  openDays,
  problems,
  restore,
  save,
  saved,
  setUp,
  weight,
} from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

const more = (page: Page) => page.getByRole("button", { name: "More" }).click();
const box = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const measure = (page: Page) =>
  page.getByRole("button", { name: "Measurements" }).click();
const days = async (page: Page) => (await database(page)).days;
/** Opens a day from the list, with every box showing. */
async function open(page: Page, day: string) {
  await logged(page).filter({ hasText: day }).getByRole("button").click();
  await more(page);
}

test("logs yesterday's macros with its calories", async ({ page }) => {
  await setUp(page);
  await calories(page).fill("2100");
  await more(page);
  await box(page, "Fibre").fill("0");
  // It could be thousands or have three decimals.
  await box(page, "Protein").fill("120,500");
  await save(page);
  await expect(box(page, "Protein")).toBeFocused();
  await expect(problems(page)).toHaveCount(1);
  await box(page, "Protein").fill("120.5");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([
    { date: date(-1), weight_kg: null, kcal: 2100, protein_g: 120.5, fibre_g: 0 },
    { date: date(0), weight_kg: 80.4, kcal: null },
  ]);
});

test("logs body fat from a scale, a DEXA and an estimate, then changes and removes them", async ({
  page,
}) => {
  await setUp(page);
  await more(page);
  await box(page, "Scale").fill("31.4%");
  await box(page, "DEXA").fill("29,5");
  await box(page, "My own estimate").fill("28");
  await box(page, "Up to, if it's a range").fill("32");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const day = { date: date(0), weight_kg: 80.4, kcal: null };
  const dexa = { method: "dexa", device: "", low: 29.5, high: 29.5 };
  const scale = { method: "scale", device: "", low: 31.4, high: 31.4 };
  const eye = { method: "eye", device: "", low: 28, high: 32 };
  expect(await days(page)).toEqual([{ ...day, body_fat: [dexa, eye, scale] }]);

  await more(page);
  await box(page, "My own estimate").fill("27");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([
    { ...day, body_fat: [dexa, { ...eye, low: 27 }, scale] },
  ]);

  await more(page);
  await box(page, "My own estimate").fill("28");
  await box(page, "DEXA").fill("");
  await box(page, "Up to, if it's a range").fill("");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([
    { ...day, body_fat: [{ ...eye, high: 28 }, scale] },
  ]);

  await more(page);
  await box(page, "Scale").fill("");
  await box(page, "My own estimate").fill("");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([day]);
});

test("logs measurements in inches, and shows them in cm without changing them", async ({
  page,
}) => {
  await setUp(page, { unit: "lb", weight: "180" });
  await more(page);
  await measure(page);
  await box(page, "Waist").fill("34.25");
  await box(page, "Left upper arm").fill("12,3");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const lengths = { waist_cm: 34.25 * 2.54, left_upper_arm_cm: 12.3 * 2.54 };
  const logged = await days(page);
  expect(logged).toEqual([expect.objectContaining(lengths)]);

  await page.goto("/#settings");
  await page.getByRole("radio", { name: "cm", exact: true }).check();
  await save(page);
  await more(page);
  await expect(box(page, "Waist")).toHaveValue("87");
  await box(page, "Hip").fill("100");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([
    expect.objectContaining({ ...lengths, hip_cm: 100 }),
  ]);
});

const full = {
  date: date(-2),
  weight_kg: 80.42567,
  kcal: 2018.125,
  protein_g: 120.4567,
  fat_g: 70,
  waist_cm: 88.98765,
  body_fat: [
    { method: "eye", device: "", low: 28.1234, high: 32.5678 },
    { method: "scale", device: "Bathroom", low: 31.4567, high: 31.4567 },
  ],
};

test("changes one thing on a past day, and keeps every decimal of the rest", async ({
  page,
}) => {
  const other = { ...full, date: date(-3) };
  await begin(page, [other, full]);
  await openDays(page);
  await open(page, "Sat 3 January");
  await expect(box(page, "Scale, Bathroom")).toHaveValue("31.46");
  await box(page, "Fat").fill("65");
  await box(page, "Up to, if it's a range").fill("33");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  const [eye, scale] = full.body_fat;
  expect(await days(page)).toEqual([
    other,
    { ...full, fat_g: 65, body_fat: [{ ...eye, high: 33 }, scale] },
  ]);
});

test("keeps readings from another scale apart, whatever case its name is typed in", async ({
  page,
}) => {
  await begin(page, [full]);
  await more(page);
  await page.getByRole("button", { name: "Another scale" }).click();
  await expect(box(page, "Which scale, and which mode?")).toBeFocused();
  await box(page, "Which scale, and which mode?").fill("bathroom");
  await save(page);
  await expect(problems(page)).toHaveCount(2);
  await box(page, "Which scale, and which mode?").fill("Gym");
  await box(page, "What it said").fill("27");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const gym = { method: "scale", device: "Gym", low: 27, high: 27 };
  expect(await days(page)).toEqual([
    full,
    { date: date(0), weight_kg: null, kcal: null, body_fat: [gym] },
  ]);

  // The most recent one is what they're asked about now.
  await more(page);
  await expect(box(page, "Scale, Gym")).toHaveValue("27");
  await page.getByRole("button", { name: "Another scale" }).click();
  await box(page, "Which scale, and which mode?").fill("bathroom");
  await box(page, "What it said").fill("31");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const bathroom = { method: "scale", device: "Bathroom", low: 31, high: 31 };
  expect((await days(page))[1]).toEqual(
    expect.objectContaining({ body_fat: [bathroom, gym] }),
  );
});

test("keeps what's typed for a scale that only that day has when the date changes", async ({
  page,
}) => {
  const gym = { method: "scale", device: "Gym", low: 27, high: 27 };
  await begin(page, [
    full,
    { date: date(0), weight_kg: null, kcal: null, body_fat: [gym] },
  ]);
  await openDays(page);
  await page.getByRole("button", { name: "Another day" }).click();
  await dialog(page).getByLabel("Another day").fill(date(-2));
  await more(page);
  await box(page, "Scale, Bathroom").fill("30");
  await dialog(page).getByLabel("Another day").fill(date(-1));
  await expect(box(page, "Scale, Bathroom")).toHaveValue("30");
  await save(page);
  await expect(dialog(page)).toBeHidden();
  const bathroom = { method: "scale", device: "Bathroom", low: 30, high: 30 };
  expect((await days(page))[1]).toEqual({
    date: date(-1),
    weight_kg: null,
    kcal: null,
    body_fat: [bathroom],
  });
});

test("names a first scale after its reading is typed", async ({ page }) => {
  await begin(page);
  await more(page);
  await box(page, "Scale").fill("31.4");
  await page.getByRole("button", { name: "Name the scale" }).click();
  await expect(box(page, "Scale")).toBeHidden();
  await expect(box(page, "What it said")).toHaveValue("31.4");
  await box(page, "Which scale, and which mode?").fill("Gym");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const gym = { method: "scale", device: "Gym", low: 31.4, high: 31.4 };
  expect(await days(page)).toEqual([
    { date: date(0), weight_kg: null, kcal: null, body_fat: [gym] },
  ]);
});

test("keeps what's typed when units change, down to every decimal", async ({
  page,
}) => {
  await begin(page);
  await more(page);
  await measure(page);
  await box(page, "Waist").fill("80");
  await weight(page).fill("80.41");
  for (const [length, unit, waist, kg] of [
    ["in", "lb", "31.5", "177.27"],
    ["cm", "kg", "80", "80.41"],
  ]) {
    await page.goto("/#settings");
    await page.getByRole("radio", { name: length, exact: true }).check();
    await page.getByRole("radio", { name: unit, exact: true }).check();
    await save(page);
    await expect(box(page, "Waist")).toHaveValue(waist);
    await expect(weight(page)).toHaveValue(kg);
  }
  await page.goto("/#settings");
  await page.getByRole("radio", { name: "in", exact: true }).check();
  await save(page);
  await expect(box(page, "Waist")).toHaveValue("31.5");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await days(page)).toEqual([
    { date: date(0), weight_kg: 80.41, kcal: null, waist_cm: 80 },
  ]);
});

test("refuses a range that's the wrong way round, or only has a top", async ({
  page,
}) => {
  await setUp(page);
  await more(page);
  const [low, high] = [
    box(page, "My own estimate"),
    box(page, "Up to, if it's a range"),
  ];
  await high.fill("30");
  await save(page);
  await expect(low).toBeFocused();
  await low.fill("32");
  await save(page);
  await expect(high).toBeFocused();
  await low.fill("100");
  await high.fill("");
  await save(page);
  await expect(low).toBeFocused();
  await expect(problems(page)).toHaveCount(1);
  expect(await days(page)).toEqual([{ date: date(0), weight_kg: 80.4, kcal: null }]);
});

test("lists days with nothing logged, and logs one from there", async ({ page }) => {
  await begin(page, [
    { ...full, date: date(-400) },
    { ...full, date: date(-4) },
  ]);
  await openDays(page);
  await expect(logged(page)).toHaveText([
    /^Mon 5 January\s*Nothing logged\s*$/,
    /^Sun 4 January/,
    /^Sat 3 January/,
    /^Fri 2 January/,
    /^Thu 1 January\s*80\.4 kg/,
    // The gap of over a year before this isn't filled in.
    /2024\s*80\.4 kg/,
  ]);
  await logged(page).nth(1).getByRole("button").click();
  await dialog(page).getByLabel("Calories").fill("2100");
  await save(page);
  await expect(logged(page).nth(1)).toHaveText(/^Sun 4 January\s*2,100 kcal/);
  await expect(logged(page).nth(1).getByRole("button")).toBeFocused();
});

test("goes to any date, with the days around it", async ({ page }) => {
  await begin(page, [{ ...full, date: date(-300) }]);
  await openDays(page);
  const go = async (day: number) => {
    await page.getByLabel("Go to a date").fill(date(day));
    await page.getByLabel("Go to a date").press("Enter");
  };
  await go(1);
  await expect(problems(page)).toHaveText("Choose a day from 1950 up to today.");
  await expect(page.getByLabel("Go to a date")).toBeFocused();

  await go(-100);
  const row = page.getByRole("button", { name: "Sat 27 September 2025" });
  await expect(row).toBeFocused();
  await expect(logged(page)).toHaveCount(30);
  await page.getByRole("button", { name: "Show newer" }).click();
  await expect(logged(page)).toHaveCount(60);
  await expect(logged(page).first().getByRole("button")).toBeFocused();
  await expect(logged(page).first()).toHaveText(/^Mon 27 October 2025/);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(logged(page)).toHaveCount(90);

  // Before anything that's logged.
  await go(-1000);
  await expect(page.getByRole("button", { name: "Tue 11 April 2023" })).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog(page).getByLabel("Weight").fill("82");
  await dialog(page).getByLabel("Weight").press("Enter");
  await expect(logged(page).first()).toHaveText(/^Tue 11 April 2023\s*82\.0 kg/);
});

test("says what's saved on another day before what's typed replaces it", async ({
  page,
}) => {
  await begin(page, [full]);
  await page.getByRole("button", { name: "Another day" }).click();
  await dialog(page).getByRole("button", { name: "More" }).click();
  await dialog(page).getByLabel("Weight").fill("85.5");
  await dialog(page).getByLabel("Fibre").fill("31");
  const note = dialog(page).getByText("would replace");
  await expect(note).toBeHidden();
  await dialog(page).getByLabel("Another day").fill("2026-01-03");
  await expect(note).toContainText("weight (80.43 kg)");
  await expect(note).not.toContainText("kcal");
  await dialog(page).getByRole("button", { name: "Use what's saved" }).click();
  await expect(note).toBeHidden();
  await expect(dialog(page).getByLabel("Weight")).toHaveValue("80.43");
  await expect(dialog(page).getByLabel("Weight")).toBeFocused();
  // Nothing saved would be lost to this.
  await expect(dialog(page).getByLabel("Fibre")).toHaveValue("31");
  // They can see what's there when they type over it.
  await dialog(page).getByLabel("Weight").fill("85.5");
  await expect(dialog(page).getByLabel("Weight")).toHaveValue("85.5");
  await expect(note).toBeHidden();
});

test("removes one thing from a day and keeps the rest", async ({ page }) => {
  await begin(page, [full]);
  await openDays(page);
  const [eye] = full.body_fat;
  const { weight_kg, waist_cm, protein_g, fat_g, ...rest } = full;
  const steps = [
    ["Body fat (scale, Bathroom)", "31.46%", { ...full, body_fat: [eye] }],
    [
      "Measurements",
      "waist 88.99 cm",
      { ...rest, weight_kg, protein_g, fat_g, body_fat: [eye] },
    ],
    [
      "Food",
      "2,018 kcal, 120.5 g protein, 70 g fat",
      { ...rest, weight_kg, kcal: null, body_fat: [eye] },
    ],
    ["Weight", "80.43 kg", { ...rest, weight_kg: null, kcal: null, body_fat: [eye] }],
  ] as const;
  for (const [name, value, left] of steps) {
    await page.getByRole("button", { name: "Sat 3 January" }).click();
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("radio", { name }).check();
    await expect(dialog(page).getByRole("definition")).toHaveText([value]);
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(dialog(page)).toBeHidden();
    expect(await days(page)).toEqual([left]);
  }
  await page.getByRole("button", { name: "Sat 3 January" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await days(page)).toEqual([]);
});

test("keeps what's typed when one thing is removed, apart from what's typed for that", async ({
  page,
}) => {
  await begin(page, [full]);
  await openDays(page);
  await open(page, "Sat 3 January");
  await box(page, "Protein").fill("100");
  await box(page, "Waist").fill("87");
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("radio", { name: "Measurements" }).check();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(box(page, "Protein")).toHaveValue("100");
  await expect(page.getByRole("button", { name: "Remove" })).toBeFocused();
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  const { waist_cm: _, ...rest } = full;
  expect(await days(page)).toEqual([{ ...rest, protein_g: 100 }]);
});

test("doesn't ask again about a day it moved on from", async ({ page }) => {
  await begin(page, [full]);
  await openDays(page);
  await page.getByRole("button", { name: "Another day" }).click();
  await dialog(page).getByLabel("Another day").fill(date(-2));
  await more(page);
  await dialog(page).getByLabel("Calories").fill("21000");
  await page.getByRole("button", { name: "Save and next day" }).click();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(dialog(page).getByLabel("Another day")).toHaveValue(date(-1));
  await dialog(page).getByLabel("Another day").fill(date(-2));
  await expect(dialog(page).getByLabel("Calories")).toHaveValue("21000");
  await expect(page.getByRole("button", { name: "Save anyway" })).toBeHidden();
});

test("adds more once today's weight and yesterday's calories are saved", async ({
  page,
}) => {
  await begin(page, [
    { date: date(-1), weight_kg: null, kcal: 2100 },
    { date: date(0), weight_kg: 80, kcal: null },
  ]);
  await expect(weight(page)).toBeHidden();
  await more(page);
  await expect(box(page, "Protein")).toBeFocused();
  await expect(weight(page)).toHaveValue("80");
  await box(page, "Scale").fill("31.4");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await expect(weight(page)).toBeHidden();
  const scale = { method: "scale", device: "", low: 31.4, high: 31.4 };
  expect((await days(page))[1]).toEqual({
    date: date(0),
    weight_kg: 80,
    kcal: null,
    body_fat: [scale],
  });
});

test("keeps each range together, and each left with its right", async ({ page }) => {
  const scale = (device: string) => ({ method: "scale", device, low: 30, high: 30 });
  const day = { date: date(0), weight_kg: null, kcal: null };
  await begin(page, [{ ...day, body_fat: [scale("Bathroom"), scale("Gym")] }]);
  await more(page);
  await measure(page);
  const pairs = [
    ["My own estimate", "Up to, if it's a range"],
    ...["upper arm", "forearm", "wrist", "thigh", "calf", "ankle"].map((part) => [
      `Left ${part}`,
      `Right ${part}`,
    ]),
  ];
  for (const [width, size, sideBySide] of [
    [320, "200%", false],
    [320, "100%", false],
    [412, "100%", true],
    [768, "100%", true],
    [1280, "100%", true],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, size);
    for (const [first, second] of pairs) {
      const one = await box(page, first).boundingBox();
      const two = await box(page, second).boundingBox();
      if (!one || !two) throw new Error(`${first} has no box`);
      const where = `${first} at ${width} and ${size}`;
      if (sideBySide) {
        expect(two.y, where).toBeCloseTo(one.y, 0);
        expect(two.x, where).toBeGreaterThan(one.x);
      } else {
        expect(two.x, where).toBeCloseTo(one.x, 0);
        expect(two.y, where).toBeGreaterThan(one.y);
      }
    }
  }
});

test("saves a day and goes to the next, up to today", async ({ page }) => {
  await begin(page, [full]);
  await openDays(page);
  await open(page, "Sat 3 January");
  const next = page.getByRole("button", { name: "Save and next day" });
  await box(page, "Protein").fill("100");
  await expect(box(page, "Waist")).toHaveValue("88.99");
  await next.click();
  await expect(page.getByRole("heading", { name: "Sun 4 January" })).toBeVisible();
  await expect(dialog(page).getByLabel("Weight")).toBeFocused();
  await expect(dialog(page).getByLabel("Weight")).toHaveValue("");
  await expect(box(page, "Protein")).toHaveValue("");
  // Measurements stay open, for typing in several days of them.
  await expect(box(page, "Waist")).toHaveValue("");
  // One that's asked about still goes to the next day after "Save anyway".
  await dialog(page).getByLabel("Calories").fill("21000");
  await next.click();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByRole("heading", { name: "Mon 5 January" })).toBeVisible();
  await expect(next).toBeHidden();
  expect(await days(page)).toEqual([
    { ...full, protein_g: 100 },
    { date: date(-1), weight_kg: null, kcal: 21000 },
  ]);
});

test("says which weights the trend leaves out", async ({ page }) => {
  const steady = Array.from({ length: 20 }, (_, n) => ({
    date: date(n - 20),
    weight_kg: n === 15 ? 95 : 80,
    kcal: 2100,
  }));
  await begin(page, steady);
  await openDays(page);
  await expect(logged(page).filter({ hasText: "left out of the trend" })).toHaveText(
    /^Wed 31 December 2025\s*95\.0 kg/,
  );
});

test("a backup restores after a macro and a reading are taken out", async ({
  page,
}) => {
  await begin(page, [full]);
  await openDays(page);
  await open(page, "Sat 3 January");
  await box(page, "Protein").fill("");
  await box(page, "Scale, Bathroom").fill("");
  await save(page);
  await expect(dialog(page)).toBeHidden();
  const before = await days(page);
  await openBackup(page);
  const { text } = await download(page);
  await restore(page, text);
  expect(await days(page)).toEqual(before);
});
