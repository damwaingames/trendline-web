import { expect, type Page, test } from "@playwright/test";
import {
  calories,
  card,
  comeBack,
  csv,
  database,
  date,
  dialog,
  download,
  hold,
  IPHONE,
  importPicker,
  isHeld,
  on,
  openDays,
  pretend,
  problems,
  save,
  saved,
  setUp,
  slowDatabase,
  upload,
  weight,
} from "./app";
import { spreadsheet } from "./spreadsheet";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

const change = (page: Page) => page.getByRole("button", { name: "Change" });

test("shrinks to one line once both are saved, and opens to change them", async ({
  page,
}) => {
  await setUp(page);
  await expect(change(page)).toBeHidden();
  await calories(page).fill("2100");
  // It's only announced if this was there before, and still is.
  const status = await card(page, "Log").locator(".status").first().elementHandle();
  await calories(page).press("Enter");
  await expect(card(page, "Log")).toContainText("Today 80.4 kg Yesterday 2,100 kcal");
  await expect(weight(page)).toBeHidden();
  await expect(saved(page)).toBeVisible();
  expect(await status?.evaluate((one) => one.isConnected && one.textContent)).toBe(
    "Saved.",
  );
  await expect(change(page)).toBeFocused();

  await change(page).click();
  await expect(weight(page)).toBeFocused();
  await weight(page).fill("80.2");
  await save(page);
  await expect(card(page, "Log")).toContainText("Today 80.2 kg");
  await expect(change(page)).toBeFocused();

  await change(page).click();
  await save(page);
  await expect(page.getByText("There's nothing new to save.")).toBeVisible();
  await expect(change(page)).toBeFocused();

  await change(page).click();
  await weight(page).fill("81");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(card(page, "Log")).toContainText("Today 80.2 kg");
  await expect(change(page)).toBeFocused();
  expect((await database(page)).days).toContainEqual({
    date: "2026-01-05",
    weight_kg: 80.2,
    kcal: null,
  });

  await page.reload();
  await expect(change(page)).toBeVisible();
});

test("stays open without comment if either is missing", async ({ page }) => {
  await setUp(page);
  await calories(page).fill("2100");
  await save(page);
  await change(page).click();
  await weight(page).fill("");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await expect(weight(page)).toBeVisible();
  await expect(change(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Save" })).toBeFocused();
  await expect(card(page, "Log")).not.toContainText(/miss|forg|yet|still/i);
});

test("opens again the next day, without losing focus", async ({ page }) => {
  await setUp(page);
  await calories(page).fill("2100");
  await calories(page).press("Enter");
  await expect(change(page)).toBeFocused();
  await page.clock.setFixedTime(on(1));
  await comeBack(page);
  await expect(page.getByText("Weight today, Tue 6 January")).toBeVisible();
  await expect(weight(page)).toHaveValue("");
  await expect(weight(page)).toBeFocused();
  await expect(change(page)).toBeHidden();
});

test("keeps focus after saving something unlikely", async ({ page }) => {
  await setUp(page);
  await page.clock.setFixedTime(on(1));
  await comeBack(page);
  await weight(page).fill("95");
  await save(page);
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(saved(page)).toBeVisible();
  // Yesterday's calories are still missing, so it stays open.
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeFocused();

  await calories(page).fill("21000");
  await save(page);
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(card(page, "Log")).toContainText("Yesterday 21,000 kcal");
  await expect(change(page)).toBeFocused();
});

test("keeps what's typed while they look at another page", async ({ page }) => {
  await setUp(page);
  await weight(page).fill("80.1");
  await calories(page).fill("2100");
  await openDays(page);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(weight(page)).toHaveValue("80.1");
  await expect(calories(page)).toHaveValue("2100");

  // The same weight, and not the same number.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "lb", exact: true }).check();
  await save(page);
  await expect(weight(page)).toHaveValue("176.59");
  await expect(calories(page)).toHaveValue("2100");
});

test("doesn't move what's typed to another day while they look at another page", async ({
  page,
}) => {
  await setUp(page);
  await weight(page).fill("80.1");
  await openDays(page);
  await page.clock.setFixedTime(on(1));
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page.getByText("Weight today, Mon 5 January")).toBeVisible();
  await expect(weight(page)).toHaveValue("80.1");
  await save(page);
  await expect(page.getByText("Check them, then save again.")).toBeVisible();
  await expect(page.getByText("Weight today, Tue 6 January")).toBeVisible();
  await expect(weight(page)).toHaveValue("80.1");
  await save(page);
  await expect(saved(page)).toBeVisible();
  const day = { kcal: null };
  expect((await database(page)).days).toEqual([
    { ...day, date: "2026-01-05", weight_kg: 80.4 },
    { ...day, date: "2026-01-06", weight_kg: 80.1 },
  ]);

  // Nothing's typed now, so it moves on.
  await openDays(page);
  await page.clock.setFixedTime(on(2));
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page.getByText("Weight today, Wed 7 January")).toBeVisible();
  await expect(weight(page)).toHaveValue("");
});

