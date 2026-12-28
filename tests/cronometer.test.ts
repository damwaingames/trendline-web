import { utimesSync, writeFileSync } from "node:fs";
import { expect, type Page, type TestInfo, test } from "@playwright/test";
import {
  begin,
  csv,
  database,
  date,
  importPicker,
  on,
  openBackup,
  openImport,
  picker,
} from "./app";

const question = (page: Page) =>
  page.getByRole("region", { name: /^(Import this|Where did|Which side)/ });
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const lines = (...rows: string[]) => rows.join("\r\n");
/** The path of a file that was last changed at `made`. */
function saveFile(info: TestInfo, name: string, content: string, made: Date): string {
  const path = info.outputPath(name);
  writeFileSync(path, content);
  utimesSync(path, made, made);
  return path;
}

test.beforeEach(({ page }) => page.clock.setFixedTime(on(20)));

test("imports food from Cronometer's daily nutrition, once", async ({ page }) => {
  await begin(page);
  const before = await database(page);
  await openImport(page);
  const file = csv(
    lines(
      'Date,Energy (kcal),"Water (g)",Net Carbs (g),Carbs (g),Fiber (g),Soluble Fiber (g),Fat (g),Saturated (g),Protein (g),Completed',
      `${date(0)},2018.44,1200,190,215.5,25.5,9,70,21,80.5,true`,
      `"${date(1)}",1950,900,,,,,,,,false`,
      `${date(2)},0,,0,0,0,0,0,0,0,false`,
      `${date(3)},,,,,,,,,,false`,
    ),
  );
  await importPicker(page).setInputFiles(file);
  await expect(question(page)).toContainText(
    "It has calories, macros and fibre for 2 days",
  );
  await expect(question(page)).toContainText("Food of 0 on 1 day is left out");
  await press(page, "Import");
  await expect(page.getByText("Added 2 days.")).toBeVisible();
  const after = await database(page);
  expect(after).toEqual({
    ...before,
    days: [
      {
        ...{ date: date(0), weight_kg: null, kcal: 2018.44 },
        ...{ protein_g: 80.5, fat_g: 70, carbs_g: 215.5, fibre_g: 25.5 },
      },
      { date: date(1), weight_kg: null, kcal: 1950 },
    ],
  });
  await importPicker(page).setInputFiles(file);
  await expect(
    page.getByText("Everything else in this file is already here."),
  ).toBeVisible();
  expect(await database(page)).toEqual(after);
});

test("uses only the totals if there's a row for each meal", async ({ page }) => {
  await begin(page);
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(
      lines(
        "Date,Group,Energy (kcal),Completed",
        `${date(0)},Breakfast,400,false`,
        `${date(0)},Dinner,900.5,false`,
        `${date(0)},Total,1300.5,false`,
        `${date(1)},Total,1950,false`,
        `${date(1)},Breakfast,1950,false`,
      ),
    ),
  );
  await press(page, "Import");
  await expect(page.getByText("Added 2 days.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: date(0), weight_kg: null, kcal: 1300.5 },
    { date: date(1), weight_kg: null, kcal: 1950 },
  ]);
});

test("leaves out calories from the day the file was made", async ({ page }, info) => {
  await begin(page);
  await openImport(page);
  const content = lines(
    "Date,Energy (kcal),Completed",
    `${date(3)},0,true`,
    `${date(4)},2100,false`,
    `${date(5)},640,false`,
    `${date(60)},2000,false`,
  );
  const choose = (name: string, made: Date) =>
    importPicker(page).setInputFiles(saveFile(info, name, content, made));
  await choose("later.csv", on(30));
  await expect(question(page)).toContainText("Food from Sun 25 January 2026 on");
  await choose("lunchtime.csv", on(5));
  await expect(question(page)).toContainText("Food from Sat 10 January 2026 on");
  await expect(question(page)).toContainText("Food of 0 on 1 day is left out");
  await press(page, "Import");
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: date(4), weight_kg: null, kcal: 2100 },
  ]);
});

test("leaves out calories from today if a file's date isn't known", async ({
  page,
}, info) => {
  await begin(page);
  await openImport(page);
  const content = lines(
    "Date,Energy (kcal),Completed",
    `${date(19)},2100,false`,
    `${date(20)},640,false`,
  );
  // Some phones give 0 for a date they don't know.
  const path = saveFile(info, "dailysummary.csv", content, new Date(0));
  await importPicker(page).setInputFiles(path);
  await expect(question(page)).toContainText("Food from Sun 25 January 2026 on");
  await press(page, "Import");
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: date(19), weight_kg: null, kcal: 2100 },
  ]);
});

