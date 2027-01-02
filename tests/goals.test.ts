import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  comeBack,
  database,
  date,
  noCalendar,
  on,
  own,
  problems,
  restore,
  save,
  untouched,
} from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

/** Opens settings and all of the parts that start closed. */
async function openSettings(page: Page) {
  await page.goto("/#settings");
  await page.getByText("Goal weight, BMI or body fat").click();
  await page.getByText("Protein, fat, carbs and fibre").click();
  await page.getByText("Height and clothing sizes", { exact: true }).click();
}
const settingsIn = async (page: Page) =>
  (await database(page)).settings.find((one) => typeof one === "object");
const weighed = [{ date: date(0), weight_kg: 80, kcal: null }];

test("saves every goal and macro setting, and fills them in again", async ({
  page,
}) => {
  await begin(page, weighed);
  await openSettings(page);
  const filled: [string, string, string][] = [
    ["Goal weight", "", "70.5"],
    ["Goal BMI", "", "23.5"],
    ["Height", "", "171"],
    ["Goal body fat", "", "20"],
    ["Goal body fat, up to", "", "25"],
    ["Protein", "1.8", "1.6"],
    ["Protein, up to", "", "2,2"],
    ["Least fat", "0.6", "0.75"],
    ["Least fibre", "", "30"],
    ["Share that isn't fat", "15", "10"],
    ["Share that isn't fat, up to", "25", "30"],
  ];
  for (const [label, before, after] of filled) {
    const box = page.getByLabel(label, { exact: true });
    await expect(box, label).toHaveValue(before);
    await box.fill(after);
  }
  await page.getByRole("checkbox", { name: "Use my scale's body fat" }).uncheck();
  const styles = page.getByRole("group", { name: "How your food labels or app count" });
  await expect(styles.getByRole("radio", { name: "UK and EU" })).toBeChecked();
  await styles.getByRole("radio", { name: "US" }).check();
  await save(page);
  await expect(card(page, "Goals")).toContainText("70.5 kg");
  expect(await settingsIn(page)).toMatchObject({
    height_cm: 171,
    goals: { weight_kg: 70.5, bmi: 23.5, body_fat: { low: 20, high: 25 } },
    macros: {
      protein: { low: 1.6, high: 2.2 },
      fat_floor: 0.75,
      fibre_g: 30,
      carb_style: "US",
      lean_loss: { low: 10, high: 30 },
      use_scale: false,
    },
  });
  await openSettings(page);
  for (const [label, , after] of filled) {
    await expect(page.getByLabel(label, { exact: true }), label).toHaveValue(
      after.replace(",", "."),
    );
  }
  await expect(styles.getByRole("radio", { name: "US" })).toBeChecked();
  // Blank takes a goal out, and puts back what the rest started as.
  for (const [label] of filled) await page.getByLabel(label, { exact: true }).fill("");
  await page.getByRole("checkbox", { name: "Use my scale's body fat" }).check();
  await styles.getByRole("radio", { name: "UK and EU" }).check();
  await save(page);
  await expect(card(page, "Trend weight")).toBeVisible();
  await expect(card(page, "Goals")).toBeHidden();
  expect(await settingsIn(page)).toMatchObject(untouched);
});

test("keeps a goal weight and height exact when the units change", async ({ page }) => {
  const goals = { weight_kg: 150 * 0.45359237, bmi: null, body_fat: null };
  const height_cm = 67.3 * 2.54;
  await begin(page, weighed);
  await comeBack(page, [], { unit: "kg", plan: own, height_cm, goals });
  await openSettings(page);
  const goal = page.getByLabel("Goal weight", { exact: true });
  const height = page.getByLabel("Height", { exact: true });
  await expect(goal).toHaveValue("68.04");
  const pick = (name: string) => page.getByRole("radio", { name, exact: true }).check();
  await pick("lb");
  await pick("in");
  await expect(goal).toHaveValue("150");
  await expect(height).toHaveValue("67.3");
  await pick("kg");
  await save(page);
  await expect(card(page, "Goals")).toContainText("68.0 kg");
  expect(await settingsIn(page)).toMatchObject({ height_cm, goals });

  // The same goes for what's typed but not saved.
  await openSettings(page);
  await goal.fill("70");
  await pick("lb");
  await expect(goal).toHaveValue("154.32");
  await save(page);
  await expect(card(page, "Goals")).toContainText("154.3 lb");
  expect(await settingsIn(page)).toMatchObject({ goals: { weight_kg: 70 } });
});

