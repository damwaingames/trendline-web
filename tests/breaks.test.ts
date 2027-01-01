import { expect, type Page, test } from "@playwright/test";
import {
  card,
  comeBack,
  csv,
  database,
  date,
  dialog,
  download,
  type Entry,
  importPicker,
  noCalendar,
  on,
  openBackup,
  openImport,
  own,
  restore,
  untouched,
} from "./app";

const TDEE = 2500;
/** Someone who eats 600 kcal under their TDEE until a day, apart from on some days. */
function eating(until: number, more: Record<number, number> = {}): Entry[] {
  let kg = 90;
  return Array.from({ length: until }, (_, day) => {
    const kcal = more[day] ?? TDEE - 600 + [-90, 60, 130, -40, 20, -120, 40][day % 7];
    const weighed = kg + (day % 2 ? 0.3 : -0.3);
    kg += (kcal - TDEE) / 7700;
    return { date: date(day), weight_kg: Math.round(weighed * 10) / 10, kcal };
  });
}
/** What someone eats on each day of a break. */
const rest = (first: number, last: number, kcal = TDEE): Record<number, number> =>
  Object.fromEntries(
    Array.from({ length: last - first + 1 }, (_, n) => [
      first + n,
      kcal + (n % 3) * 60 - 60,
    ]),
  );

const week = (start: number, kcal: number, goal = "lose") => ({
  goal,
  ...(goal !== "stay" && { rate: 0.5 }),
  start: date(start),
  since: date(start),
  kcal,
  days: Array(7).fill(kcal),
  floor_kcal: 1500,
  limit: null,
  without_kcal: kcal,
  change_kg: -0.4,
});

/** Someone who's set up, with only this saved. */
async function open(page: Page, day: number, changes: object = {}) {
  await page.clock.setFixedTime(on(day));
  await restore(page, {
    app: "trendline",
    format: 10,
    made: date(day),
    settings: {
      unit: "kg",
      length_unit: "cm",
      guess_kcal: null,
      plan: own,
      ...untouched,
    },
    days: [],
    weeks: [],
    calendar: noCalendar,
    renamed_scales: [],
    home: ["weight"],
    ...changes,
  });
}

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).click();
const question = (page: Page) => page.getByRole("region", { name: /^It looks like/ });
const breaks = async (page: Page) => (await database(page)).calendar?.breaks;
const notBreaks = async (page: Page) => (await database(page)).calendar?.not_breaks;

