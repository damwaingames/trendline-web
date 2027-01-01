import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  date,
  download,
  noCalendar,
  on,
  openBackup,
  own,
  restore,
  save,
  untouched,
  weight,
} from "./app";

test.use({ viewport: { width: 1440, height: 900 } });
test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

const menu = (page: Page) => page.getByRole("navigation", { name: "Pages" });
/**
 * WebKit changes the styles at once, but what the app reads the width from only changes at
 * the next frame. New queries would be right too soon, so this has some from before.
 */
async function resize(page: Page, size: { width: number; height: number }) {
  const queries = await page.evaluateHandle(() =>
    [56, 75].map((em) => matchMedia(`(min-width: ${em}em)`)),
  );
  await page.setViewportSize(size);
  await page.waitForFunction(
    ({ queries, width }) =>
      queries.every(({ matches }, n) => matches === width >= [896, 1200][n]),
    { queries, width: size.width },
  );
}
const entries = (count: number) =>
  Array.from({ length: count }, (_, day) => ({
    date: date(day - count),
    weight_kg: 80,
    kcal: 2100,
  }));

test("has a menu on every page, which marks the one they're on", async ({ page }) => {
  await begin(page, entries(3));
  const pages = {
    Log: "Logged days",
    Charts: "Charts",
    Body: "Body",
    Plan: "Day types and breaks",
    Settings: "Settings",
    Home: "trendline",
  };
  for (const [name, heading] of Object.entries(pages)) {
    await menu(page).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(menu(page).locator("[aria-current]")).toHaveText(new RegExp(name));
    await expect(page.getByRole("link", { name: "Back", exact: true })).toBeHidden();
  }
});

/** Their weight falls for long enough for a break to be suggested. */
const losing = Array.from({ length: 120 }, (_, day) => ({
  date: date(day - 119),
  weight_kg: 90 - 0.05 * day,
  kcal: day === 119 ? null : 2000 + (day % 5) * 30,
}));
const week = (start: string) => ({
  ...{ goal: "lose", rate: 0.5, start, since: start, kcal: 2000, floor_kcal: 1500 },
  ...{ days: Array(7).fill(2000), limit: null, without_kcal: 2000, change_kg: -0.4 },
});
const goals = { weight_kg: 70, bmi: null, body_fat: null };
const based = { kg: 70, protein: { low: 1.8, high: 2.4 }, fat_floor: 0.6, lean: null };
const macros = { ...untouched.macros, fibre_g: 30 };

const dayTypes = {
  day_types: [
    { name: "Training", extra_kcal: 300 },
    { name: "Long run", extra_kcal: 500 },
  ],
  usual_week: ["Training", "", "Training", "", "", "Long run", ""],
};
// As much as there can be at once. Each kind of day has its own calories and carbs.
for (const [what, start, protein, first, shown] of [
  ["a target to accept", date(-7), 1.8, "weight", "New weekly target"],
  ["newer macros", date(0), 1.6, "weight", "Use these this week"],
  ["TDEE first, a target to accept", date(-7), 1.8, "tdee", "New weekly target"],
  ["a target just accepted", date(-7), 1.8, "weight", "Accepted"],
] as const) {
  test(`fits the main things on one screen, with ${what} and a break due`, async ({
    page,
  }) => {
    const accepted = {
      ...{ ...week(start), fibre_g: 30, types: dayTypes.usual_week },
      days: [2143, 1843, 2143, 1843, 1843, 2343, 1843],
      macros: { ...based, protein: { low: protein, high: 2.4 } },
    };
    await restore(page, {
      ...{ app: "trendline", format: 10, made: date(0), days: losing },
      settings: {
        ...{ unit: "kg", length_unit: "cm", guess_kcal: null, plan: own },
        ...{ ...untouched, goals, macros },
      },
      ...{ weeks: [accepted], calendar: { ...noCalendar, ...dayTypes } },
      ...{ renamed_scales: [], home: [first] },
    });
    if (shown === "Accepted")
      await page.getByRole("button", { name: "Accept" }).click();
    const large = first === "weight" ? "Trend weight" : "TDEE";
    for (const each of [
      page.getByText("What you log is only saved on this device"),
      page.getByText(shown),
      page.getByRole("button", { name: "No break for now" }),
      ...["Log", large, "This week's target", "TDEE"].map((name) => card(page, name)),
    ]) {
      await expect(each).toBeInViewport({ ratio: 1 });
    }
    const { height = 0 } = (await page.locator(".plot").boundingBox()) ?? {};
    expect(height).toBeGreaterThan(120);
  });
}