test("imports weights in kg and lb from Cronometer's biometrics", async ({ page }) => {
  await begin(page, [{ date: date(1), weight_kg: null, kcal: 2100 }]);
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(
      lines(
        "Day,Metric,Unit,Amount",
        "2026-1-5,Weight,kg,80.4",
        `${date(1)},Weight,kg,`,
        `"${date(1)}","Weight","lbs","177.2"`,
        `${date(2)},Heart Rate,bpm,61`,
      ),
    ),
  );
  await expect(question(page)).toContainText("It has weights for 2 days");
  await press(page, "Import");
  await expect(page.getByText("Added 1 day and filled in 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: date(0), weight_kg: 80.4, kcal: null },
    { date: date(1), weight_kg: 177.2 * 0.45359237, kcal: 2100 },
  ]);
});

test("keeps a day's earliest weight, or its first if there are no times", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(
      lines(
        "Day,Time,Group,Metric,Unit,Amount",
        `${date(0)},9:15 PM,,Weight,kg,81`,
        `${date(0)},8:05 AM,,Weight,lbs,177.2`,
        `${date(1)},9:40 AM,,Weight,kg,80.6`,
        `${date(1)},12:20 AM,,Weight,kg,80.1`,
        `${date(1)},12:10 PM,,Weight,kg,80.9`,
        `${date(2)},13:10,,Weight,kg,80.8`,
        `${date(2)},9:05,,Weight,kg,80.2`,
        `${date(3)},,,Weight,kg,80.7`,
        `${date(3)},,,Weight,kg,80.3`,
        `${date(4)},,,Weight,kg,82`,
        `${date(4)},7:00 AM,,Weight,kg,80.5`,
        `${date(5)},7:00 AM,,Weight,kg,80`,
      ),
    ),
  );
  await expect(question(page)).toContainText("6 other weights are left out");
  await press(page, "Import");
  await expect(page.getByText("Added 6 days.")).toBeVisible();
  const weights = [177.2 * 0.45359237, 80.1, 80.2, 80.7, 80.5, 80];
  expect((await database(page)).days).toEqual(
    weights.map((weight_kg, day) => ({ date: date(day), weight_kg, kcal: null })),
  );
});

test("refuses what it can't be sure of, and says why", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const before = await database(page);
  for (const [content, says] of [
    [
      `Day,Metric,Unit,Amount\n${date(0)},Weight,kg,80\n${date(0)},Weight,st,12.6`,
      'Row 3 has a weight in "st". Weights have to be in kg or lb.',
    ],
    [
      `Day,Metric,Unit,Amount\n${date(0)},Weight,kg,80,4`,
      'Row 2 has "4" in a column with no name.',
    ],
    [
      `Day,Metric,Unit,Amount\n${date(23)},Weight,kg,80`,
      "Row 2 has the date Wed 28 January 2026. Dates have to be from 1950 up to today.",
    ],
    [`Day,Metric,Unit,Amount\n${date(0)},Heart Rate,bpm,61`, "nothing in it to import"],
    [
      `Date,Energy (kJ),Protein (g),Completed\n${date(0)},8400,80,true`,
      'It has no "Energy (kcal)" column',
    ],
    [
      `Date,Energy (kcal),Completed\n${date(0)},2100,5,true`,
      'Row 2 has "true" in a column with no name.',
    ],
    // These aren't Cronometer's, so its rules can't make them all right.
    [
      `Date,weight_kg,Energy (kcal)\n${date(0)},80,2100`,
      'a column this app doesn\'t know: "Energy (kcal)"',
    ],
    ["date,kcal\n2026-1-5,2100", 'Row 2 has the date "2026-1-5".'],
  ]) {
    await importPicker(page).setInputFiles(csv(content));
    await expect(page.getByRole("alert")).toContainText(says);
    await expect(question(page)).toBeHidden();
  }
  expect(await database(page)).toEqual(before);
});

test("says which files to export instead of Cronometer's others", async ({ page }) => {
  await begin(page);
  for (const titles of [
    "Day,Time,Group,Food Name,Amount,Energy (kcal),Category",
    "Day,Food Name,Amount,Category",
    "Day,Time,Group,Exercise,Minutes,Calories Burned",
    '"Day","Group","Note"',
  ]) {
    await openImport(page);
    await importPicker(page).setInputFiles(csv(`${titles}\n${date(0)},,,,,`));
    await expect(page.getByRole("alert")).toContainText("Export Daily Nutrition");
    await expect(page.getByRole("alert")).toContainText("Export Biometrics");
    await page.goto("/#home");
  }
});

