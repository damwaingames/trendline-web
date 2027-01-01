import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  chooseHome,
  comeBack,
  database,
  date,
  type Entry,
  offer,
  on,
  untouched,
} from "./app";

/** The numbers are what the terminal app shows them. See scripts/plan.py. */
interface Week {
  start: string;
  kcal: number;
  days: number[];
  since: string;
  limit: string | null;
  without_kcal: number;
  change_kg: number;
  types: string[];
  /** The days from when it was given on aren't all the same. */
  varies: boolean;
  goal: string;
  macros: {
    protein: string;
    fat: string;
    /** One for the week, or one for each day from when it was given on. */
    carbs: string | string[];
    without_carbs: boolean;
  } | null;
}
interface Seen {
  accepted: Week | null;
  offer: Week | null;
  week: { date: string; type: string; usual: string; kcal: number | null }[];
  break:
    | { is: "on"; last: string }
    | { is: "planned"; first: string; last: string }
    | { is: "due"; weeks: number; overdue: boolean }
    | null;
  /** How far the target moved, and why. */
  changes: { by: number; why: string[] } | null;
  /** Since the last break that's over. */
  weeks_since: number | null;
}
type Action = { seen: Seen } & (
  | { do: "accept" }
  | { do: "set type"; name: string; extra_kcal: number; weekdays: number[] }
  | { do: "remove type"; name: string }
  | { do: "change day"; date: string; type: string | null }
  | { do: "set break"; first: string; last: string; was: string | null }
  | { do: "remove break"; first: string }
  | {
      do: "past week";
      start: string;
      saves: boolean;
      says: { unfed: string[]; unweighed: boolean } | { week: Week; gone: string[] };
    }
  | { do: "aim"; goal: string; rate: number | null; floor_kcal: number }
);
interface Person {
  name: string;
  unit: "kg" | "lb";
  guess_kcal: number | null;
  goal_kg: number | null;
  aim: { goal: string; rate: number | null; floor_kcal: number };
  visits: { day: number; days: Entry[]; seen: Seen; actions: Action[] }[];
}

const file = new URL("plan.json", import.meta.url);
const { people }: { people: Person[] } = JSON.parse(readFileSync(file, "utf8"));

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const kcal = (value: number) => `${value.toLocaleString("en-GB")} kcal`;
const day = (text: string) =>
  new Date(text)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" })
    .replace(",", "");
const dialog = (page: Page) => page.getByRole("dialog");

const openPlan = async (page: Page) => {
  await page.goto("/#plan");
  await expect(card(page, "Day types")).toBeVisible();
};
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const pressIn = (page: Page, name: string) =>
  dialog(page).getByRole("button", { name, exact: true }).click();

/** Works out a past week, and says what that changes before it does. */
async function workOut(
  page: Page,
  { start, saves, says, seen }: Extract<Action, { do: "past week" }>,
  before: Seen,
) {
  await page.goto("/#week");
  await page.getByLabel("First day of the week").fill(start);
  await press(page, "Work it out");
  if ("unfed" in says) {
    const problem = page.locator(".problem");
    for (const date of says.unfed) await expect(problem).toContainText(day(date));
    await expect(problem).toContainText(says.unweighed ? "a weigh-in on" : "food on");
    await expect(page.getByRole("button", { name: "Accept" })).toBeHidden();
    return;
  }
  const found = page.getByRole("region", { name: new RegExp(`^${day(start)} to`) });
  await expect(found).toBeFocused();
  await checkWeek(found, says.week);
  if (!saves) {
    await press(page, "Cancel");
    return;
  }
  const changes = found.getByRole("listitem");
  for (const date of says.gone) {
    await expect(
      changes.filter({ hasText: `replaces your week from ${day(date)}` }),
    ).toHaveCount(1);
  }
  const [was, now] = [before, seen].map(({ accepted, offer }) => ({
    accepted: JSON.stringify(accepted && [accepted.start, accepted.kcal]),
    offer: offer && kcal(offer.kcal),
  }));
  await expect(changes.filter({ hasText: "the target you're on now" })).toHaveCount(
    was.accepted === now.accepted ? 0 : 1,
  );
  if (was.offer !== now.offer) {
    await expect(
      changes.filter({ hasText: "new target on the main screen" }),
    ).toHaveCount(1);
  }
  const saved = (await database(page)).weeks as Week[];
  await press(page, "Accept");
  await expect(page.getByText(/^Accepted/)).toBeFocused();
  const left = saved.filter(
    (week) => !says.gone.includes(week.start) && week.start !== start,
  );
  const { weeks } = await database(page);
  expect(weeks).toEqual(
    [...left, expect.objectContaining(kept(says.week))].sort((one, other) =>
      (one.start ?? start) < (other.start ?? start) ? -1 : 1,
    ),
  );
}