test("opens a part with a mistake in it, and says what's wrong", async ({ page }) => {
  await begin(page, weighed);
  await openSettings(page);
  const wrong: [string, string, string][] = [
    ["Goal weight", "700", "Weight has to be above 0 and under 700 kg."],
    ["Goal BMI", "0", "This has to be above 0."],
    ["Goal body fat", "", "Type the lower number of the range here."],
    ["Goal body fat, up to", "25", ""],
    ["Protein", "2", ""],
    ["Protein, up to", "1.8", "This has to be the higher number of the range."],
    ["Least fat", "-1", "This has to be 0 or more."],
    ["Least fibre", "lots", "Type a number, like 31.5."],
    ["Share that isn't fat", "0", "This has to be above 0% and under 100%."],
    ["Height", "500", "Height has to be above 0 and under 500 cm."],
  ];
  for (const [label, text] of wrong) {
    await page.getByLabel(label, { exact: true }).fill(text);
  }
  const parts = page.locator("details");
  for (const summary of await parts.locator("summary").all()) await summary.click();
  await expect(page.getByLabel("Goal weight", { exact: true })).toBeHidden();
  await save(page);
  await expect(problems(page)).toHaveText(
    wrong.map(([, , says]) => says).filter(Boolean),
  );
  await expect(page.getByLabel("Goal weight", { exact: true })).toBeFocused();
  expect(await settingsIn(page)).toMatchObject(untouched);
});

test("shows no goals or macros of its own on a care team's diet, and keeps the settings", async ({
  page,
}) => {
  const days = Array.from({ length: 22 }, (_, n) => ({
    date: date(n - 21),
    weight_kg: 80,
    kcal: 2300,
    ...(n === 20 && {
      body_fat: [{ method: "dexa", device: "", low: 31, high: 31 }],
    }),
  }));
  await begin(page, days);
  const set = {
    height_cm: 171,
    goals: { weight_kg: 70, bmi: 23, body_fat: { low: 20, high: 25 } },
    macros: { ...untouched.macros, fibre_g: 30 },
  };
  await comeBack(page, [], { unit: "kg", plan: own, ...set });
  await expect(card(page, "Goals")).toContainText("70.0 kg");
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(card(page, "This week's target")).toContainText("Fibre");

  await page.goto("/#settings");
  await page.getByRole("checkbox", { name: /medical supervision/ }).check();
  await page.getByLabel("Daily target from your care team").fill("800");
  await expect(page.locator("summary")).toHaveText(["Height and clothing sizes"]);
  await save(page);
  const target = card(page, "This week's target");
  await expect(target).toContainText("800 kcal a day");
  await expect(card(page, "Goals")).toBeHidden();
  await expect(page.getByText(/Protein|Fibre|goal/i)).toHaveCount(0);
  expect(await settingsIn(page)).toMatchObject(set);

  await page.goto("/#settings");
  await page.getByRole("checkbox", { name: /medical supervision/ }).uncheck();
  await page.getByRole("radio", { name: "Stay about the same" }).check();
  await save(page);
  await expect(card(page, "Goals")).toContainText("70.0 kg");
});

test("shows goals while there's still a wait, and ignores a reading from after today", async ({
  page,
}) => {
  const fat = (low: number) => [{ method: "dexa", device: "", low, high: low }];
  await begin(page, [
    { date: date(-3), weight_kg: 80, kcal: 2300, body_fat: fat(30) },
    { date: date(5), weight_kg: null, kcal: null, body_fat: fat(50) },
  ]);
  const goals = { weight_kg: null, bmi: null, body_fat: { low: 30, high: 30 } };
  const macros = { ...untouched.macros, fibre_g: 30 };
  await comeBack(page, [], { unit: "kg", plan: own, goals, macros });
  await expect(card(page, "Goals").getByRole("definition")).toHaveText("80.0 kg");
  const target = card(page, "This week's target");
  await expect(target.getByRole("definition")).toHaveText("30 g or more");
});