test("says Cronometer's files belong on the import page", async ({ page }) => {
  await begin(page);
  await openBackup(page);
  for (const titles of [
    "Date,Group,Energy (kcal),Completed",
    '"Day","Metric","Unit","Amount"',
    "Day,Time,Group,Food Name,Amount,Category",
  ]) {
    await picker(page).setInputFiles(csv(titles));
    await expect(page.getByRole("alert").getByRole("link"), titles).toHaveText(
      "Choose it on the import page instead",
    );
    await picker(page).setInputFiles(csv("something else"));
    await expect(page.getByRole("alert").getByRole("link")).toBeHidden();
  }
});

test("says what to do with one of Cronometer's that's too big", async ({ page }) => {
  await begin(page);
  const row = `${date(0)},8:33 AM,Breakfast,Oats,40 g,150,Cereal\n`;
  const big = csv(
    `Day,Time,Group,Food Name,Amount,Energy (kcal),Category\n${row.repeat(250_000)}`,
  );
  await openBackup(page);
  await picker(page).setInputFiles(big);
  await page.getByRole("link", { name: "Choose it on the import page" }).click();
  await importPicker(page).setInputFiles(big);
  await expect(page.getByRole("alert")).toContainText("over 10 MB");
  await expect(page.getByRole("alert")).toContainText("Export Daily Nutrition");
  await expect(page.getByRole("alert")).toContainText("Export Biometrics");
});

const nothing = { weight_kg: null, kcal: null };
const readings = (low: number) => [
  { method: "scale", device: "Bathroom", low, high: low },
];

test("imports body fat and sizes, and asks what Cronometer doesn't say", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  const file = csv(
    lines(
      "Day,Time,Group,Metric,Unit,Amount",
      `${date(0)},,,Weight,kg,80.4`,
      `${date(0)},8:00 PM,,Body Fat,%,33`,
      `${date(0)},7:00 AM,,Body Fat,%,31.5`,
      `${date(0)},,,Waist Size,in,35`,
      `${date(0)},,,Hip Size,cm,104`,
      `${date(0)},,,Thigh Size,cm,60.5`,
      `${date(1)},,,Bicep Size,cm,31`,
      `${date(1)},,,Neck Size,mm,350`,
      `${date(1)},,,Height,cm,168`,
      `${date(1)},,,Fat-free Mass,kg,54`,
      `${date(2)},,,Bust Size,cm,101`,
      `${date(2)},,,Chest Size,cm,88`,
    ),
  );
  await importPicker(page).setInputFiles(file);
  await expect(question(page)).toContainText(
    "It has 2 sizes, from Mon 5 January 2026 to Tue 6 January 2026, for upper arm and thigh",
  );
  await press(page, "Right");
  await expect(question(page)).toBeFocused();
  await page.getByRole("radio", { name: "A scale" }).check();
  await page.getByLabel("Which scale, and which mode?").fill("Bathroom");
  await press(page, "Next");
  for (const says of [
    "It has weights, body fat and measurements for 3 days",
    "1 other body fat reading is left out, as the app keeps one a day",
    "1 size is left out, as sizes have to be in cm or in.",
    "Its Bust is saved as chest, and its Chest as underbust.",
  ]) {
    await expect(question(page)).toContainText(says);
  }
  await press(page, "Import");
  await expect(page.getByText("Added 3 days.")).toBeVisible();
  const after = await database(page);
  expect(after.days).toEqual([
    {
      ...{ date: date(0), weight_kg: 80.4, kcal: null },
      ...{ waist_cm: 35 * 2.54, hip_cm: 104, right_thigh_cm: 60.5 },
      body_fat: readings(31.5),
    },
    { date: date(1), ...nothing, right_upper_arm_cm: 31 },
    { date: date(2), ...nothing, chest_cm: 101, underbust_cm: 88 },
  ]);
  await importPicker(page).setInputFiles(file);
  await expect(
    page.getByText("Everything else in this file is already here."),
  ).toBeVisible();
  expect(await database(page)).toEqual(after);
});

test("keeps a size with a side as well as one without", async ({ page }) => {
  await begin(page);
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(
      lines(
        "Day,Metric,Unit,Amount",
        `${date(0)},Thigh Size,cm,60`,
        `${date(0)},Left Thigh,cm,59`,
      ),
    ),
  );
  await press(page, "Right");
  await expect(question(page)).not.toContainText("left out");
  await press(page, "Import");
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: date(0), ...nothing, left_thigh_cm: 59, right_thigh_cm: 60 },
  ]);
});
