import { expect, type Page, test } from "@playwright/test";
import {
  card,
  chooseHome,
  comeBack,
  database,
  date,
  dialog,
  type Entry,
  noCalendar,
  offer,
  on,
  own,
  problems,
  restore,
  untouched,
} from "./app";

/** Losing half a kilo a week on 2,100 kcal, up to the day before one. */
const losing = (until: number): Entry[] =>
  Array.from({ length: until + 1 }, (_, day) => ({
    date: date(day),
    weight_kg: 90 - day / 14 + (day % 2 ? 0.2 : -0.2),
    kcal: day < until ? 2100 : null,
  }));
const settings = {
  unit: "kg",
  length_unit: "cm",
  guess_kcal: null,
  plan: own,
  ...untouched,
};
const week = (start: number, kcal: number) => ({
  goal: "lose",
  rate: 0.5,
  start: date(start),
  since: date(start),
  kcal,
  days: Array(7).fill(kcal),
  floor_kcal: 1500,
  limit: null,
  without_kcal: kcal,
  change_kg: -0.4,
});
const planned = {
  ...noCalendar,
  day_types: [{ name: "Gym", extra_kcal: 350 }],
  usual_week: ["Gym", "", "Gym", "", "", "", ""],
  changed: [{ date: date(50), type: "Gym" }],
  breaks: [{ first: date(60), last: date(73) }],
};