test("goes to a page or to today's weight with one key, unless they're typing", async ({
  page,
}) => {
  await begin(page, entries(3));
  const heading = page.getByRole("heading", { level: 1 });
  await page.keyboard.press("3");
  await expect(heading).toHaveText("Charts");
  for (const modifier of ["Control", "Alt", "Meta"]) {
    // Not one that the browser uses, or it could close the tab.
    await page.evaluate((modifier) => {
      const init = {
        key: "2",
        bubbles: true,
        [`${modifier.toLowerCase().replace("control", "ctrl")}Key`]: true,
      };
      document.body.dispatchEvent(new KeyboardEvent("keydown", init));
    }, modifier);
  }
  await expect(heading).toHaveText("Charts");
  await page.keyboard.press("l");
  await expect(weight(page)).toBeFocused();
  await expect(weight(page)).toHaveValue("");
  await page.keyboard.type("2l");
  await expect(weight(page)).toHaveValue("2l");
  await expect(heading).toHaveText("trendline");
});

test("lets them turn the keys off, in this browser only", async ({ page }) => {
  await begin(page);
  await page.keyboard.press("6");
  const keys = page.getByRole("checkbox", { name: "Use keyboard shortcuts" });
  await keys.uncheck();
  await expect(menu(page)).not.toContainText("6");
  await page.reload();
  await expect(keys).not.toBeChecked();
  await page.keyboard.press("1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  await openBackup(page);
  expect((await download(page)).text).not.toMatch(/shortcut|keys/);
  await begin(page);
  await page.keyboard.press("3");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("trendline");
});

test("has a way past the menu for the keyboard", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await begin(page);
  await page.goto("/#days");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Logged days" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("button", { name: "Skip the menu" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "save a backup" })).toBeFocused();
});

const panel = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) =>
  page.getByRole("table", { name: "Logged days" }).getByRole("row", { name });

test("has the weight under its name when there's too little for a choice of times", async ({
  page,
}) => {
  await begin(page, entries(10));
  const trend = card(page, "Trend weight");
  await expect(trend.getByRole("button", { name: "1 month" })).toHaveCount(0);
  const name = await trend.getByRole("heading").boundingBox();
  const number = await trend.locator(".figure").boundingBox();
  expect(number?.x).toBeCloseTo(name?.x ?? 0, 0);
});

test("gives the graph the room that's left on the main screen", async ({ page }) => {
  await begin(page, entries(60));
  const height = async () => (await page.locator(".plot").boundingBox())?.height;
  await expect.poll(height).toBeGreaterThan(200);
  await resize(page, { width: 1440, height: 760 });
  await expect.poll(height).toBeLessThan(200);
});

test("changes a day beside the table, with the same questions", async ({ page }) => {
  await begin(page, entries(10));
  await page.goto("/#days");
  await expect(panel(page)).toHaveAccessibleName("Mon 5 January");
  await row(page, "Sat 3 January").click();
  await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
  const [table, form] = await Promise.all([
    page.getByRole("table").boundingBox(),
    panel(page).boundingBox(),
  ]);
  expect(form?.x).toBeGreaterThan((table?.x ?? 0) + (table?.width ?? 0) - 1);
  await panel(page).getByLabel("Weight").fill("8");
  await panel(page).getByLabel("Protein").fill("120");
  await save(page);
  await panel(page).getByRole("button", { name: "Go back" }).click();
  await panel(page).getByLabel("Weight").fill("80.6");
  await save(page);
  await expect(row(page, "Sat 3 January")).toContainText("80.6");
  await expect(row(page, "Sat 3 January")).toContainText("120");
  await expect(panel(page).getByRole("status").filter({ hasText: /\S/ })).toHaveText(
    "Saved Sat 3 January.",
  );
  await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
});