test("keeps what's typed while something else is saving", async ({ page }) => {
  await slowDatabase(page);
  await setUp(page);
  await calories(page).fill("2100");
  await hold(page, "readwrite");
  await save(page);
  await isHeld(page, "readwrite");
  await weight(page).fill("80.1");
  await hold(page);
  await expect(saved(page)).toBeVisible();
  await expect(weight(page)).toHaveValue("80.1");
  expect((await database(page)).days).toContainEqual({
    date: "2026-01-05",
    weight_kg: 80.4,
    kcal: null,
  });
});

test("logs another day next to a link to the rest", async ({ page }) => {
  await setUp(page);
  const log = card(page, "Log");
  await log.getByRole("button", { name: "Another day" }).click();
  await dialog(page).getByLabel("Another day").fill("2026-01-03");
  await dialog(page).getByLabel("Calories").fill("2300");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(log.getByText("Saved Sat 3 January.")).toBeVisible();
  await expect(log.getByRole("button", { name: "Another day" })).toBeFocused();
  await expect(log.getByRole("link", { name: "Logged days" })).toBeVisible();
  await openDays(page);
  await expect(page.getByRole("button", { name: /Sat 3 January/ })).toBeVisible();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(weight(page)).toBeVisible();
});

test("reaches everything by keyboard, in order", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await page.clock.setFixedTime(on(40));
  await setUp(page, { weight: "95", burn: "2600" });
  const days = Array.from({ length: 41 }, (_, day) => ({
    date: date(day),
    weight_kg: 95,
    kcal: 2600,
  }));
  await comeBack(page, days);
  const reached: (string | null | undefined)[] = [];
  const next = async () => {
    await page.keyboard.press("Tab");
    reached.push(
      await page.evaluate(() => {
        const one = document.activeElement as HTMLElement | null;
        // biome-ignore lint/performance/useDomNodeTextContent: Some is only for wide screens.
        return one?.ariaLabel ?? one?.innerText.trim();
      }),
    );
  };
  await page.getByRole("link", { name: "Settings", exact: true }).focus();
  for (let n = 0; n < 13; n++) await next();
  expect(reached).toEqual([
    "save a backup",
    "Change today's weight and yesterday's calories",
    "More",
    "Another day",
    "Logged days",
    "Charts",
    "Based on your TDEE",
    "Accept",
    "Trend weight: day on the graph",
    "1 month",
    "3 months",
    "Everything",
    "Show as a table",
  ]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table")).toBeVisible();
  // With large text it can be wider than the screen, so it has to scroll.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("region", { name: /latest first$/ })).toBeFocused();
});

