import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  csv,
  database,
  date,
  dialog,
  type Entry,
  importPicker,
  on,
  openDays,
  openImport,
  own,
  restore,
  setUp,
} from "./app";

/** What the terminal app says about made-up histories. See scripts/past.py. */
interface Said {
  /** The command won't answer, so this is from its own code without that check. */
  refused: boolean;
  kcal: number;
  limit: "cap" | "results" | "too fast" | "floor" | null;
  without_kcal: number;
  change_kg: number;
  tdee: number;
  low: number;
  high: number;
  mostly_guess: boolean;
}
interface Stretch {
  from: string;
  goal: "lose" | "stay" | "gain";
  rate: number | null;
  floor_kcal: number;
}
interface History {
  name: string;
  unit: "kg" | "lb";
  today: string;
  stretches: Stretch[];
  days: Entry[];
  weeks: {
    start: string;
    last: string;
    ate: number | null;
    logged: number;
    said: Said | null;
  }[];
}
const file = new URL("past.json", import.meta.url);
const { histories }: { histories: History[] } = JSON.parse(readFileSync(file, "utf8"));

const kcal = (value: number) => `${Math.round(value).toLocaleString("en-GB")} kcal`;
const day = (text: string) =>
  new Date(text)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" })
    .replace(",", "");
const length = (start: string, last: string) =>
  (Date.parse(last) - Date.parse(start)) / 864e5 + 1;

const GOALS = { lose: "Lose weight", stay: "Stay about the same", gain: "Gain weight" };
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const showWeeks = (page: Page) => press(page, "Show the weeks");
const weeks = (page: Page) => card(page, "Week by week").locator("ul > li");

async function openPast(page: Page) {
  await openDays(page);
  await page.getByRole("link", { name: "What trendline would have said" }).click();
  await expect(
    page.getByRole("heading", { name: "What trendline would have said" }),
  ).toBeFocused();
}

async function addChange(page: Page, { from, goal, rate, floor_kcal }: Stretch) {
  await press(page, "Add a change");
  await dialog(page).getByLabel("From", { exact: true }).fill(from);
  await dialog(page).getByRole("radio", { name: GOALS[goal] }).check();
  if (rate !== null) {
    await dialog(page)
      .getByRole("radio", { name: `${rate}% a week` })
      .check();
  }
  await dialog(page).getByLabel("Calorie floor").fill(String(floor_kcal));
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(dialog(page)).toBeHidden();
}

/** Each week's heading, its rows, and every sentence, including those behind "Why". */
const readWeeks = (page: Page) =>
  weeks(page).evaluateAll((items) => {
    const text = (part: Element | null) =>
      part?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    return items.map((item) => ({
      when: text(item.querySelector("h3")),
      rows: [...item.querySelectorAll("dt")].map((term) => [
        text(term),
        text(term.nextElementSibling),
      ]),
      // The file doesn't say what they weighed. tests/people.test.ts checks the share.
      says: [...item.querySelectorAll("p")].map((says) =>
        text(says).replace(/ \([\d.]+%\)\.$/, "."),
      ),
    }));
  });

function why(said: Said, goal: string, unit: string) {
  const without = `it would have been ${kcal(said.without_kcal)}.`;
  const change = Math.abs(said.change_kg) / (unit === "lb" ? 0.45359237 : 1);
  const amount = Number(change.toFixed(2)).toLocaleString("en-GB", {
    minimumFractionDigits: 1,
  });
  const expected =
    Math.abs(said.change_kg) < 0.005
      ? "Expected: about the same weight."
      : `Expected: ${said.change_kg < 0 ? "lose" : "gain"} about ${amount} ${unit} a week.`;
  switch (said.limit) {
    case "results":
      return [
        `Over the 4 weeks before, you lost weight close to the rate you chose, or faster, on this much, so it stayed. Without that, ${without}`,
      ];
    case "too fast":
      return [
        `Over the 4 weeks before, you lost weight much faster than the rate you chose, so this was higher. Without that, ${without} It went up by at most 150 kcal a week.`,
      ];
    case "floor":
      return [`This was your calorie floor. Without it, ${without}`, expected];
    case "cap":
      return [
        `Targets changed by at most 150 kcal a week. Without that, ${without}`,
        expected,
      ];
  }
  return [
    goal === "stay"
      ? "This was your TDEE, to stay about the same."
      : "This came from your TDEE and the rate you chose.",
    expected,
  ];
}