test("moves through the table with the arrow keys, and into the form", async ({
  page,
}) => {
  await begin(page, entries(10));
  await page.goto("/#days");
  await row(page, "Sun 4 January").click();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Sat 3 January" })).toBeFocused();
  await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
  await page.keyboard.press("Enter");
  await expect(panel(page).getByLabel("Weight")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Sat 3 January" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(panel(page)).toHaveAccessibleName("Mon 5 January");
});

test("asks before it leaves a day with something that isn't saved", async ({
  page,
}) => {
  await begin(page, entries(10));
  await page.goto("/#days");
  await row(page, "Sat 3 January").click();
  await panel(page).getByLabel("Weight").fill("80.6");
  await row(page, "Fri 2 January").click();
  await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
  await panel(page).getByRole("button", { name: "Go back" }).click();
  // It's kept while they look at another page.
  await page.keyboard.press("Escape");
  await page.keyboard.press("3");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Charts");
  await page.keyboard.press("2");
  await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
  await expect(panel(page).getByLabel("Weight")).toHaveValue("80.6");
  await row(page, "Fri 2 January").click();
  await panel(page)
    .getByRole("button", { name: /^Open Fri 2 January/ })
    .click();
  await expect(panel(page)).toHaveAccessibleName("Fri 2 January");
  await expect(panel(page).getByLabel("Weight")).toHaveValue("80");
});

test("saves the weight they typed when they change units before saving it", async ({
  page,
}) => {
  await begin(page, entries(10));
  await page.goto("/#days");
  await row(page, "Sat 3 January").click();
  await panel(page).getByLabel("Weight").fill("81");
  await menu(page).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "lb" }).press("Space");
  await save(page);
  await menu(page).getByRole("link", { name: "Log" }).click();
  await save(page);
  await expect(row(page, "Sat 3 January")).toContainText("178.6");
  await openBackup(page);
  const { days } = JSON.parse((await download(page)).text);
  const saved = days.find((day: { date: string }) => day.date === date(-2));
  expect(saved.weight_kg).toBeCloseTo(81, 1);
});

test("says where each body fat reading in the table is from", async ({ page }) => {
  await page.clock.setFixedTime(on(2));
  const body_fat = [
    { method: "dexa", device: "", low: 30, high: 30 },
    { method: "scale", device: "Hall", low: 27.5, high: 27.5 },
  ];
  await begin(page, [{ date: date(1), weight_kg: 80, kcal: 2100, body_fat }]);
  await page.goto("/#days");
  const cell = row(page, "Tue 6 January").getByRole("cell").nth(7);
  await expect(cell).toHaveText(/^30\s*DEXA\s*27\.5\s*scale$/);
});

test("leaves today's food out of the week's averages, as it isn't over", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(2));
  const days = [2100, 2300, 900].map((kcal, n) => ({
    ...{ date: date(n), weight_kg: 80, kcal },
  }));
  await begin(page, days);
  await page.goto("/#days");
  const cells = row(page, "Week from Mon 5 January").getByRole("cell");
  await expect(cells.nth(1)).toHaveText("2,200");
});

test("doesn't leave a dialog when they press a number", async ({ page }) => {
  await begin(page, entries(3));
  await page.goto("/#plan");
  await page.getByRole("button", { name: "Add a day type" }).click();
  const name = page.getByRole("dialog").getByLabel("Name");
  await name.fill("Swimming");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).press("3");
  await expect(name).toHaveValue("Swimming");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Day types and breaks",
  );
});