/** Does what they do, with the app's own buttons. */
async function act(page: Page, action: Exclude<Action, { do: "aim" }>, before: Seen) {
  if (action.do === "accept") {
    await page.goto("/#home");
    await press(page, "Accept");
    await expect(page.getByText(/^Accepted/)).toBeFocused();
    return;
  }
  if (action.do === "past week") return workOut(page, action, before);
  await openPlan(page);
  if (action.do === "change day") {
    const row = page.getByRole("button", { name: day(action.date) });
    if (await row.count()) await row.click();
    else {
      await press(page, "Change another date");
      await dialog(page).getByLabel("Date").fill(action.date);
    }
    const kind =
      action.type === null ? /^As usual/ : action.type || /(: plain|^Plain) day$/;
    await dialog(page).getByRole("radio", { name: kind }).check();
    await pressIn(page, "Save");
    await expect(dialog(page)).toBeHidden();
    return;
  }
  if (action.do === "set break" || action.do === "remove break") {
    const old = action.do === "set break" ? action.was : action.first;
    if (old) {
      await page.getByRole("button", { name: new RegExp(`^${day(old)} to`) }).click();
    } else await press(page, "Add a break");
    if (action.do === "set break") {
      await dialog(page).getByLabel("First day").fill(action.first);
      await dialog(page).getByLabel("Last day").fill(action.last);
      await pressIn(page, "Save");
    } else {
      await pressIn(page, "Remove");
      await pressIn(page, "Remove");
    }
    await expect(dialog(page)).toBeHidden();
    return;
  }
  const there = card(page, "Day types").getByRole("button", { name: action.name });
  if (action.do === "remove type") {
    await there.click();
    await pressIn(page, "Remove");
    await pressIn(page, "Remove");
  } else {
    if (await there.count()) await there.click();
    else await press(page, "Add a day type");
    await dialog(page).getByLabel("Name").fill(action.name);
    await dialog(page).getByLabel("Extra calories").fill(String(action.extra_kcal));
    for (const [n, name] of WEEKDAYS.entries()) {
      await dialog(page)
        .getByRole("checkbox", { name })
        .setChecked(action.weekdays.includes(n));
    }
    await pressIn(page, "Save");
  }
  await expect(dialog(page)).toBeHidden();
}

const listed = (where: Locator) =>
  where
    // Not any it offers instead.
    .locator(":scope > div > dl > div")
    .evaluateAll((rows) =>
      rows.map((row) => [...row.children].map((cell) => cell.textContent).join(": ")),
    );

/** What a week's card has under its calories. */
function rowsFor({ since, start, varies, types, days, macros }: Week): string[] {
  const rows = macros
    ? [`Protein: ${macros.protein} g`, `Fat: ${macros.fat} g or more`]
    : [];
  if (macros && !varies) rows.push(`Carbs: at most ${macros.carbs} g`);
  if (!varies) return rows;
  const gone = (Date.parse(since) - Date.parse(start)) / 864e5;
  const kinds = days.slice(gone).map((each, n) => ({
    each,
    text: `${types[gone + n] || "Plain days"}: ${kcal(each)}${macros ? `, at most ${macros.carbs[n]} g of carbs` : ""}`,
  }));
  kinds.sort((one, other) => other.each - one.each);
  return [...rows, ...new Set(kinds.map(({ text }) => text))];
}

async function checkWeek(where: Locator, week: Week) {
  await expect(where.locator(".figure")).toHaveText(
    `${kcal(week.kcal)} a day${week.varies ? " on average" : ""}`,
  );
  expect(await listed(where)).toEqual(rowsFor(week));
  await expect(where.getByText("alone use up")).toBeVisible({
    visible: Boolean(week.macros?.without_carbs),
  });
}

/** What the database should have for a week that the terminal app gave. */
const kept = ({ macros: _, varies: __, types, ...week }: Week) => ({
  ...week,
  ...(types.some(Boolean) && { types }),
});

const SAYS: [RegExp, (...parts: string[]) => string][] = [
  [/^Your break (.*)$/, (did) => `Your break ${did}.`],
  [/^Phase is now cutting$/, () => "Your goal is now to lose weight."],
  [/^Phase is now maintenance$/, () => "Your goal is now to stay about the same."],
  [/^Phase is now bulking$/, () => "Your goal is now to gain weight."],
  [/^Rate is now (.*)$/, (rate) => `Your rate is now ${rate} a week.`],
  [/^Floor is now (.*)$/, (to) => `Your calorie floor is now ${kcal(Number(to))}.`],
  [/^Day types changed$/, () => "Your day types changed."],
  [
    /^TDEE estimate (rose|fell) by (.*)$/,
    (way, by) =>
      `Your TDEE estimate went ${way === "rose" ? "up" : "down"} by ${kcal(Number(by))}.`,
  ],
  [/^Held to 150 a week$/, () => "It can change by at most 150 kcal a week."],
  [
    /^Recent loss meets target$/,
    () => "You've been losing weight close to the rate you chose, or faster.",
  ],
  [
    /^Recent loss is too fast$/,
    () => "You've been losing weight much faster than the rate you chose.",
  ],
  [/^This is your floor$/, () => "Your calorie floor sets it."],
  [/^No longer at your floor$/, () => "Your calorie floor doesn't set it any more."],
  [/^The rest of an earlier change$/, () => "It's the rest of an earlier change."],
  [
    /^No longer set by recent loss$/,
    () => "It isn't set by how fast you've lost weight any more.",
  ],
];
/** What this app says for one of the terminal app's reasons. */
function inWords(reason: string): string {
  for (const [from, says] of SAYS) {
    const found = from.exec(reason);
    if (found) return says(...found.slice(1));
  }
  throw new Error(`There are no words for "${reason}"`);
}

