import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  begin,
  card,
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
}
type Action = { seen: Seen } & (
  | { do: "accept" }
  | { do: "set type"; name: string; extra_kcal: number; weekdays: number[] }
  | { do: "remove type"; name: string }
  | { do: "change day"; date: string; type: string | null }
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

/** Does what they do, with the app's own buttons. */
async function act(page: Page, action: Exclude<Action, { do: "aim" }>) {
  if (action.do === "accept") {
    await page.goto("/#home");
    await press(page, "Accept");
    await expect(page.getByText(/^Accepted/)).toBeFocused();
    return;
  }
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
    .locator("dl > div")
    .evaluateAll((rows) =>
      rows.map((row) => [...row.children].map((cell) => cell.textContent).join(": ")),
    );

/** What a week's card has under its calories. */
function rowsFor({ since, start, varies, types, days, macros }: Week): string[] {
  const rows = macros
    ? [`Protein: ${macros.protein} g`, `Fat: ${macros.fat} g or more`]
    : [];
  if (macros && !varies) rows.push(`Carbs: ${macros.carbs} g`);
  if (!varies) return rows;
  const gone = (Date.parse(since) - Date.parse(start)) / 864e5;
  const kinds = days.slice(gone).map((each, n) => ({
    each,
    text: `${types[gone + n] || "Plain days"}: ${kcal(each)}${macros ? `, ${macros.carbs[n]} g of carbs` : ""}`,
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

/** Checks that Home and Plan have what the terminal app shows. */
async function check(page: Page, seen: Seen) {
  await page.goto("/#home");
  const target = card(page, "This week's target");
  if (seen.accepted) {
    await checkWeek(target, seen.accepted);
    expect((await database(page)).weeks).toContainEqual(
      expect.objectContaining(kept(seen.accepted)),
    );
  }
  if (seen.offer) await checkWeek(offer(page), seen.offer);
  else await expect(offer(page)).toBeHidden();
  await openPlan(page);
  const week = card(page, "Each day this week").getByRole("listitem");
  await expect(week).toContainText(
    seen.week.map(({ date, type, kcal: each }) =>
      [day(date), type, each && kcal(each)].filter(Boolean).join(" "),
    ),
  );
}

for (const person of people.slice(0, 4)) {
  test(`matches the terminal app for someone who ${person.name}`, async ({ page }) => {
    test.slow();
    await page.clock.setFixedTime(on(person.visits[0].day));
    await begin(page);
    const { goal, rate, floor_kcal } = person.aim;
    let settings: object = {
      unit: person.unit,
      guess_kcal: person.guess_kcal,
      goals: { ...untouched.goals, weight_kg: person.goal_kg },
      plan: { kind: "own", goal, rate, floor_kcal },
    };
    for (const visit of person.visits) {
      await page.clock.setFixedTime(on(visit.day));
      await comeBack(page, visit.days, settings);
      await check(page, visit.seen);
      for (const action of visit.actions) {
        await test.step(`${date(visit.day)}: ${action.do}`, async () => {
          if (action.do === "aim") {
            const { goal, rate, floor_kcal } = action;
            settings = { ...settings, plan: { kind: "own", goal, rate, floor_kcal } };
            await comeBack(page, [], settings);
          } else await act(page, action);
          await check(page, action.seen);
        });
      }
    }
  });
}