/** Imports these from a file, and waits until it's done. */
async function bringIn(page: Page, days: Entry[]) {
  await openImport(page);
  const rows = days.map(({ date, weight_kg, kcal }) => `${date},${weight_kg},${kcal}`);
  await importPicker(page).setInputFiles(
    csv(["date,weight_kg,kcal", ...rows].join("\n")),
  );
  const add = page.getByRole("button", { name: "Import", exact: true });
  const done = page.getByRole("link", { name: "See your entries" });
  await expect(add.or(done)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await expect(done).toBeVisible();
}

test("asks about a break after an import, and only saves it after a yes", async ({
  page,
}) => {
  await open(page, 120);
  // One big day just before it doesn't hide it.
  await bringIn(page, eating(120, { 52: 4500, ...rest(56, 69) }));
  await expect(question(page)).toHaveAccessibleName(
    "It looks like you ate more from Mon 2 March to Sun 15 March. Was that a break?",
  );
  expect(await breaks(page)).toEqual([]);
  await press(page, "Yes");
  await expect(page.getByText("Saved your break from Mon 2 March")).toBeFocused();
  await expect(question(page)).toBeHidden();
  expect(await breaks(page)).toEqual([{ first: date(56), last: date(69) }]);
  expect(await notBreaks(page)).toEqual([]);
});

test("never asks again about one that wasn't a break", async ({ page }) => {
  const days = eating(120, rest(56, 69));
  await open(page, 120, { days: days.slice(0, 100) });
  await openBackup(page);
  const { text: before } = await download(page);
  await bringIn(page, days);
  await press(page, "No");
  await expect(page.getByText("won't ask about that again")).toBeFocused();
  await expect(question(page)).toBeHidden();
  expect(await breaks(page)).toEqual([]);

  await page.reload();
  await bringIn(page, days);
  await expect(question(page)).toBeHidden();

  await openBackup(page);
  const { text: after } = await download(page);
  for (const backup of [before, after]) {
    await restore(page, backup);
    await bringIn(page, days);
    await expect(question(page)).toBeHidden();
  }
});

test("saves a break on other dates, and doesn't ask about the first ones again", async ({
  page,
}) => {
  await open(page, 120);
  await bringIn(page, eating(120, rest(56, 69)));
  await press(page, "Yes, on other dates");
  const [first, last] = [
    dialog(page).getByLabel("First day"),
    dialog(page).getByLabel("Last day"),
  ];
  await expect(first).toHaveValue(date(56));
  await expect(last).toHaveValue(date(69));
  await first.fill(date(40));
  await last.fill(date(50));
  await press(page, "Save");
  await expect(page.getByText("Saved your break from Sat 14 February")).toBeFocused();
  await expect(question(page)).toBeHidden();
  expect(await breaks(page)).toEqual([{ first: date(40), last: date(50) }]);
});

const three = () =>
  eating(200, { ...rest(40, 50), ...rest(90, 103), ...rest(150, 160) });

test("asks about several at once, and saves the ones that were", async ({ page }) => {
  await open(page, 200);
  await bringIn(page, three());
  const ticks = question(page).getByRole("checkbox");
  await expect(ticks).toHaveCount(3);
  await expect(question(page)).toHaveAccessibleName(/Were any of these breaks\?$/);
  // The newest is first, as it's what decides when the next is suggested.
  await expect(ticks.first()).toHaveAccessibleName(/^Thu 4 June to Sun 14 June/);
  await press(page, "Save");
  await expect(page.getByText("Tick any that were breaks")).toBeVisible();
  expect(await breaks(page)).toEqual([]);
  await ticks.nth(1).check();
  await press(page, "Save");
  await expect(page.getByText("Saved your break from Sun 5 April")).toBeFocused();
  await expect(question(page)).toBeHidden();
  expect(await breaks(page)).toEqual([{ first: date(90), last: date(103) }]);
  expect(await notBreaks(page)).toEqual([
    { first: date(40), last: date(50) },
    { first: date(150), last: date(160) },
  ]);
  await bringIn(page, three());
  await expect(question(page)).toBeHidden();
});

test("doesn't ask about a time that has a break in the file", async ({ page }) => {
  await open(page, 200);
  // Theirs starts and ends a day before the one it would ask about.
  const until = (day: string) => (day === date(89) ? date(102) : "");
  const rows = three().map((day) =>
    [day.date, day.weight_kg, day.kcal, until(day.date)].join(","),
  );
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(["date,weight_kg,kcal,break_until", ...rows].join("\n")),
  );
  await press(page, "Import");
  await expect(question(page).getByRole("checkbox")).toHaveCount(2);
  await expect(question(page)).not.toContainText("April");
});

const suggestion = (page: Page) => page.getByText(/weeks of losing weight/);

test("points to a likely break when it suggests one, and says what a yes changes", async ({
  page,
}) => {
  await open(page, 120, { days: eating(120, rest(56, 69)), weeks: [week(119, 1900)] });
  await expect(suggestion(page)).toContainText("That's 17 weeks");
  const { weeks, days } = await database(page);
  await page.getByRole("link", { name: "Check the dates" }).click();
  await expect(question(page)).toContainText("after 17 weeks");
  await expect(question(page)).toContainText("Mon 8 June");
  await press(page, "Yes");
  await expect(page.getByText("Saved your break")).toBeFocused();
  expect(await database(page)).toMatchObject({ weeks, days });

  await page.goto("/#home");
  await expect(card(page, "This week's target")).toContainText("1,900 kcal a day");
  await expect(suggestion(page)).toBeHidden();
  for (const [day, isDue] of [
    [153, false],
    [154, true],
  ] as const) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page);
    await expect(suggestion(page)).toBeVisible({ visible: isDue });
  }
  await expect(page.getByRole("link", { name: "Check the dates" })).toBeHidden();
});