/** Checks that Home and Plan have what the terminal app shows. */
async function check(
  page: Page,
  seen: Seen,
  now: string,
  macros: Map<string, Week["macros"]>,
) {
  await page.goto("/#home");
  const target = card(page, "This week's target");
  if (seen.accepted) {
    // The one difference. An accepted week keeps the macros it had then, but the terminal
    // app works them out again after a new DEXA.
    await checkWeek(target, {
      ...seen.accepted,
      macros: macros.get(seen.accepted.start) ?? null,
    });
    const today = seen.week.find(({ date }) => date === now)?.kcal ?? 0;
    const isOwn = seen.accepted.varies || today !== seen.accepted.kcal;
    await expect(target.getByText(/^Today: /)).toHaveText(
      isOwn ? [`Today: ${kcal(today)}`] : [],
    );
    expect((await database(page)).weeks).toContainEqual(
      expect.objectContaining(kept(seen.accepted)),
    );
  }
  if (seen.offer) await checkWeek(offer(page), seen.offer);
  else await expect(offer(page)).toBeHidden();
  const { break: news } = seen;
  const rest = page.locator("p:not(.readout)", { hasText: / break\b/ });
  if (news?.is === "on") {
    await expect(rest).toHaveText(`You're on a break until ${day(news.last)}.`);
  } else if (news?.is === "planned") {
    await expect(rest).toHaveText(
      `Your next break is from ${day(news.first)} to ${day(news.last)}.`,
    );
  } else if (news) {
    await expect(rest).toContainText(`${news.weeks} weeks of losing weight`);
    await expect(rest).toContainText(
      news.overdue ? "so you could take them now" : "You could plan",
    );
  } else await expect(rest).toBeHidden();

  const why = card(page, "Why your target changed");
  if (seen.changes) {
    const { by, why: reasons } = seen.changes;
    await expect(why.getByRole("paragraph")).toContainText(
      by
        ? `${kcal(Math.abs(by))} ${by > 0 ? "more" : "less"} than the one before`
        : "the same as the one before",
    );
    await expect(why.getByRole("listitem")).toHaveText(reasons.map(inWords));
  } else await expect(why).toContainText("This needs two weekly targets");

  await openPlan(page);
  const since = page.getByText(/since your last break/);
  if (seen.weeks_since === null) await expect(since).toBeHidden();
  else {
    await expect(since).toContainText(
      seen.weeks_since === 1 ? "1 week since" : `${seen.weeks_since} weeks since`,
    );
  }
  const week = card(page, "Each day this week").getByRole("listitem");
  const { calendar } = await database(page);
  // With no target and nothing to change, there's nothing to say about a day.
  const hasDays = seen.accepted || calendar?.day_types.length;
  await expect(week).toContainText(
    (hasDays ? seen.week : []).map(({ date, type, usual, kcal: each }) => {
      const changed = `${type || "Plain day"}, usually ${usual || "a plain day"}`;
      const says = type === usual ? type : changed;
      return [day(date), each && kcal(each), says].filter(Boolean).join(" ");
    }),
  );
}

for (const person of people) {
  test(`matches the terminal app for someone who ${person.name}`, async ({ page }) => {
    test.slow();
    await page.clock.setFixedTime(on(person.visits[0].day));
    await begin(page);
    await chooseHome(page, ["weight", "changes"]);
    const { goal, rate, floor_kcal } = person.aim;
    let settings: object = {
      unit: person.unit,
      guess_kcal: person.guess_kcal,
      goals: { ...untouched.goals, weight_kg: person.goal_kg },
      plan: { kind: "own", goal, rate, floor_kcal },
    };
    const macros = new Map<string, Week["macros"]>();
    for (const visit of person.visits) {
      await page.clock.setFixedTime(on(visit.day));
      await comeBack(page, visit.days, settings);
      await check(page, visit.seen, date(visit.day), macros);
      let before = visit.seen;
      for (const action of visit.actions) {
        await test.step(`${date(visit.day)}: ${action.do}`, async () => {
          if (action.do === "aim") {
            const { goal, rate, floor_kcal } = action;
            settings = { ...settings, plan: { kind: "own", goal, rate, floor_kcal } };
            await comeBack(page, [], settings);
          } else await act(page, action, before);
          let given: Week | null = null;
          if (action.do === "accept") given = before.offer;
          else if (action.do === "past week" && action.saves && "week" in action.says) {
            given = action.says.week;
          }
          if (given) macros.set(given.start, given.macros);
          await check(page, action.seen, date(visit.day), macros);
          before = action.seen;
        });
      }
    }
  });
}