function expectedWeeks({ weeks, stretches, unit }: History) {
  return weeks.toReversed().map(({ start, last, ate, logged, said }) => {
    const goal = stretches.findLast(({ from }) => from <= start)?.goal ?? "";
    const more = Math.round(ate ?? 0) - (said?.kcal ?? 0);
    const size = Math.abs(more).toLocaleString("en-GB");
    const difference = more ? `${size} ${more > 0 ? "more" : "less"}` : "The same";
    return {
      when: `${day(start)} to ${day(last)}`,
      rows: [
        [
          "You ate",
          ate === null
            ? "No food logged"
            : `${kcal(ate)} a day (${logged} of ${length(start, last)} days)`,
        ],
        ...(said
          ? [
              ["trendline", `${kcal(said.kcal)} a day`],
              ...(ate === null
                ? []
                : [["Difference", logged < 4 ? "Needs 4 days of food" : difference]]),
              ["TDEE then", kcal(said.tdee)],
            ]
          : []),
      ],
      says: said
        ? [
            ...why(said, goal, unit),
            `TDEE was likely between ${kcal(said.low).replace(" kcal", "")} and ${kcal(said.high)}.`,
            ...(said.mostly_guess ? ["It was still mostly a guess."] : []),
          ]
        : ["Not enough was logged the week before for a target."],
    };
  });
}

for (const history of histories) {
  test(`matches the terminal app for someone who ${history.name}`, async ({ page }) => {
    const { today, days, unit, stretches } = history;
    await page.clock.setFixedTime(new Date(`${today}T12:00`));
    const [{ from: _, rate, ...first }, ...changes] = stretches;
    // They're all worked out without this first guess, which could be hindsight.
    await begin(page, days, {
      unit,
      guess_kcal: 3300,
      plan: { kind: "own", rate, ...first },
    });
    const before = await database(page);
    await openPast(page);
    for (const change of changes) await addChange(page, change);
    await expect(weeks(page)).toHaveCount(0);
    await showWeeks(page);
    expect(await readWeeks(page)).toEqual(expectedWeeks(history));
    expect(await database(page)).toEqual(before);
  });
}

/** Someone who eats 2,000 a day and loses weight slowly. */
const steady = (count: number): Entry[] =>
  Array.from({ length: count }, (_, n) => ({
    date: date(n),
    weight_kg: 90 - n * 0.05 + (n % 2 ? 0.2 : -0.2),
    kcal: 2000,
  }));
const stretches = (page: Page) =>
  card(page, "What you were aiming for").getByRole("listitem");

test("opens from the message after an import", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await setUp(page);
  await openImport(page);
  const rows = steady(40).map(({ date, weight_kg, kcal }) =>
    [date, weight_kg?.toFixed(1), kcal].join(","),
  );
  await importPicker(page).setInputFiles(
    csv(["date,weight_kg,kcal", ...rows].join("\n")),
  );
  await press(page, "Import");
  await page.getByRole("link", { name: "what trendline would have said" }).click();
  await expect(stretches(page).getByRole("paragraph")).toHaveText([
    "The whole time: lose 0.5% a week, with a floor of 1,500 kcal",
  ]);
  // This is before there was enough logged, so weeks still start after that.
  await addChange(page, { from: date(10), goal: "gain", rate: 0.25, floor_kcal: 1500 });
  await showWeeks(page);
  await expect(page.getByRole("heading", { name: "Week by week" })).toBeFocused();
  // The one from 9 February isn't over.
  await expect(weeks(page).getByRole("heading")).toHaveText([
    "Mon 2 February to Sun 8 February",
    "Mon 26 January to Sun 1 February",
  ]);
});

