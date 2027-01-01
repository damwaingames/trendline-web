import { expect, test } from "@playwright/test";
import {
  card,
  database,
  fillIn,
  logged,
  openDays,
  problems,
  setUp,
  start,
  untouched,
  weight,
} from "./app";

test("saves setup, with weight in kg whichever unit they use", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 0, 5, 9));
  await setUp(page, { unit: "lb", weight: "180", burn: "2,400" });
  await openDays(page);
  await expect(logged(page)).toHaveText(/Mon 5 January\s*180.0 lb/);
  const { version, days, settings } = await database(page);
  expect(version).toBe(10);
  expect(days).toEqual([
    { date: "2026-01-05", weight_kg: 180 * 0.45359237, kcal: null },
  ]);
  expect(settings).toEqual([
    {
      unit: "lb",
      length_unit: "in",
      guess_kcal: 2400,
      plan: { kind: "own", goal: "lose", rate: 0.5, floor_kcal: 1500 },
      ...untouched,
    },
  ]);
});

test("starts the calorie floor at 1,500 and refuses less than 1,200", async ({
  page,
}) => {
  await page.goto("/");
  const floor = page.getByLabel("Calorie floor");
  await expect(floor).toHaveValue("1500");
  await fillIn(page, { floor: "1199" });
  await start(page);
  await expect(problems(page)).toHaveText(
    "This has to be from 1,200 to 1,000,000 kcal.",
  );
  await expect(floor).toBeFocused();
  await floor.fill("1200");
  await start(page);
  await expect(card(page, "Trend weight")).toBeVisible();
});

test("says what each limit is", async ({ page }) => {
  await page.goto("/");
  await fillIn(page, { weight: "700", burn: "1000001" });
  await page.getByRole("radio", { name: "Another number" }).check();
  await page.getByLabel("% of your weight").fill("101");
  await start(page);
  await expect(problems(page)).toHaveText([
    "Weight has to be above 0 and under 700 kg.",
    "This has to be above 0% and up to 100% a week.",
    "This has to be from 1 to 1,000,000 kcal.",
  ]);
  await expect(page.getByLabel("Weight today")).toBeFocused();
});

test("only takes whole calories, and doesn't read 2.000 as two", async ({ page }) => {
  const whole = "Type calories as a whole number, like 2100.";
  await page.goto("/");
  for (const text of ["2.000", "2000.5"]) {
    await fillIn(page, { burn: text, floor: text });
    await start(page);
    await expect(problems(page)).toHaveText([whole, whole]);
  }
  await fillIn(page, { careTeam: "1.000" });
  await start(page);
  await expect(problems(page)).toHaveText(whole);
  await fillIn(page, { careTeam: "1000.5" });
  await start(page);
  await expect(problems(page)).toHaveText(whole);
});

test("fills in another rate when settings opens", async ({ page }) => {
  await page.goto("/");
  await fillIn(page);
  await page.getByRole("radio", { name: "Another number" }).check();
  await page.getByLabel("% of your weight").fill("0.4");
  await start(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Another number" })).toBeChecked();
  await expect(page.getByLabel("% of your weight")).toHaveValue("0.4");
});

test("shows how fast in their unit, and asks for no rate to stay the same", async ({
  page,
}) => {
  await page.goto("/");
  await fillIn(page, { weight: "80" });
  await expect(page.getByText("about 0.4 kg a week")).toBeVisible();
  await page.getByRole("radio", { name: "lb", exact: true }).check();
  await page.getByLabel("Weight today").fill("180");
  await expect(page.getByText("about 0.9 lb a week")).toBeVisible();
  await page.getByRole("radio", { name: "Stay about the same" }).check();
  await expect(page.getByRole("group", { name: "How fast" })).toBeHidden();
  await start(page);
  await expect(card(page, "Trend weight")).toBeVisible();
  expect((await database(page)).settings).toEqual([
    {
      unit: "lb",
      length_unit: "in",
      guess_kcal: null,
      plan: { kind: "own", goal: "stay", floor_kcal: 1500 },
      ...untouched,
    },
  ]);
});

test("swaps the app's targets for the care team's", async ({ page }) => {
  await page.goto("/");
  await fillIn(page, { careTeam: "800" });
  for (const name of ["Goal", "How fast"]) {
    await expect(page.getByRole("group", { name })).toBeHidden();
  }
  await expect(page.getByLabel("Calorie floor")).toBeHidden();
  await start(page);
  await expect(card(page, "This week's target")).toContainText("800 kcal a day");
  const { settings } = await database(page);
  expect(settings).toEqual([
    {
      unit: "kg",
      length_unit: "cm",
      guess_kcal: null,
      plan: { kind: "supervised", kcal: 800 },
      ...untouched,
    },
  ]);
});

test("works by keyboard alone, and settings can be changed later", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await page.goto("/");
  await expect(page.getByLabel("Weight today")).toBeVisible();
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  await press("Tab", "Tab", "Tab");
  await page.keyboard.type("80.4");
  await press("Tab", "Space", "Tab", "Space", "ArrowDown", "Enter");
  await expect(card(page, "Trend weight")).toBeVisible();
  await expect(page.getByRole("heading", { name: "trendline" })).toBeFocused();

  await press("Tab", "Enter");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeFocused();
  await expect(page.getByRole("radio", { name: "Lose weight" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "0.5% a week" })).toBeChecked();
  await press("Tab", "Tab", "ArrowDown");
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(weight(page)).toHaveValue("177.25");
});