test("keeps what's typed for a day when the window changes size", async ({ page }) => {
  const half = { width: 942, height: 800 };
  const phone = { width: 390, height: 800 };
  await begin(page, entries(10));
  await page.goto("/#days");
  await row(page, "Sat 3 January").click();
  await panel(page).getByLabel("Weight").fill("8");
  await save(page);
  await expect(panel(page).getByRole("button", { name: "Save anyway" })).toBeVisible();
  await resize(page, half);
  await expect(page.locator("dialog:modal")).toHaveAccessibleName("Sat 3 January");
  await expect(panel(page).getByRole("button", { name: "Save anyway" })).toBeVisible();
  await expect(panel(page).getByLabel("Weight")).toHaveValue("8");
  await panel(page).getByRole("button", { name: "Go back" }).click();
  await page.keyboard.type("0.6");
  for (const size of [phone, half]) {
    await resize(page, size);
    await expect(page.locator("dialog:modal")).toHaveAccessibleName("Sat 3 January");
    await expect(panel(page).getByLabel("Weight")).toHaveValue(/0\.6/);
    await expect(panel(page).getByLabel("Weight")).toBeFocused();
  }
  await resize(page, { width: 1440, height: 900 });
  await expect(page.locator("dialog:modal")).toHaveCount(0);
  await expect(panel(page).getByLabel("Weight")).toHaveValue(/0\.6/);
  await expect(panel(page).getByLabel("Weight")).toBeFocused();
  await panel(page).getByLabel("Weight").fill("80.6");
  await save(page);
  await expect(row(page, "Sat 3 January")).toContainText("80.6");
  // Nothing's typed now, so it's only the table, or the list on a phone.
  for (const size of [half, phone]) {
    await resize(page, size);
    await expect(panel(page)).toBeHidden();
  }
});

test("lists every chart beside the one they chose, with its latest number", async ({
  page,
}) => {
  // They ate more until 4 weeks ago, so an average shows which days it's for.
  const days = entries(40).map((day, n) => ({
    ...day,
    kcal: n < 12 ? 3100 : 2100,
    ...(n === 5 && { waist_cm: 95 }),
    ...(n === 20 && { waist_cm: 93.5 }),
    ...(n === 30 && { waist_cm: 90.5 }),
  }));
  await begin(page, [
    ...days,
    { date: date(0), weight_kg: 80, kcal: null, waist_cm: 91 },
  ]);
  await page.goto("/#charts");
  const list = page.getByRole("group", { name: "Chart" });
  await expect(list.getByRole("button", { pressed: true })).toHaveText(/^Trend weight/);
  await expect(list.getByRole("button", { name: "Calories" })).toHaveText(/2,100 kcal/);
  await list.getByRole("button", { pressed: true }).press("End");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(card(page, "Calories").locator(".figure")).toHaveText("2,400 kcal");
  await list.getByRole("button", { name: "Waist 91" }).click();
  await expect(card(page, "Waist").locator(".figure")).toHaveText("91.0 cm");
  await page.getByRole("button", { name: "4 weeks" }).click();
  const facts = card(page, "Waist").locator(".facts > div");
  await expect(facts).toHaveText([
    /^Change over this time\s*Down 2\.5 cm$/,
    /^Highest\s*93\.5 cm$/,
    /^Lowest\s*90\.5 cm$/,
  ]);
});

test("has measurements in a table, which opens the chart of one", async ({ page }) => {
  const sizes = [92, 90.5, 91].map((waist_cm, n) => ({
    ...{ date: date(n - 2), weight_kg: 80, kcal: 2100, hip_cm: 100 },
    waist_cm,
  }));
  await begin(page, sizes);
  await page.goto("/#body");
  const table = page.getByRole("table", { name: "Measurements" });
  const waist = table.getByRole("row", { name: /^Waist/ });
  await expect(waist.getByRole("cell")).toHaveText([
    "91.0 cm",
    "Mon 5 January",
    /^Up 0\.5 since/,
    /^Down 1\.0 since/,
  ]);
  await waist.getByRole("button").press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Charts");
  await expect(card(page, "Hip").locator(".figure")).toHaveText("100.0 cm");
});