test("starts from the targets they accepted, then a supervised diet", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(70));
  const accepted = (start: number, since: number, aim: object) => ({
    ...aim,
    start: date(start),
    since: date(since),
    kcal: 1900,
    days: Array(7).fill(1900),
    floor_kcal: 1500,
    limit: null,
    without_kcal: 1900,
    change_kg: 0,
  });
  await restore(page, {
    app: "trendline",
    format: 2,
    made: date(0),
    settings: { unit: "kg", guess_kcal: null, plan: { kind: "supervised", kcal: 800 } },
    days: steady(70),
    weeks: [
      accepted(28, 28, { goal: "lose", rate: 0.5 }),
      accepted(35, 35, { goal: "lose", rate: 0.5 }),
      // They changed their rate partway through this week, then their goal that day.
      accepted(42, 45, { goal: "lose", rate: 0.25 }),
      accepted(45, 45, { goal: "stay" }),
      // The app could once save one long before it starts, if the date had been wrong.
      accepted(60, 20, { goal: "gain", rate: 0.5 }),
    ],
  });
  const before = await database(page);
  await openPast(page);
  await expect(stretches(page).getByRole("paragraph")).toHaveText([
    "At first: lose 0.5% a week, with a floor of 1,500 kcal",
    "From Thu 19 February: stay about the same, with a floor of 1,500 kcal",
    "From Thu 26 February: on a medically supervised diet",
  ]);
  await showWeeks(page);
  await expect(card(page, "Week by week")).toContainText(
    "they can differ from the targets you accepted here",
  );
  const shown = await readWeeks(page);
  expect(shown.map(({ when }) => when)).toEqual([
    "Thu 5 March to Wed 11 March",
    "Thu 26 February to Wed 4 March",
    "Thu 19 February to Wed 25 February",
    "Mon 16 February to Wed 18 February",
    "Mon 9 February to Sun 15 February",
    "Mon 2 February to Sun 8 February",
    "Mon 26 January to Sun 1 February",
  ]);
  for (const { rows, says } of shown.slice(0, 2)) {
    expect(rows).toEqual([
      ["You ate", "2,000 kcal a day (7 of 7 days)"],
      ["TDEE then", expect.stringMatching(/^2,\d{3} kcal$/)],
    ]);
    expect(says[0]).toBe("Your care team set your target.");
    expect(says[1]).toMatch(/^TDEE was likely between [\d,]+ and [\d,]+ kcal\.$/);
  }
  expect(shown[2].rows.map(([name]) => name)).toContain("trendline");
  expect(await database(page)).toEqual(before);
});

test("keeps their answers while the app is open, and forgets them after", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(60));
  await begin(page, steady(60));
  await openPast(page);
  await addChange(page, { from: date(40), goal: "stay", rate: null, floor_kcal: 1700 });
  await showWeeks(page);
  await expect(weeks(page)).toHaveCount(5);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "What trendline would have said" }).click();
  await expect(weeks(page)).toHaveCount(5);

  await stretches(page).last().getByRole("button", { name: "Change" }).click();
  await expect(dialog(page).getByLabel("From", { exact: true })).toHaveValue(date(40));
  await expect(dialog(page).getByLabel("Calorie floor")).toHaveValue("1700");
  await dialog(page).getByLabel("From", { exact: true }).fill(date(41));
  await dialog(page).getByRole("checkbox", { name: "medically supervised" }).check();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Add a change" })).toBeFocused();
  // They have to say it's right again.
  await expect(weeks(page)).toHaveCount(0);
  await expect(stretches(page).getByRole("paragraph")).toHaveText([
    "At first: lose 0.5% a week, with a floor of 1,500 kcal",
    "From Sun 15 February: on a medically supervised diet",
  ]);
  // The one that's left goes back to the start.
  await stretches(page).first().getByRole("button", { name: "Remove" }).click();
  const supervised = "The whole time: on a medically supervised diet";
  await expect(stretches(page).getByRole("paragraph")).toHaveText([supervised]);
  await expect(page.getByRole("button", { name: "Add a change" })).toBeFocused();

  await page.reload();
  await expect(stretches(page).getByRole("paragraph")).toHaveText([
    "The whole time: lose 0.5% a week, with a floor of 1,500 kcal",
  ]);
});