test("works by keyboard alone on a narrow phone with text at 200%", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await page.setViewportSize({ width: 320, height: 640 });
  const days = Array.from({ length: 21 }, (_, n) => ({
    date: date(n - 21),
    weight_kg: 80 + (n % 3) / 5,
    kcal: 2300,
  }));
  await begin(page, days);
  const enlarge = () =>
    page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
  const fits = async () => {
    const tooWide = await page.evaluate(() =>
      [...document.querySelectorAll("main *")]
        .filter((one) => one.getBoundingClientRect().right > 320.5)
        .map((one) => one.outerHTML.slice(0, 80)),
    );
    expect(tooWide).toEqual([]);
  };
  /** Moves on until it's there, as someone would who can't see the screen. */
  const tabTo = async (role: "button" | "textbox" | "radio", name: string) => {
    for (let n = 0; n < 60; n++) {
      await page.keyboard.press("Tab");
      const there = await page
        .getByRole(role, { name, exact: true })
        .evaluateAll((all) => all.includes(document.activeElement as HTMLElement));
      if (there) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  const tabToPart = async (name: string) => {
    for (let n = 0; n < 60; n++) {
      await page.keyboard.press("Tab");
      const text = await page.evaluate(() => document.activeElement?.textContent);
      if (text?.trim() === name) return page.keyboard.press("Enter");
    }
    throw new Error(`Tab never reached ${name}`);
  };
  await enlarge();
  await tabTo("button", "Accept");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Accepted: /)).toBeFocused();

  await page.goto("/#settings");
  await tabToPart("Goal weight, BMI or body fat");
  await tabTo("textbox", "Goal weight");
  await page.keyboard.type("70");
  await tabTo("textbox", "Goal BMI");
  await page.keyboard.type("23");
  await tabTo("textbox", "Goal body fat");
  await page.keyboard.type("20");
  await tabToPart("Protein, fat, carbs and fibre");
  await fits();
  await tabTo("textbox", "Least fibre");
  await expect(page.locator(":focus")).toHaveAccessibleDescription(/Grams a day/);
  await page.keyboard.type("no");
  await page.keyboard.press("Enter");
  await expect(page.locator(":focus")).toHaveAccessibleDescription(/Type a number/);
  await expect(page.getByRole("status").filter({ hasText: /\S/ })).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("30");
  // Each one says what it means as it's reached.
  await tabTo("radio", "UK and EU Fibre is separate from carbs.");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toHaveAccessibleName("US Carbs include fibre.");
  await expect(page.locator(":focus")).toBeChecked();
  await fits();
  await page.keyboard.press("Enter");

  await expect(card(page, "Goals")).toBeVisible();
  await expect(card(page, "Goals").getByRole("term")).toHaveCount(3);
  await fits();
  await tabToPart("Based on your TDEE and goal weight");
  await fits();
  await tabTo("button", "Use these this week");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  await expect(card(page, "This week's target").getByRole("term")).toHaveText([
    "Protein",
    "Fat",
    "Carbs",
    "Fibre",
  ]);
  await fits();
});

test("doesn't offer new macros each time someone uses their other scale", async ({
  page,
}) => {
  const fat = (device: string, low: number) => ({
    weight_kg: 80,
    kcal: 2300,
    body_fat: [{ method: "scale", device, low, high: low }],
  });
  const days = Array.from({ length: 28 }, (_, n) => ({
    date: date(n - 28),
    ...fat("Home", 30),
  }));
  // The other scale has nothing from before this week, and this still can't be used.
  const estimate = { method: "eye", device: "", low: 45, high: 45 };
  days[3].body_fat.unshift(estimate);
  await begin(page, days);
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  const target = card(page, "This week's target");
  const accepted = await target.getByRole("definition").allInnerTexts();
  expect(accepted).toHaveLength(3);
  for (const [n, scale] of ["Gym", "Home", "Gym"].entries()) {
    await page.clock.setFixedTime(on(n + 1));
    await comeBack(page, [
      { date: date(n + 1), ...fat(scale, scale === "Gym" ? 36 : 30) },
    ]);
    await expect(target.getByRole("definition")).toHaveText(accepted);
  }
});