test("doesn't say they may have had one, if it was before their last break", async ({
  page,
}) => {
  await open(page, 200, {
    days: eating(200, rest(56, 69)),
    calendar: { ...noCalendar, breaks: [{ first: date(100), last: date(106) }] },
  });
  await expect(suggestion(page)).toContainText("That's 13 weeks");
  await expect(page.getByRole("link", { name: "Check the dates" })).toBeHidden();
  await page.goto("/#plan");
  await expect(question(page)).toContainText("Mon 2 March");
});

const settings = { unit: "kg", length_unit: "cm", guess_kcal: null, ...untouched };
/** What they ate on some days, if it wasn't a break. */
type Case = {
  day?: number;
  more?: Record<number, number>;
  /** The days they didn't log. */
  missing?: number[];
  [changes: string]: unknown;
};
const nobody: Record<string, Case> = {
  "on a supervised diet": {
    settings: { ...settings, plan: { kind: "supervised", kcal: 800 } },
  },
  "staying the same": {
    settings: { ...settings, plan: { kind: "own", goal: "stay", floor_kcal: 1500 } },
  },
  "gaining weight": { settings: { ...settings, plan: { ...own, goal: "gain" } } },
  "with a break saved then": {
    calendar: { ...noCalendar, breaks: [{ first: date(69), last: date(80) }] },
  },
  "who had a target to stay the same then": { weeks: [week(56, 2500, "stay")] },
  "about more than a year ago": { day: 440 },
  "after a few big days": {
    more: { 56: 4500, 57: 4500, 59: 4500, 61: 4500 },
  },
  "with big weekends, who didn't log the week between two": {
    more: Object.fromEntries(
      Array.from({ length: 120 }, (_, day) => day)
        .filter((day) => day % 7 > 4)
        .map((day) => [day, 2400]),
    ),
    missing: [56, 57, 58, 59, 60],
  },
  "who slowly ate more": {
    more: Object.fromEntries(
      Array.from({ length: 60 }, (_, n) => [60 + n, TDEE - 600 + n * 10]),
    ),
  },
  "who eats the same all year": { more: rest(0, 119) },
};
for (const [
  who,
  { day = 120, more = rest(56, 69), missing = [], ...changes },
] of Object.entries(nobody)) {
  test(`doesn't ask someone ${who}`, async ({ page }) => {
    await open(page, day, changes);
    await bringIn(
      page,
      eating(120, more).filter((_, day) => !missing.includes(day)),
    );
    await expect(question(page)).toBeHidden();
    await page.goto("/#plan");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(question(page)).toBeHidden();
  });
}

test("only answers what they can see, if another tab changes something first", async ({
  page,
  context,
}) => {
  await open(page, 200, { days: three() });
  await page.goto("/#plan");
  await question(page).getByRole("checkbox").first().check();

  const other = await context.newPage();
  await other.clock.setFixedTime(on(200));
  await other.goto("/#plan");
  await question(other).getByRole("checkbox").nth(1).check();
  await question(other).getByRole("checkbox").nth(2).check();
  await other.getByRole("button", { name: "Other dates" }).first().click();
  await dialog(other).getByLabel("First day").fill(date(148));
  await dialog(other).getByRole("button", { name: "Save" }).click();
  await expect(other.getByText("Saved your break from")).toBeFocused();
  const saved = [{ first: date(148), last: date(160) }];
  expect(await breaks(other)).toEqual(saved);

  await press(page, "Save");
  await expect(page.getByText("Something here has changed")).toBeFocused();
  expect(await breaks(page)).toEqual(saved);
  await expect(question(page).getByRole("checkbox", { checked: true })).toHaveCount(0);
  await press(page, "None of them");
  await expect(page.getByText("won't ask about those again")).toBeFocused();

  await press(other, "Save");
  await expect(other.getByText("nothing left to ask about")).toBeFocused();
  expect(await breaks(page)).toEqual(saved);
});