test("doesn't keep their answers for someone else's backup", async ({ page }) => {
  await page.clock.setFixedTime(on(60));
  await begin(page, steady(60));
  await openPast(page);
  await showWeeks(page);
  await begin(page, steady(50), { plan: { ...own, rate: 0.25 } });
  await openPast(page);
  await expect(weeks(page)).toHaveCount(0);
  await expect(stretches(page).getByRole("paragraph")).toHaveText([
    "The whole time: lose 0.25% a week, with a floor of 1,500 kcal",
  ]);
});

test("only uses what was logged by the morning a week starts", async ({ page }) => {
  // With so little food logged, the first guess can't be from a week of it yet.
  const days = steady(80).map((day, n) => ({
    ...day,
    kcal: n % 7 === 0 ? (n < 21 ? 1700 : 3400) : null,
  }));
  const said = async (logged: Entry[]) => {
    await begin(page, logged);
    await openPast(page);
    await showWeeks(page);
    const { when, rows, says } = (await readWeeks(page)).at(-1) ?? {};
    const named = Object.fromEntries(rows ?? []);
    return { when, target: named.trendline, tdee: named["TDEE then"], says };
  };
  await page.clock.setFixedTime(on(28));
  const then = await said([...days.slice(0, 21), { ...days[21], kcal: null }]);
  expect(then.when).toBe("Mon 26 January to Sun 1 February");
  expect(then.target).toMatch(/kcal/);
  await page.clock.setFixedTime(on(80));
  expect(await said(days)).toEqual(then);
});

test("says what it needs, until a week is over", async ({ page }) => {
  await page.clock.setFixedTime(on(27));
  await begin(page, steady(27));
  await openPast(page);
  await expect(
    page.getByText("This needs three weeks of weight and food"),
  ).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await page.clock.setFixedTime(on(28));
  await page.reload();
  await showWeeks(page);
  await expect(weeks(page)).toHaveCount(1);
});

test("says what's wrong with a change", async ({ page }) => {
  await page.clock.setFixedTime(on(60));
  await begin(page, steady(60));
  await openPast(page);
  await addChange(page, { from: date(40), goal: "stay", rate: null, floor_kcal: 1700 });
  await press(page, "Add a change");
  const from = dialog(page).getByLabel("From", { exact: true });
  const says = dialog(page).locator(".problem:not(:empty)");
  await press(page, "Done");
  await expect(says).toHaveText([
    "Choose a day from Tue 6 January to Thu 5 March.",
    "Choose one.",
  ]);
  await expect(from).toBeFocused();
  await dialog(page).getByRole("radio", { name: "Lose weight" }).check();
  await dialog(page).getByLabel("Calorie floor").fill("1100");
  for (const [day, problem] of [
    [date(0), "Choose a day from Tue 6 January to Thu 5 March."],
    [date(60), "Choose a day from Tue 6 January to Thu 5 March."],
    [date(40), "There's already a change on this day."],
  ]) {
    await from.fill(day);
    await press(page, "Done");
    await expect(says).toHaveText([
      problem,
      "Choose one.",
      "This has to be from 1,200 to 1,000,000 kcal.",
    ]);
  }
  await from.fill(date(41));
  await expect(says).toHaveCount(2);
  await press(page, "Cancel");
  await expect(page.getByRole("button", { name: "Add a change" })).toBeFocused();
  await expect(stretches(page)).toHaveCount(2);
});