/** Someone with all of this saved, opening the app on a day. */
async function open(page: Page, day: number, changes: object = {}) {
  await page.clock.setFixedTime(on(day));
  await restore(page, {
    app: "trendline",
    format: 10,
    made: date(day),
    settings,
    days: losing(day),
    weeks: [],
    calendar: noCalendar,
    renamed_scales: [],
    home: ["weight"],
    ...changes,
  });
}
async function goTo(page: Page, where: "home" | "plan" | "week" | "past") {
  await page.goto(`/#${where}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
}
const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).click();
/** What a screen reader is told, apart from where focus is. */
const announced = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const kept = async (page: Page) => (await database(page)).calendar;

test("plans nothing on a supervised diet, and keeps what they had for later", async ({
  page,
}) => {
  const weeks = [week(88, 2000)];
  await open(page, 90, { calendar: { ...planned, breaks: [] }, weeks });
  const main = page.getByRole("main");
  await expect(main).toContainText("weeks of losing weight");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "medical supervision" }).check();
  await page.getByLabel("Daily target from your care team").fill("800");
  await press(page, "Save");
  await expect(card(page, "This week's target")).toContainText("800 kcal a day");
  await expect(main).not.toContainText(/break|Gym|Today:/);
  await page.getByRole("link", { name: "Logged days" }).click();
  await expect(page.getByRole("link", { name: /would have said/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /past week/ })).toBeHidden();
  for (const where of ["plan", "week"] as const) {
    await goTo(page, where);
    await expect(main).toContainText("Your care team sets your targets");
    await expect(main.getByRole("button")).toHaveCount(0);
  }

  await page.goto("/#settings");
  await expect(page.getByRole("link", { name: "Day types and breaks" })).toBeHidden();
  await page.getByRole("checkbox", { name: "medical supervision" }).uncheck();
  await page.getByRole("radio", { name: "Lose weight" }).check();
  await page.getByRole("radio", { name: "0.5% a week" }).check();
  await press(page, "Save");
  await expect(offer(page)).toContainText("Gym");
  expect(await kept(page)).toEqual({ ...planned, breaks: [] });
  expect((await database(page)).weeks).toEqual(weeks);
});

test("suggests a break once, then not until they've had one and need another", async ({
  page,
}) => {
  await open(page, 83);
  const suggestion = page.getByText(/weeks of losing weight/);
  await expect(suggestion).toBeHidden();
  await open(page, 84);
  await expect(suggestion).toBeVisible();
  await press(page, "No break for now");
  await expect(suggestion).toBeHidden();
  await expect(offer(page).getByRole("heading")).toBeFocused();
  for (const day of [85, 112, 200]) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page, losing(day));
    await expect(card(page, "Trend weight")).toBeVisible();
    await expect(suggestion).toBeHidden();
  }
  await goTo(page, "plan");
  await press(page, "Add a break");
  await page.getByLabel("First day").fill(date(100));
  await press(page, "Save");
  // It's two weeks if they don't say, so 86 days ago.
  await expect(announced(page)).toContainText("Wed 15 April to Tue 28 April");
  await goTo(page, "home");
  await expect(suggestion).toContainText("That's 12 weeks");
});

test("stays at the breaks they chose for the main screen after turning one down", async ({
  page,
}) => {
  await open(page, 84);
  await chooseHome(page, ["weight", "breaks"]);
  await page.reload();
  // It isn't in the target's card as well, before or after there's one for this week.
  const suggestion = page.getByText(/weeks of losing weight/);
  await expect(suggestion).toHaveCount(1);
  await press(page, "Accept");
  await expect(card(page, "This week's target")).toBeVisible();
  await expect(suggestion).toHaveCount(1);
  await press(page, "No break for now");
  await expect(card(page, "Breaks").getByRole("heading")).toBeFocused();
});

test("suggests the next break if the last one was only added after turning it down", async ({
  page,
}) => {
  await open(page, 84);
  const suggestion = page.getByText(/weeks of losing weight/);
  await press(page, "No break for now");
  await goTo(page, "plan");
  await press(page, "Add a break");
  await page.getByLabel("First day").fill(date(60));
  await press(page, "Save");
  await expect(dialog(page)).toBeHidden();
  await goTo(page, "home");
  for (const [day, isDue] of [
    [157, false],
    [158, true],
  ] as const) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page, losing(day));
    await expect(card(page, "Trend weight")).toBeVisible();
    await expect(suggestion).toBeVisible({ visible: isDue });
  }
});

test("shows a break and where to change it before there's a target", async ({
  page,
}) => {
  await open(page, 10, {
    calendar: { ...planned, breaks: [{ first: date(5), last: date(15) }] },
  });
  const target = card(page, "This week's target");
  await expect(target).toContainText("The first one can start on");
  await expect(target).toContainText("You're on a break until Tue 20 January");
  await target.getByRole("link", { name: "Day types and breaks" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Day types and breaks",
  );
});

test("says what today was accepted as, until they accept a change to it", async ({
  page,
}) => {
  // Mon 2 March, which is usually Gym.
  await open(page, 56, { calendar: planned });
  const target = card(page, "This week's target");
  const today = target.locator("p", { hasText: "Today:" });
  await press(page, "Accept");
  await expect(today).toContainText("Gym");
  // When the break starts, not in a week.
  await expect(target).toContainText("The next one is due on Fri 6 March.");
  const gym = await today.innerText();
  await goTo(page, "plan");
  await press(page, /^Mon 2 March/);
  await dialog(page).getByRole("radio", { name: "Plain day" }).check();
  await press(page, "Save");
  await expect(dialog(page)).toBeHidden();
  await goTo(page, "home");
  await expect(today).toHaveText(gym);
  await press(page, "Accept");
  await expect(today).not.toContainText("Gym");
});

test("refuses a break that overlaps another or ends before it starts", async ({
  page,
}) => {
  await open(page, 30, { calendar: planned });
  await goTo(page, "plan");
  await press(page, "Add a break");
  const [first, last] = [page.getByLabel("First day"), page.getByLabel("Last day")];
  for (const [from, to, wrong] of [
    [date(47), "", first],
    [date(73), date(80), first],
    [date(20), date(19), last],
    ["", "", first],
  ] as const) {
    await first.fill(from);
    await last.fill(to);
    await expect(announced(page)).toHaveCount(0);
    await last.press("Enter");
    await expect(wrong).toBeFocused();
    await expect(announced(page)).toHaveText(await problems(page).innerText());
  }
  await first.fill(date(46));
  await press(page, "Save");
  expect(await kept(page)).toEqual({
    ...planned,
    breaks: [{ first: date(46), last: date(59) }, ...planned.breaks],
  });
});

test("keeps what two tabs change at once, and refuses what no longer fits", async ({
  page,
  context,
}) => {
  await open(page, 30, { calendar: planned });
  await goTo(page, "plan");
  await press(page, /^Wed 4 February/);
  const other = await context.newPage();
  await other.clock.setFixedTime(on(30));
  await other.goto("/#plan");
  await press(other, "Add a break");
  await other.getByLabel("First day").fill(date(20));
  await press(other, "Save");
  await expect(dialog(other)).toBeHidden();
  await dialog(page).getByRole("radio", { name: "Plain day" }).check();
  await press(page, "Save");
  await expect(dialog(page)).toBeHidden();
  const both = {
    ...planned,
    changed: [{ date: date(30), type: "" }, ...planned.changed],
    breaks: [{ first: date(20), last: date(33) }, ...planned.breaks],
  };
  expect(await kept(page)).toEqual(both);

  // The other tab still has the dialog open for a break that would now overlap.
  await press(other, "Add a break");
  await press(page, "Add a break");
  for (const tab of [page, other]) await tab.getByLabel("First day").fill(date(40));
  await press(page, "Save");
  await expect(dialog(page)).toBeHidden();
  await press(other, "Save");
  await expect(announced(other)).toHaveText(/^This overlaps another break/);
  expect(await kept(page)).toMatchObject({ breaks: { length: 3 } });
  // It's read the other one by now, so it can say which.
  await press(other, "Save");
  await expect(problems(other)).toHaveText(
    "This overlaps your break from Sat 14 February to Fri 27 February.",
  );
  await press(other, "Cancel");

  // Now it's choosing a day type that's gone.
  await press(other, /^Thu 5 February/);
  await dialog(other).getByRole("radio", { name: "Gym" }).check();
  await press(page, /^Gym/);
  await press(page, "Remove");
  await press(page, "Remove");
  await expect(dialog(page)).toBeHidden();
  const without = await kept(page);
  await press(other, "Save");
  await expect(announced(other)).toHaveText(/^Gym isn't one of your day types/);
  await expect(dialog(other).getByRole("radio", { name: "Gym" })).toHaveCount(0);
  expect(await kept(page)).toEqual(without);
});

test("asks again if another tab moves a day type before they accept", async ({
  page,
  context,
}) => {
  await open(page, 56, { calendar: { ...planned, breaks: [] } });
  await expect(offer(page)).toContainText("Gym");
  const other = await context.newPage();
  await other.clock.setFixedTime(on(56));
  await other.goto("/#plan");
  await press(other, /^Gym/);
  // The average and each kind of day stay the same.
  await dialog(other).getByRole("checkbox", { name: "Wednesday" }).uncheck();
  await dialog(other).getByRole("checkbox", { name: "Friday" }).check();
  await press(other, "Save");
  await expect(dialog(other)).toBeHidden();
  await press(page, "Accept");
  await expect(page.getByText(/^This has changed since/)).toBeFocused();
  expect((await database(page)).weeks).toEqual([]);
});

test("keeps the days a type is on when it's renamed", async ({ page }) => {
  await open(page, 30, { calendar: planned });
  await goTo(page, "plan");
  await press(page, /^Gym/);
  await page.getByLabel("Name").fill("Lifting");
  await press(page, "Save");
  await expect(dialog(page)).toBeHidden();
  expect(await kept(page)).toEqual({
    ...planned,
    day_types: [{ name: "Lifting", extra_kcal: 350 }],
    usual_week: ["Lifting", "", "Lifting", "", "", "", ""],
    changed: [{ date: date(50), type: "Lifting" }],
  });
});

test("gives nobody a past week from before the three-week wait is over", async ({
  page,
}) => {
  // They logged food for months, but only started weighing themselves last week.
  const days = losing(60).map((day, n) => (n < 53 ? { ...day, weight_kg: null } : day));
  await open(page, 60, { days });
  await goTo(page, "week");
  await page.getByLabel("First day of the week").fill(date(58));
  await press(page, "Work it out");
  await expect(problems(page)).toContainText("three weeks");
  await expect(page.getByRole("button", { name: "Accept" })).toBeHidden();
});

test("asks again if a past week changes in another tab before it's accepted", async ({
  page,
}) => {
  await open(page, 60);
  await goTo(page, "week");
  await page.getByLabel("First day of the week").fill(date(50));
  await press(page, "Work it out");
  await expect(page.locator(".figure")).toBeVisible();
  await comeBack(page, [{ date: date(45), weight_kg: 80, kcal: 6000 }]);
  await press(page, "Accept");
  // Focus stays on the question, so its name has to say why it's asked again.
  const question = page.getByRole("region", { name: /^This has changed since/ });
  await expect(question).toBeFocused();
  expect((await database(page)).weeks).toEqual([]);
  await press(page, "Accept");
  await expect(page.getByText(/^Accepted/)).toBeFocused();
  expect((await database(page)).weeks).toHaveLength(1);
});

test("says a DEXA was before their first weigh-in only if it was", async ({ page }) => {
  const dexa = { method: "dexa", device: "", low: 30, high: 30 };
  for (const [first, isBefore] of [
    [0, false],
    [15, true],
  ] as const) {
    const days = losing(60).map((day, n) => ({
      ...day,
      weight_kg: n < first ? null : day.weight_kg,
      body_fat: n === 10 ? [dexa] : [],
    }));
    await open(page, 60, { days });
    await goTo(page, "week");
    await page.getByLabel("First day of the week").fill(date(50));
    await press(page, "Work it out");
    await page.getByText("Based on your TDEE and DEXA").click();
    await expect(page.getByText("before your first weigh-in")).toBeVisible({
      visible: isBefore,
    });
  }
});

test("says how a past week looked then: its goals and break, not today's", async ({
  page,
}) => {
  const dexa = (percent: number) => [
    { method: "dexa", device: "", low: percent, high: percent },
  ];
  // The numbers are what the terminal app gives for the same entries.
  const scans: Record<number, unknown[]> = { 10: dexa(30), 95: dexa(25) };
  const days = losing(100).map((day, n) => ({ ...day, body_fat: scans[n] ?? [] }));
  const goals = { weight_kg: 70, bmi: null, body_fat: { low: 20, high: 22 } };
  const due = page.getByText("12 weeks without a break");
  // They said no to a break after that week, then before it.
  for (const [no, isDue] of [
    [97, true],
    [88, false],
  ] as const) {
    const calendar = { ...noCalendar, turned_down: date(no) };
    await open(page, 100, { days, calendar, settings: { ...settings, goals } });
    await expect(card(page, "Goals")).not.toContainText("73.1 to 77.9 kg");
    await goTo(page, "week");
    await page.getByLabel("First day of the week").fill(date(90));
    await press(page, "Work it out");
    const then = page.getByRole("region", { name: "Sun 5 April to Sat 11 April" });
    await expect(then).toContainText("73.1 to 77.9 kg");
    await expect(due).toBeVisible({ visible: isDue });
  }
});

test("shows the same on the page that's only for looking, whatever's planned", async ({
  page,
}) => {
  const look = async () => {
    await goTo(page, "past");
    await press(page, "Show the weeks");
    return page.getByRole("main").innerText();
  };
  await open(page, 60);
  const before = await look();
  const breaks = [{ first: date(30), last: date(43) }];
  await open(page, 60, { calendar: { ...planned, breaks } });
  expect(await look()).toBe(before);
  expect((await database(page)).weeks).toEqual([]);
});

test("can all be done by keyboard, and says what was done once each dialog closes", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await open(page, 60);
  const keys = async (...all: string[]) => {
    for (const key of all) await page.keyboard.press(key);
  };
  await goTo(page, "plan");
  await page.getByRole("button", { name: "Add a day type" }).press("Enter");
  await expect(dialog(page).getByLabel("Name")).toBeFocused();
  await keys("Enter");
  await expect(announced(page)).toHaveCount(2);
  await expect(dialog(page).getByLabel("Name")).toBeFocused();
  await page.keyboard.type("Gym");
  await keys("Tab");
  await page.keyboard.type("350");
  await keys("Tab", "Tab", "Space");
  const usual = page.getByRole("group", { name: "Usually on" });
  await expect(usual.getByRole("checkbox", { name: "Tuesday" })).toBeChecked();
  await keys("Enter");
  await expect(announced(page)).toHaveText("Saved Gym.");
  await expect(page.getByRole("button", { name: "Add a day type" })).toBeFocused();

  const row = page.getByRole("button", { name: "Sat 7 March" });
  await row.press("Enter");
  await expect(dialog(page)).toHaveAccessibleName("Sat 7 March");
  await keys("ArrowDown", "Enter");
  await expect(announced(page)).toHaveText("Sat 7 March is now Gym.");
  await expect(row).toBeFocused();
  await expect(row).toContainText("Gym");

  await page.getByRole("button", { name: /^Gym/ }).press("Enter");
  const remove = dialog(page).getByRole("button", { name: "Remove" });
  await remove.press("Enter");
  await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
  await keys("Enter");
  await expect(remove).toBeFocused();
  await keys("Enter", "Shift+Tab", "Enter");
  await expect(announced(page)).toHaveText("Removed Gym.");
  await expect(page.getByRole("button", { name: "Add a day type" })).toBeFocused();

  await goTo(page, "week");
  const start = page.getByLabel("First day of the week");
  await start.fill(date(20));
  await start.press("Enter");
  await expect(start).toBeFocused();
  await expect(announced(page)).toContainText("food on");
  await start.fill(date(40));
  await start.press("Enter");
  await expect(page.getByRole("region", { name: /^Sat 14 February to/ })).toBeFocused();
  await page.getByRole("button", { name: "Accept" }).press("Enter");
  await expect(page.getByText(/^Accepted/)).toBeFocused();
});

test("fits a narrow phone with text at 200%", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const name = "Climbing at the new wall, then swimming";
  const long = "x".repeat(60);
  await open(page, 90, {
    weeks: [week(77, 21000), week(84, 22000)],
    calendar: {
      ...noCalendar,
      day_types: [
        { name, extra_kcal: 1000 },
        { name: long, extra_kcal: 1000000 },
      ],
      usual_week: [name, long, name, "", name, name, ""],
      changed: [{ date: "2026-11-25", type: long }],
      breaks: [{ first: "2025-09-24", last: "2025-10-07" }],
    },
  });
  const fits = async (where: string) => {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
      // Some phones have wider letters than the font here.
      document.body.style.letterSpacing = "0.08em";
    });
    const wide = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          "dialog, .card, .field, .box, label, button, a, li",
        ),
      ]
        .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth)
        .map((one) => one.className || one.tagName),
    );
    expect(wide, where).toEqual([]);
  };
  await expect(page.getByText(/weeks of losing weight/)).toBeVisible();
  await fits("home");
  await goTo(page, "plan");
  await fits("plan");
  for (const button of [
    new RegExp(`^${name}`),
    /^Mon 30 March/,
    "Change another date",
    /^Wed 24 September/,
  ]) {
    await press(page, button);
    await expect(dialog(page)).toBeVisible();
    await fits(String(button));
    await page.keyboard.press("Escape");
  }
  await goTo(page, "week");
  await page.getByLabel("First day of the week").fill(date(20));
  await press(page, "Work it out");
  await expect(problems(page)).toBeVisible();
  await fits("a week that can't be worked out");
  await page.getByLabel("First day of the week").fill(date(82));
  await press(page, "Work it out");
  await expect(page.getByText("If you accept this:")).toBeVisible();
  await fits("a past week");
});