for (const how of ["moved", "removed"]) {
  test(`doesn't ask about a break they've ${how}`, async ({ page }) => {
    await open(page, 120, { days: eating(120, rest(56, 69)) });
    await page.goto("/#plan");
    await press(page, "Yes");
    await page.getByRole("button", { name: /^Mon 2 March to/ }).click();
    if (how === "moved") {
      await dialog(page).getByLabel("First day").fill(date(20));
      await dialog(page).getByLabel("Last day").fill(date(30));
      await press(page, "Save");
    } else {
      await press(page, "Remove");
      await press(page, "Remove");
    }
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByRole("button", { name: /^Mon 2 March to/ })).toBeHidden();
    await expect(question(page)).toBeHidden();
    await expect(page.getByText("Saved your break from Mon 2 March")).toBeHidden();
  });
}

for (const how of ["said yes to", "added"]) {
  test(`doesn't suggest one again that they turned down, if they've ${how} one from long before`, async ({
    page,
  }) => {
    await open(page, 160, {
      days: eating(160, rest(56, 69)),
      calendar: { ...noCalendar, turned_down: date(150) },
    });
    await expect(suggestion(page)).toBeHidden();
    await page.goto("/#plan");
    if (how === "added") {
      await press(page, "Add a break");
      await dialog(page).getByLabel("First day").fill(date(56));
      await dialog(page).getByLabel("Last day").fill(date(69));
      await press(page, "Save");
    } else {
      await press(page, "Yes");
    }
    await expect(page.getByText("Saved your break")).toBeVisible();
    await page.goto("/#home");
    await expect(card(page, "Trend weight")).toBeVisible();
    await expect(suggestion(page)).toBeHidden();
  });
}

test("can be answered by keyboard, and says what was done", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await open(page, 200, { days: three() });
  await page.goto("/#plan");
  const keys = async (...all: string[]) => {
    for (const key of all) await page.keyboard.press(key);
  };
  const says = page.getByRole("status").filter({ hasText: /\S/ });
  const button = (name: string) => question(page).getByRole("button", { name });
  await button("Other dates").first().focus();
  await keys("Enter");
  await expect(dialog(page).getByLabel("First day")).toBeFocused();
  await keys("Escape");
  await expect(button("Other dates").first()).toBeFocused();
  await button("Save").focus();
  await keys("Enter");
  await expect(says.filter({ hasText: "Tick any" })).toBeVisible();
  await question(page).getByRole("checkbox").first().focus();
  await keys("Space");
  await expect(says.filter({ hasText: "Tick any" })).toBeHidden();
  await expect(says).toContainText("Mon 7 September");
  await keys("Tab", "Tab", "Tab", "Tab", "Tab", "Tab");
  await expect(button("Save")).toBeFocused();
  await keys("Enter");
  await expect(page.getByText("Saved your break from Thu 4 June")).toBeFocused();
});

test("fits a narrow phone with text at 200%, in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const fits = async () => {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
      // Some phones have wider letters than the font here.
      document.body.style.letterSpacing = "0.08em";
    });
    const wide = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll("main *")]
        .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth)
        .map((one) => one.className || one.tagName),
    );
    expect(wide).toEqual([]);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await open(page, 200, { days: three() });
    await expect(page.getByRole("link", { name: "Check the dates" })).toBeVisible();
    await page.goto("/#plan");
    await expect(question(page)).toBeVisible();
    await fits();
    await open(page, 120, { days: eating(120, rest(56, 69)) });
    await page.goto("/#plan");
    await expect(question(page).getByRole("button")).toHaveCount(3);
    await fits();
  }
});