test("fits a narrow phone with text at 200%, in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.setFixedTime(on(100));
  // It has the most to say about installing.
  await pretend(page, IPHONE, 5);
  await setUp(page, { unit: "lb", weight: "1540.2", burn: "2600" });
  // One left out, so everything on the graph is there.
  const days = Array.from({ length: 100 }, (_, day) => ({
    date: date(day),
    weight_kg: day === 90 ? 300 : 698,
    kcal: 21000,
  }));
  const full = {
    ...days[99],
    ...{ protein_g: 1200.5, fat_g: 700, carbs_g: 2500, fibre_g: 250 },
    ...{ waist_cm: 188.8, underbust_cm: 177.7, right_upper_arm_cm: 66.6 },
    body_fat: [
      { method: "dexa", device: "", low: 45.5, high: 45.5 },
      { method: "scale", device: "Bathroom scales, athlete", low: 40.5, high: 44.5 },
      { method: "scale", device: "x".repeat(40), low: 41, high: 41 },
    ],
  };
  await comeBack(page, [...days.slice(0, 99), full]);
  const backup = {
    app: "trendline",
    format: 1,
    made: date(100),
    settings: { unit: "kg", guess_kcal: null, plan: { kind: "supervised", kcal: 800 } },
    days: days.slice(9),
    weeks: [],
  };
  const colours = new Set<string>();
  const fits = async (where: string) => {
    const wide = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          "dialog, .card, fieldset, .field, .box, .tick, .choices label, button, a, .plot, footer, footer span",
        ),
      ]
        .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth)
        .map((one) => one.className || one.tagName),
    );
    expect(wide, where).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const size of ["100%", "200%"]) {
      const where = `${colorScheme} ${size}`;
      const enlarge = () =>
        page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
          // Some phones have wider letters than the font here.
          document.body.style.letterSpacing = "0.08em";
        }, size);
      await page.goto("/#home");
      await enlarge();
      await page.getByText("Show as a table").click();
      await expect(page.getByRole("table")).toBeVisible();
      await fits(`home ${where}`);
      await page.getByText("Show as a table").click();
      await page.getByRole("button", { name: "Change" }).click();
      await page.getByRole("button", { name: "More" }).click();
      await page.getByRole("button", { name: "Another scale" }).click();
      await page.getByRole("button", { name: "Measurements" }).click();
      for (const name of ["Protein", "My own estimate", "What it said", "Waist"]) {
        await page.getByLabel(name, { exact: true }).fill("x");
      }
      await save(page);
      await expect(problems(page)).toHaveCount(4);
      await fits(`everything ${where}`);
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Another day" }).click();
      await fits(`dialog ${where}`);
      await page.getByRole("button", { name: "Close" }).click();
      await openDays(page);
      await fits(`days ${where}`);
      await page.getByRole("button", { name: "3 measurements" }).click();
      await expect(dialog(page)).toContainText("Right upper arm");
      await fits(`full day ${where}`);
      await dialog(page).getByRole("button", { name: "More" }).click();
      await fits(`changing a full day ${where}`);
      await page.getByRole("button", { name: "Remove" }).click();
      await page.getByRole("radio", { name: "x".repeat(40) }).check();
      await fits(`removing ${where}`);
      await page.getByRole("button", { name: "Close" }).click();
      await page.goto("/#past");
      await fits(`past ${where}`);
      await page.getByRole("button", { name: "Change" }).first().click();
      await dialog(page).getByRole("radio", { name: "Another number" }).check();
      await dialog(page).getByLabel("% of your weight a week").fill("0.15");
      await fits(`past dialog ${where}`);
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("button", { name: "Show the weeks" }).click();
      await page.getByText(/^Why /).first().click();
      await fits(`weeks ${where}`);
      await page.goto("/#settings");
      await enlarge();
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
      await page.getByRole("checkbox", { name: "medical supervision" }).check();
      await fits(`supervised settings ${where}`);
      await page.getByRole("checkbox", { name: "medical supervision" }).uncheck();
      await fits(`settings ${where}`);
      await page.goto("/#backup");
      await enlarge();
      await page.getByLabel("Backup file").setInputFiles(upload("date,kcal"));
      await expect(page.getByRole("alert")).toContainText(
        "Choose it on the import page",
      );
      await fits(`wrong file ${where}`);
      await page.getByLabel("Backup file").setInputFiles(upload(backup));
      await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
      await download(page, "Export as CSV");
      await expect(page.getByText("The CSV file has gone")).toBeVisible();
      await fits(`backup ${where}`);
      await page.goto("/#import");
      await enlarge();
      await importPicker(page).setInputFiles(csv(`date,${"x".repeat(50)}`));
      await expect(page.getByRole("alert")).toContainText("this app doesn't know");
      await fits(`wrong CSV file ${where}`);
      await importPicker(page).setInputFiles(upload(backup));
      await expect(page.getByRole("alert")).toContainText(
        "Choose it on the backup page",
      );
      await fits(`backup on the import page ${where}`);
      // Something new, filled in, different, unlikely and left out.
      await importPicker(page).setInputFiles(
        csv(`date,weight_kg,kcal,fat_g\n${date(1)},690,21000,9\n${date(-1)},690,`),
      );
      await expect(page.getByRole("button", { name: "Keep mine" })).toBeVisible();
      await fits(`import ${where}`);
      await importPicker(page).setInputFiles(
        csv(`date,body_fat\n${date(1)},30\n${date(2)},31`),
      );
      await page.getByRole("radio", { name: "A scale" }).check();
      await page.getByLabel("Up to and including").fill("");
      await page.getByRole("button", { name: "Next" }).click();
      await fits(`body fat ${where}`);
      await importPicker(page).setInputFiles(
        csv(`Day,Metric,Unit,Amount\n${date(1)},Thigh Size,cm,60`),
      );
      await expect(page.getByRole("button", { name: "Right" })).toBeVisible();
      await fits(`sides ${where}`);
      await importPicker(page).setInputFiles({
        ...upload("", "MacroFactor.xlsx"),
        buffer: spreadsheet({
          "Body Metrics": [
            ["Date", "Visual Body Fat Assessment (%)"],
            [46027, 30],
          ],
        }),
      });
      await expect(page.getByRole("button", { name: "Add them" })).toBeVisible();
      await fits(`estimates ${where}`);
      colours.add(
        await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
      );
    }
  }
  expect(colours.size).toBe(2);
});
