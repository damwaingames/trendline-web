/** What an import asks before it can add everything in a file. */
import { expect, type Page, test } from "@playwright/test";
import { begin, csv, database, date, importPicker, on, openImport } from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(20)));

const question = (page: Page) =>
  page.getByRole("region", { name: /^(Where did|Import this)/ });
const choose = (page: Page, ...rows: string[]) =>
  importPicker(page).setInputFiles(csv(rows.join("\n")));
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const scale = (device: string, low: number, high = low) => ({
  ...{ method: "scale", device, low, high },
});

const FILE = [
  "date,weight_kg,body_fat",
  `${date(3)},,25-28`,
  `${date(0)},80,30`,
  `${date(1)},,31.5%`,
];

test("asks where body fat came from, one stretch of dates at a time", async ({
  page,
}) => {
  const mine = { date: date(-9), weight_kg: 81, kcal: null };
  await begin(page, [{ ...mine, body_fat: [scale("Bathroom", 33)] }]);
  await openImport(page);
  await choose(page, ...FILE);
  await expect(question(page)).toBeFocused();
  await expect(question(page)).toContainText("Where did this body fat come from?");
  await expect(question(page)).toContainText(
    "3 readings, from Mon 5 January 2026 to Thu 8 January 2026",
  );
  await press(page, "Next");
  await expect(question(page).getByRole("radio").first()).toBeFocused();
  await expect(question(page)).toContainText("Choose one.");

  await page.getByRole("radio", { name: "A scale" }).check();
  const which = page.getByLabel("Which scale, and which mode?");
  await expect(which).toHaveValue("Bathroom");
  await which.fill(" Old scale ");
  await page.getByLabel("Up to and including").fill(date(2));
  await press(page, "Next");
  await expect(question(page)).toBeFocused();
  await expect(question(page)).toContainText("1 reading, on Thu 8 January 2026");
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "My own estimate" }).check();
  await expect(which).toBeHidden();
  await press(page, "Next");

  await expect(question(page)).toContainText(
    "It has weights and body fat for 3 days, from Mon 5 January 2026 to Thu 8 January 2026.",
  );
  await press(page, "Import");
  await expect(page.getByText("Added 3 days.")).toBeVisible();
  const after = await database(page);
  expect(after.days.slice(1)).toEqual([
    { date: date(0), weight_kg: 80, kcal: null, body_fat: [scale("Old scale", 30)] },
    {
      ...{ date: date(1), weight_kg: null, kcal: null },
      body_fat: [scale("Old scale", 31.5)],
    },
    {
      ...{ date: date(3), weight_kg: null, kcal: null },
      body_fat: [{ method: "eye", device: "", low: 25, high: 28 }],
    },
  ]);

  // It knows them now, so it doesn't ask again.
  await choose(page, ...FILE);
  await expect(page.getByText("Everything in this file is already")).toBeVisible();
  expect(await database(page)).toEqual(after);
});

test("doesn't mix up two readings on one day, and can leave some out", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  const file = [
    "date,body_fat,body_fat_method,body_fat_device",
    `${date(0)},30,scale,Bathroom`,
    `${date(0)},27,,`,
    `${date(1)},26,,`,
  ];
  await choose(page, ...file);
  await page.getByRole("radio", { name: "A scale" }).check();
  const which = page.getByLabel("Which scale, and which mode?");
  await expect(which).toHaveValue("");
  await which.fill("Bathroom");
  await press(page, "Next");
  await expect(which).toBeFocused();
  await expect(question(page)).toContainText(
    "The file has another from there on Mon 5 January 2026. Give this one another name",
  );
  await page.getByRole("radio", { name: "Leave them out" }).check();
  await page.getByLabel("Up to and including").fill(date(0));
  await press(page, "Next");
  await page.getByRole("radio", { name: "DEXA" }).check();
  await press(page, "Next");
  await expect(question(page)).toContainText(
    "1 body fat reading is left out, as you chose.",
  );
  await press(page, "Import");
  await expect(page.getByText("Added 2 days.")).toBeVisible();
  expect((await database(page)).days).toMatchObject([
    { date: date(0), body_fat: [scale("Bathroom", 30)] },
    { date: date(1), body_fat: [{ method: "dexa", device: "", low: 26, high: 26 }] },
  ]);
});

test("can leave out two stretches between ones to keep", async ({ page }) => {
  await begin(page);
  await openImport(page);
  await choose(
    page,
    "date,weight_kg,body_fat",
    ...[30, 24, 31].map((fat, day) => `${date(day)},80,${fat}`),
  );
  for (const [day, name] of ["Leave them out", "DEXA", "Leave them out"].entries()) {
    await page.getByRole("radio", { name }).check();
    if (day < 2) await page.getByLabel("Up to and including").fill(date(day));
    await press(page, "Next");
  }
  await expect(question(page)).toContainText(
    "2 body fat readings are left out, as you chose.",
  );
  await press(page, "Import");
  await expect(page.getByText("Added 3 days.")).toBeVisible();
  const day = { weight_kg: 80, kcal: null };
  expect((await database(page)).days).toEqual([
    { date: date(0), ...day },
    {
      ...{ date: date(1), ...day },
      body_fat: [{ method: "dexa", device: "", low: 24, high: 24 }],
    },
    { date: date(2), ...day },
  ]);
});