test("keeps what's typed on the main screen and in settings when the window changes size", async ({
  page,
}) => {
  await begin(page, entries(3));
  await weight(page).fill("79.5");
  await resize(page, { width: 390, height: 800 });
  await expect(weight(page)).toHaveValue("79.5");
  await expect(weight(page)).toBeFocused();
  await page.goto("/#settings");
  await page.getByText("Goal weight, BMI or body fat").click();
  await page.getByLabel("Goal weight", { exact: true }).fill("70");
  await resize(page, { width: 1440, height: 900 });
  await expect(page.getByLabel("Goal weight", { exact: true })).toHaveValue("70");
  await menu(page).getByRole("link", { name: "Home" }).click();
  await expect(weight(page)).toHaveValue("79.5");
});

test("keeps what's typed in settings until it's saved or cancelled", async ({
  page,
}) => {
  await begin(page, entries(3));
  const floor = page.getByLabel("Calorie floor");
  const go = (name: string) => menu(page).getByRole("link", { name }).click();
  await go("Settings");
  await floor.fill("1600");
  await page.getByText("Stay about the same").click();
  await go("Home");
  await go("Settings");
  await expect(floor).toHaveValue("1600");
  const stay = page.getByRole("radio", { name: "Stay about the same" });
  await expect(stay).toBeChecked();
  await stay.press("3");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Charts");
  await page.keyboard.press("6");
  await expect(floor).toHaveValue("1600");
  await page.getByRole("link", { name: "Cancel" }).click();
  await go("Settings");
  await expect(floor).toHaveValue("1500");
  await expect(stay).not.toBeChecked();
  await floor.fill("1700");
  await save(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("trendline");
  await go("Settings");
  await expect(floor).toHaveValue("1700");
  // What's kept was for the settings there were, not for a backup's.
  await floor.fill("1800");
  await begin(page, entries(3));
  await go("Settings");
  await expect(floor).toHaveValue("1500");
});

test("only opens days that can have something logged, whatever's in the date box", async ({
  page,
}) => {
  await begin(page, entries(10));
  for (const typed of ["", "0202-01-01"]) {
    await resize(page, { width: 800, height: 1200 });
    await page.goto("/#days");
    await page.getByRole("button", { name: "Another day" }).click();
    await panel(page).getByLabel("Weight").fill("80.6");
    await panel(page).getByLabel("Another day").fill(typed);
    await resize(page, { width: 1440, height: 900 });
    await expect(panel(page)).toHaveAccessibleName("Mon 5 January");
    await expect(panel(page).getByLabel("Weight")).toHaveValue("80.6");
    await row(page, "Sat 3 January").click();
    await panel(page)
      .getByRole("button", { name: /^Open Sat/ })
      .click();
    await expect(panel(page)).toHaveAccessibleName("Sat 3 January");
  }
});

test("doesn't ask again about something they've saved anyway", async ({ page }) => {
  await begin(page, entries(10));
  await page.goto("/#days");
  await row(page, "Sat 3 January").click();
  await panel(page).getByLabel("Weight").fill("8");
  await save(page);
  await panel(page).getByRole("button", { name: "Save anyway" }).click();
  await expect(row(page, "Sat 3 January")).toContainText("8.0");
  await expect(panel(page).getByRole("button", { name: "Save anyway" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Remove" })).toBeVisible();
});

test("keeps the dates under a graph apart", async ({ page }) => {
  // It goes back into last year, so they're as long as they get.
  await begin(page, entries(200));
  for (const [hash, width] of [
    ["#charts", 1440],
    ["#home", 1200],
    ["#home", 1920],
  ] as const) {
    await resize(page, { width, height: 900 });
    await page.goto(`/${hash}`);
    const dates = page.locator(".ends").first().locator("span");
    await expect(dates.first()).toBeVisible();
    const boxes = await dates.evaluateAll((all) =>
      all
        .map((each) => each.getBoundingClientRect())
        .map(({ left, right }) => ({ left, right }))
        .sort((a, b) => a.left - b.left),
    );
    for (const [n, { left }] of boxes.entries()) {
      if (n) expect(left, `${hash} ${width}`).toBeGreaterThan(boxes[n - 1].right + 4);
    }
  }
});

test.describe("in half of a screen", () => {
  test.use({ viewport: { width: 942, height: 940 } });

  // Eight weeks isn't long enough for a break to be suggested.
  for (const [what, days, unit, accepted] of [
    ["nothing to answer", losing.slice(60), "kg", 0],
    ["a break due", losing, "kg", 0],
    ["a new target, in lb", losing.slice(60), "lb", -7],
  ] as const) {
    test(`has the menu, and the main things without scrolling, with ${what}`, async ({
      page,
    }) => {
      const { protein } = macros;
      await restore(page, {
        ...{ app: "trendline", format: 10, made: date(0), days },
        settings: {
          ...{ unit, length_unit: "cm", guess_kcal: null, plan: own },
          ...{ ...untouched, goals, macros: accepted ? untouched.macros : macros },
        },
        weeks: [
          {
            ...{ ...week(date(accepted)), fibre_g: 30 },
            macros: { ...based, protein, carbs: { style: "UK/EU", fibre_g: null } },
          },
        ],
        ...{ calendar: noCalendar, renamed_scales: [], home: ["weight"] },
      });
      await expect(menu(page).locator("[aria-current]")).toHaveText(/Home/);
      for (const name of ["Log", "Trend weight"])
        await expect(card(page, name)).toBeInViewport({ ratio: 1 });
      const below = ["This week's target", "TDEE", "Goals"].map((name) =>
        card(page, name),
      );
      for (const each of below.slice(0, 2))
        await expect(each.locator(".figure")).toBeInViewport({ ratio: 1 });
      const graph = await card(page, "Trend weight").boundingBox();
      expect(graph?.width).toBeGreaterThan(600);
      const boxes = await Promise.all(below.map((each) => each.boundingBox()));
      for (const [n, box] of boxes.entries()) {
        expect(box?.y).toBe(boxes[0]?.y);
        if (n) expect(box?.x).toBeGreaterThan(boxes[n - 1]?.x ?? 0);
      }
    });
  }

  for (const [first, name, unit] of [
    ["weight", "Trend weight", "lb"],
    ["tdee", "TDEE", "kg"],
  ]) {
    test(`keeps the unit beside the number, with ${name} first in ${unit}`, async ({
      page,
    }) => {
      await restore(page, {
        ...{ app: "trendline", format: 10, made: date(0), days: losing.slice(60) },
        settings: {
          ...{ unit, length_unit: "cm", guess_kcal: null, plan: own, ...untouched },
        },
        ...{ weeks: [week(date(0))], calendar: noCalendar, renamed_scales: [] },
        home: [first],
      });
      const number = card(page, name).locator(".figure");
      await expect(
        card(page, name).getByRole("button", { name: "1 year" }),
      ).toBeVisible();
      const whole = await number.boundingBox();
      const small = await number.locator("span").boundingBox();
      expect(whole?.height).toBeLessThan(3 * (small?.height ?? 0));
    });
  }

  test("opens a day over the table, then goes back to its row", async ({ page }) => {
    await begin(page, entries(10));
    await page.keyboard.press("2");
    await expect(row(page, "Sat 3 January")).toBeVisible();
    await expect(panel(page)).toBeHidden();
    await row(page, "Sat 3 January").getByRole("cell").first().click();
    const over = page.locator("dialog:modal");
    await expect(over).toHaveAccessibleName("Sat 3 January");
    await over.getByLabel("Weight").fill("80.6");
    await over.getByLabel("Protein").fill("120");
    await save(page);
    await expect(over).toHaveCount(0);
    await expect(row(page, "Sat 3 January")).toContainText("120");
    const day = (name: string) => page.getByRole("button", { name });
    await expect(day("Sat 3 January")).toBeFocused();
    // The arrow keys only move, and Enter opens.
    await page.keyboard.press("ArrowDown");
    await expect(day("Fri 2 January")).toBeFocused();
    await expect(over).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(over).toHaveAccessibleName("Fri 2 January");
    await over.getByRole("button", { name: "Save and next day" }).click();
    await expect(over).toHaveAccessibleName("Sat 3 January");
    await page.keyboard.press("Escape");
    await expect(day("Sat 3 January")).toBeFocused();
    // A day with nothing logged opens too, and has a row to go back to.
    await page.getByLabel("Go to a date").fill("2025-12-24");
    await page.getByRole("button", { name: "Go", exact: true }).click();
    await expect(over).toHaveAccessibleName("Wed 24 December 2025");
    await page.keyboard.press("Escape");
    await expect(day("Wed 24 December 2025")).toBeFocused();
  });

  test("fits every page, with the longest dates and years of entries", async ({
    page,
  }) => {
    await page.clock.setFixedTime(on(247));
    const days = Array.from({ length: 700 }, (_, n) => ({
      ...{ date: date(n - 452), weight_kg: 110.4, kcal: 2140 },
      ...{ protein_g: 128, fat_g: 104, carbs_g: 210, fibre_g: 28 },
      ...(n % 10 === 5 && {
        ...{ waist_cm: 101.5, hip_cm: 110, right_upper_arm_cm: 103.3 },
        body_fat: [
          { method: "eye", device: "", low: 30, high: 35 },
          { method: "scale", device: "Gym", low: 31.5, high: 31.5 },
        ],
      }),
    }));
    await restore(page, {
      ...{ app: "trendline", format: 10, made: date(247), days },
      settings: {
        ...{ unit: "kg", length_unit: "cm", guess_kcal: null, plan: own },
        ...{ ...untouched, goals, macros, height_cm: 171 },
        sizes: {
          dress: "DE/NL",
          bra: "AU/NZ",
          trousers: "EU",
          shirt: "cm",
          jacket: "EU",
        },
      },
      weeks: [{ ...week(date(247)), types: dayTypes.usual_week }],
      ...{ calendar: { ...noCalendar, ...dayTypes }, renamed_scales: [] },
      home: ["weight", "tdee", "kcal", "waist_cm", "changes", "breaks"],
    });
    const names =
      "home days charts body plan settings backup import choose week past feedback";
    for (const width of [896, 942, 1199, 1200, 1280]) {
      await resize(page, { width, height: 940 });
      for (const name of names.split(" ")) {
        await page.goto(`/#${name}`);
        await expect(
          page.locator(`main[data-page="${name}"] .card`).first(),
        ).toBeVisible();
        if (name === "days") {
          await page.getByLabel("Go to a date").fill("2025-09-24");
          await page.getByRole("button", { name: "Go", exact: true }).click();
          await page.keyboard.press("Escape");
        }
        const tooWide = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll("main *")]
            // Firefox counts the space that a file's name could need.
            .filter((each) => !each.closest(".plot, .unseen, .widest, [type=file]"))
            .filter(
              (each) => each.clientWidth && each.scrollWidth > each.clientWidth + 1,
            )
            .map((each) =>
              `${each.className || each.tagName}: ${each.textContent}`.slice(0, 60),
            ),
        );
        expect(tooWide, `${name} at ${width}`).toEqual([]);
      }
    }
  });

  test("chooses a chart above it, as there's no room for the list", async ({
    page,
  }) => {
    await begin(page, entries(40));
    await page.goto("/#charts");
    await page.getByLabel("Chart", { exact: true }).selectOption("Calories");
    await page.getByLabel("Time", { exact: true }).selectOption("4 weeks");
    await expect(card(page, "Calories").locator(".figure")).toHaveText("2,100 kcal");
    await expect(card(page, "Calories").locator(".facts")).toBeVisible();
    const { width = 0 } = (await page.locator(".plot").boundingBox()) ?? {};
    expect(width).toBeGreaterThan(600);
    // The list has the one they chose, once there's room for it.
    await resize(page, { width: 1200, height: 940 });
    const list = page.getByRole("group", { name: "Chart" });
    await expect(list.getByRole("button", { pressed: true })).toHaveText(/^Calories/);
  });
});