test("names the scale that the macros are from, with readings from two that day", async ({
  page,
}) => {
  const fat = (device: string, low: number) => ({
    method: "scale",
    device,
    low,
    high: low,
  });
  await begin(page, [
    ...Array.from({ length: 27 }, (_, n) => ({
      date: date(n - 27),
      weight_kg: 80,
      kcal: 2300,
    })),
    {
      date: date(0),
      weight_kg: 80,
      kcal: null,
      body_fat: [fat("Bathroom", 40), fat("Gym", 20)],
    },
  ]);
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  await page.clock.setFixedTime(on(1));
  const macros = { ...untouched.macros, protein: { low: 2, high: 2 } };
  await comeBack(
    page,
    [{ date: date(1), weight_kg: 80, kcal: null, body_fat: [fat("Gym", 20)] }],
    { unit: "kg", plan: own, macros },
  );
  const update = page.getByRole("region", { name: /^With what you've set/ });
  await update.getByText("Based on your TDEE and scale").click();
  await expect(update.getByRole("group")).toContainText("about 64.0 kg");
  await expect(update.getByRole("group")).toContainText("Gym");
  await update.getByRole("button").click();
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  const [week] = (await database(page)).weeks;
  expect(week).toMatchObject({ macros: { lean: { method: "scale", device: "Gym" } } });
});

/** Four weeks up to yesterday, with something else on every day. */
const month = (more: object) =>
  Array.from({ length: 28 }, (_, n) => ({
    date: date(n - 28),
    weight_kg: 80,
    kcal: 2300,
    ...more,
  }));
const goal = { weight_kg: 70, bmi: null, body_fat: null };
const row = (where: Locator, name: string) =>
  where.locator("dl > div").filter({ hasText: name }).getByRole("definition");

test("keeps a week's fibre, and doesn't offer new carbs when only that moves", async ({
  page,
}) => {
  await begin(page, month({ fibre_g: 20 }));
  await comeBack(page, [], { unit: "kg", plan: own, goals: goal });
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  const target = card(page, "This week's target");
  const use = page.getByRole("button", { name: "Use these this week" });
  const carbs = await row(target, "Carbs").innerText();
  await page.goto("/#charts");
  await page.getByLabel("Chart", { exact: true }).selectOption("Carbs");
  await expect(card(page, "Carbs")).toContainText(`Your target now is ${carbs} a day.`);
  await page.goto("/#home");

  // They import the fibre for days from before this week.
  await comeBack(page, month({ fibre_g: 90 }));
  await expect(row(target, "Carbs")).toHaveText(carbs);
  await expect(use).toBeHidden();

  const macros = { ...untouched.macros, carb_style: "US" };
  await comeBack(page, [], { unit: "kg", plan: own, goals: goal, macros });
  await use.click();
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  await expect(row(target, "Carbs")).not.toHaveText(carbs);
  await expect(use).toBeHidden();
});

test("offers to allow for fibre once in a week from before 1.2.0, unless labels are US", async ({
  page,
}) => {
  const fat = (low: number) => ({
    body_fat: [{ method: "scale", device: "Gym", low, high: low }],
  });
  const { carb_style, ...macros } = untouched.macros;
  const lean = {
    method: "scale",
    device: "Gym",
    day: date(-1),
    low_kg: 57,
    high_kg: 57,
  };
  await page.clock.setFixedTime(on(1));
  await restore(page, {
    ...{ app: "trendline", format: 9, made: date(0), home: ["weight"] },
    ...{ calendar: noCalendar, renamed_scales: [] },
    settings: {
      ...{ unit: "kg", length_unit: "cm", guess_kcal: null, plan: own },
      ...{ ...untouched, macros },
    },
    days: month(fat(30)),
    weeks: [
      {
        ...{ goal: "lose", rate: 0.5, start: date(0), since: date(0), kcal: 1900 },
        ...{ days: Array(7).fill(1900), floor_kcal: 1500, limit: null },
        ...{ without_kcal: 1900, change_kg: -0.4 },
        now: { date: date(-1), trend_kg: 80 },
        macros: {
          ...{ kg: 57, protein: { low: 1.8, high: 1.8 }, fat_floor: 0.6 },
          lean,
        },
      },
    ],
  });
  const target = card(page, "This week's target");
  const use = page.getByRole("button", { name: "Use these this week" });
  // 1,900 kcal, less 102.6 g of protein and 34.2 g of fat.
  const given = target.getByText("at most 295 g");
  await expect(given).toBeVisible();
  await expect(use).toBeVisible();
  await comeBack(page, [], {
    ...{ unit: "kg", plan: own, macros: { ...macros, carb_style: "US" } },
  });
  // Their scale's average has moved since, but that's never enough.
  await expect(use).toBeHidden();
  await comeBack(page, [], { unit: "kg", plan: own });
  await expect(given).toBeVisible();
  await use.click();
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  // The same for the 56 kg it says now, and room for 1 g of fibre with every 10 g of carbs.
  await expect(row(target, "Carbs")).toHaveText("at most 284 g");
  await comeBack(page, [
    { date: date(1), weight_kg: 80, kcal: null, fibre_g: 60, ...fat(36) },
  ]);
  await expect(use).toBeHidden();
});
