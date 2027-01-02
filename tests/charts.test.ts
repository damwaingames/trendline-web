import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  chooseHome,
  comeBack,
  date,
  type Entry,
  graph,
  on,
  own,
  restore,
  untouched,
} from "./app";

/** What the terminal app shows them. See scripts/charts.py. */
interface Said {
  value: string;
  note: string;
  needs: string;
  /** Only for food that's been logged. */
  summary?: string;
}
/** One for each day, oldest first, or only some, by how many days ago they are. */
type Values<Value> = (Value | null)[] | Record<string, Value>;
interface Chart {
  everything: Said;
  /** Only the times that say something else. */
  times: Record<string, Said>;
  points?: Values<number>;
  dots?: Values<number>;
  aside?: Values<number>;
  ranges?: Values<[number, number]>;
  values?: Values<number>;
  /** How many days in a row had each target. It's empty without any. */
  targets?: [number, number[]][];
}
interface Person {
  name: string;
  day: number;
  settings: {
    unit: string;
    length_unit: string;
    guess_kcal: number | null;
    plan: { kind: string };
  };
  days: Entry[];
  weeks: object[];
  calendar: { breaks: { first: string; last: string }[] };
  report: { rate: string[]; breaks: string[]; missing: string[] };
  /** The first day of each time. Food's are the day before. */
  starts: Record<string, string>;
  charts: Record<string, Chart>;
}
const file = new URL("charts.json", import.meta.url);
const { people }: { people: Person[] } = JSON.parse(readFileSync(file, "utf8"));

const TIMES = Object.keys(people[0].starts);
const FOOD = ["kcal", "protein_g", "fat_g", "carbs_g", "fibre_g"];
const NAMES: Record<string, string> = {
  weight: "Trend weight",
  tdee: "TDEE",
  kcal: "Calories",
  bmi: "BMI",
};
const titleOf = (name: string) => {
  const words = name.replace(/_(g|cm)$/, "").replaceAll("_", " ");
  return NAMES[name] ?? words[0].toUpperCase() + words.slice(1);
};

const later = (day: string, count: number) =>
  new Date(Date.parse(day) + count * 864e5).toISOString().slice(0, 10);
const daysFrom = (first: string, last: string) =>
  (Date.parse(last) - Date.parse(first)) / 864e5;
const shown = (value: number, places = 0, most = places) =>
  value.toLocaleString("en-GB", {
    minimumFractionDigits: places,
    maximumFractionDigits: most,
  });
const number = (text: string, places = text.split(".")[1]?.length ?? 0) =>
  shown(Number(text), places);
/** "Tue 6 January", with its year if that's not this one. */
const dayIn = (day: string, now: string) =>
  new Date(day)
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: day.slice(0, 4) === now.slice(0, 4) ? undefined : "numeric",
    })
    .replace(",", "");
const range = (ends: (number | string)[]) =>
  [...new Set(ends.map((end) => shown(Number(end))))].join(" to ");

/** Carbs are the most they can have. Fat and fibre are the least. */
function bound(name: string, amount: string) {
  if (name === "carbs_g") return `at most ${amount}`;
  return /^(fat|fibre)_g$/.test(name) ? `${amount} or more` : amount;
}

/** Each day that has a value. */
function byDay<Value>(values: Values<Value> | undefined, last: string) {
  const all = Array.isArray(values)
    ? values.map((value, n) => [values.length - 1 - n, value] as const)
    : Object.entries(values ?? {}).map(([ago, value]) => [Number(ago), value] as const);
  return new Map(
    all.flatMap(([ago, value]) =>
      value === null ? [] : [[later(last, -ago), value] as const],
    ),
  );
}

/** Someone who hasn't logged for three weeks without a first guess has no figure yet. */
function isWaiting({ days, day, settings }: Person) {
  if (settings.guess_kcal !== null) return false;
  const all = new Map(days.map((entry) => [entry.date, entry]));
  let count = 0;
  for (let n = 0; n < day; n++) {
    const week = Array.from({ length: 7 }, (_, ago) => all.get(date(n - ago)));
    if (
      week.some((entry) => (entry?.weight_kg ?? null) !== null) &&
      week.some((entry) => (entry?.kcal ?? null) !== null)
    )
      count += 1;
  }
  return count < 21;
}

/** Every row of the table, by date. */
function rowsFor(person: Person, name: string): Map<string, string[]> {
  const chart = person.charts[name];
  const now = date(person.day);
  const last = FOOD.includes(name) ? later(now, -1) : now;
  const [dots, aside, ranges, values] = [
    byDay(chart.dots, last),
    byDay(chart.aside, last),
    byDay(chart.ranges, last),
    byDay(chart.values, last),
  ];
  // These are only there if they aren't the same.
  const points = chart.points ? byDay(chart.points, last) : dots;
  const runs = chart.targets ?? [];
  const targets = byDay(
    runs.flatMap(([count, ends]) => Array(count).fill(ends.length ? ends : null)),
    last,
  );
  const supervised = person.settings.plan.kind === "supervised";
  const places = /ratio|waist_to/.test(name) ? 2 : 1;
  const cells = (day: string): string[] => {
    if (name === "weight") {
      const kept = dots.get(day);
      const left = aside.get(day);
      const weighed = kept === undefined ? "" : shown(kept, 1);
      return [
        shown(points.get(day) ?? 0, 1),
        left === undefined ? weighed : `${shown(left, 1)} (left out)`,
      ];
    }
    if (name === "tdee") {
      const likely = range(ranges.get(day) ?? []);
      return isWaiting(person) ? [likely] : [shown(points.get(day) ?? 0), likely];
    }
    if (FOOD.includes(name)) {
      const value = values.get(day);
      const eaten = value === undefined ? "" : shown(value, 0, name === "kcal" ? 0 : 1);
      if (!targets.size) return [eaten];
      const target = targets.get(day);
      return [eaten, target ? bound(name, range(target)) : ""];
    }
    return [shown(points.get(day) ?? 0, places)];
  };
  const found = [...new Set([...points.keys(), ...values.keys(), ...targets.keys()])]
    .sort()
    .map((day) => [day, cells(day)] as const);
  const isOn = (day: string) =>
    !supervised &&
    person.calendar.breaks.some(({ first, last }) => first <= day && day <= last);
  const start = person.days.map((day) => day.date).sort()[0] ?? now;
  const everything = Array.from({ length: daysFrom(start, last) + 1 }, (_, n) =>
    later(start, n),
  );
  if (!everything.some(isOn)) return new Map(found);
  return new Map(
    found.map(([day, cells]) => [day, [...cells, isOn(day) ? "On a break" : ""]]),
  );
}

const SOURCES: Record<string, string> = {
  DEXA: "your DEXA",
  estimate: "your estimate",
};

/** The text that goes with it: the figure, then everything else that's a number. */
function wordsFor(person: Person, name: string, time: string): string[] {
  const { everything, times } = person.charts[name];
  const { value, note, needs, summary } = times[time] ?? everything;
  const now = date(person.day);
  const show = (day: string) => dayIn(day, now);
  const all: string[] = [];
  if (value && !(name === "tdee" && isWaiting(person))) {
    const [, digits, unit] = /^([\d.]+)(.*)$/.exec(value) as string[];
    all.push(number(digits) + unit);
  }
  const moved = /^trend, ([+-])([\d.]+) in (\d+) days$/.exec(note);
  if (moved) {
    const [, sign, by, ago] = moved;
    const weighed = person.days.filter((day) => day.weight_kg !== null);
    const last = weighed.map((day) => day.date).sort()[weighed.length - 1];
    const way = sign === "+" ? "Up" : "Down";
    const change = Number(by) ? `${way} ${by} ${person.settings.unit}` : "No change";
    all.push(`${change} since ${show(later(last, -Number(ago)))}.`);
  }
  const likely = /^(\d+) to (\d+)(?:, from your (DEXA|estimate))?$/.exec(note);
  if (likely) {
    const [, low, high, from] = likely;
    if (!from) all.push(`between ${number(low)} and ${number(high)} kcal.`);
    else if (low === high) all.push(`about ${low}%, from ${SOURCES[from]}.`);
    else all.push(`between ${low}% and ${high}%, from ${SOURCES[from]}.`);
  }
  if (note === "mostly a guess" && !isWaiting(person)) all.push("still mostly a guess");
  if (note === "your scale's 7-day average") all.push("your scale over 7 days");
  const change = /^change ([+-]?)([\d.]+)$/.exec(note);
  if (change) {
    const [, sign, by] = change;
    const how = sign ? `${sign === "+" ? "Up" : "Down"} ${by}` : "No change";
    all.push(`${how} since`);
  }
  if (person.settings.plan.kind === "own") {
    const target = /^(target|at least) (\d+)(?:-(\d+))?$/.exec(note);
    if (target) {
      const [, , low, high = low] = target;
      const unit = name === "kcal" ? "kcal" : "g";
      const ends = bound(name, `${range([low, high])} ${unit}`);
      all.push(`Your target now is ${ends} a day`);
    }
    if (note === "no target yet") all.push("target");
    for (const [, by, unit, way, days] of (summary ?? "").matchAll(
      /(\d+) (k?cal|g) (over|under) on (\d+) days?/g,
    )) {
      // Fewer carbs than the most isn't missing a target, and nor is more than the least.
      if (bound(name, "") === (way === "over" ? " or more" : "at most ")) continue;
      const where = way === "over" ? "above" : "below";
      all.push(
        days === "1"
          ? `1 day was ${where} the target, by ${number(by)} ${unit}.`
          : `${number(days)} days were ${where} the target, by ${number(by)} ${unit} on average.`,
      );
    }
  }
  const weighed = /^Last (weighed|measured) (.*)\.$/.exec(needs);
  if (weighed) {
    const day = new Date(`${weighed[2]} UTC`).toISOString().slice(0, 10);
    all.push(
      weighed[1] === "weighed" || name === "bmi"
        ? `Your last weigh-in was on ${show(day)}.`
        : `Measured on ${show(day)}.`,
    );
  }
  return all;
}

/** Opens a person's backup, on the day they'd look. */
async function open(page: Page, person: Person) {
  await page.clock.setFixedTime(on(person.day));
  const { settings, days, weeks, calendar } = person;
  await restore(page, {
    app: "trendline",
    format: 7,
    made: date(0),
    settings: { ...settings, sizes: untouched.sizes },
    days,
    weeks,
    calendar,
    renamed_scales: [],
  });
}

/** What the rest of the terminal app's Home says, in this app's words. */
async function checkReport(page: Page, person: Person) {
  const { settings, report, calendar, day } = person;
  await chooseHome(page, ["rate", "breaks", "unlogged"]);
  await page.goto("/#home");
  await page.reload();
  const now = date(day);
  const isOurs = settings.plan.kind === "own";

  const rate = card(page, "Rate of change");
  const [heading, moved, target] = report.rate;
  const way = /^(Losing|Gaining) (.*)% a week$/.exec(moved ?? "");
  if (way) {
    await expect(rate).toContainText(`${way[2]}% a week`);
    await expect(rate).toContainText(way[1] === "Losing" ? "you lost" : "you gained");
    const [, count] = /(\d+) (?:WEEKS|DAYS?)$/.exec(heading) ?? [];
    await expect(rate).toContainText(
      heading.endsWith("WEEKS") ? "in the 4 weeks to" : `in the ${count} days to`,
    );
  } else await expect(rate).toContainText("This needs weigh-ins on at least two days");
  const aim = /^Target (.*)$/.exec(target ?? "")?.[1];
  if (aim && isOurs) {
    await expect(rate).toContainText(
      aim === "steady" ? "aiming to stay about the same" : new RegExp(`to \\w+ ${aim}`),
    );
  } else if (!isOurs) await expect(rate).not.toContainText("aiming");

  const breaks = card(page, "Breaks");
  const [said, next] = report.breaks.slice(1);
  const since = /^(\d+ weeks?) since the last$/.exec(said)?.[1];
  if (!isOurs) await expect(breaks).toContainText("Your care team sets your target");
  else if (since) await expect(breaks).toContainText(`${since} since your last break`);
  else if (said.startsWith("On one")) {
    await expect(breaks).toContainText("on a break until");
    await expect(breaks).not.toContainText("since your last");
  } else if (said === "None so far") {
    await expect(breaks).toContainText("You haven't had or planned a break");
  }
  const due = /after (\d+) weeks/.exec(next ?? said)?.[1];
  if (due && isOurs) await expect(breaks).toContainText(`That's ${due} weeks`);
  const planned = calendar.breaks.find(({ first }) => first > now);
  if (/^Next/.test(next ?? said) && planned) {
    await expect(breaks).toContainText(`from ${dayIn(planned.first, now)}`);
  }

  const missing = [...(report.missing[0] ?? "").matchAll(/(food|weight) (\d+)/gi)].map(
    ([, what, count]) =>
      `${what.toLowerCase()} on ${count} day${count === "1" ? "" : "s"}`,
  );
  const isNew = !person.days.some(({ kcal, weight_kg }) => kcal ?? weight_kg);
  await expect(card(page, "Days not logged")).toContainText(
    isNew
      ? "You haven't logged any food or weight yet."
      : missing.length
        ? `no ${missing.join(" and ")}.`
        : "nothing missing",
  );
}

interface Shown {
  text: string;
  /** What a screen reader says for the last day that has anything. */
  slider: string | null;
  headings: string[];
  rows: string[][];
}
/** Every chart over every time, as they're shown. It's quicker all in the page. */
const readAll = (page: Page) =>
  page.evaluate(async () => {
    const next = () => new Promise((resolve) => setTimeout(resolve));
    const [chart, time] = document.querySelectorAll("select");
    const choose = async (select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await next();
    };
    const tidy = (each: Element | null) =>
      each?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const found: Record<string, Record<string, Shown>> = {};
    for (const { value: name } of [...chart.options]) {
      await choose(chart, name);
      found[name] = {};
      for (const { value: when } of [...time.options]) {
        await choose(time, when);
        const card = document.querySelector("main section.card");
        const details = card?.querySelector("details");
        if (details && !details.open) {
          details.open = true;
          details.dispatchEvent(new Event("toggle"));
          await next();
        }
        const [head, ...rows] = card?.querySelectorAll("tr") ?? [];
        found[name][when] = {
          text: [...(card?.querySelectorAll(":scope > p, :scope > .head p") ?? [])]
            .map(tidy)
            .join(" "),
          slider: card?.querySelector("input")?.getAttribute("aria-valuetext") ?? null,
          headings: [...(head?.children ?? [])].map(tidy),
          rows: rows.map((row) => [...row.children].map(tidy)),
        };
      }
    }
    return found;
  });

test.describe.configure({ mode: "parallel" });

for (const person of people) {
  test(`matches the terminal app for someone who ${person.name}`, async ({ page }) => {
    test.slow();
    await open(page, person);
    await page.goto("/#charts");
    await expect(page.getByLabel("Chart")).toBeVisible();
    const all = await readAll(page);
    expect(Object.keys(all)).toEqual(Object.keys(person.charts));
    const now = date(person.day);
    // Unlike the terminal app's, a chart doesn't start before they did.
    const first = person.days.map((day) => day.date).sort()[0];
    for (const [name, times] of Object.entries(all)) {
      expect(Object.keys(times).sort()).toEqual([...TIMES].sort());
      const rows = rowsFor(person, name);
      for (const [time, { text, slider, rows: seen }] of Object.entries(times)) {
        const where = `${titleOf(name)} over ${time}`;
        for (const words of wordsFor(person, name, time)) {
          expect(text, where).toContain(words);
        }
        if (name === "carbs_g") expect(text, where).not.toContain("below the target");
        if (/^(fat|fibre)_g$/.test(name)) {
          expect(text, where).not.toContain("above the target");
        }
        const { needs } =
          person.charts[name].times[time] ?? person.charts[name].everything;
        // Without a graph, the terminal app has no targets to show either.
        const start = later(person.starts[time], FOOD.includes(name) ? -1 : 0);
        const expected = needs
          ? []
          : [...rows]
              .filter(([day]) => day >= start && day >= first)
              .reverse()
              .map(([day, cells]) => [dayIn(day, now), ...cells]);
        expect(seen, where).toEqual(expected);
        if (seen.length) {
          const [day, ...cells] = seen[0];
          expect(slider, where).toContain(`${day}. `);
          for (const cell of cells) {
            expect(slider, where).toContain(
              cell.replace(/^at most | (\(left out\)|or more)$/g, ""),
            );
          }
        } else expect(slider, where).toBeNull();
      }
    }
    await checkReport(page, person);
  });
}

/** Three weeks of someone who's on a target, which they'd accepted. */
const week = {
  goal: "lose",
  rate: 0.5,
  start: date(14),
  since: date(14),
  kcal: 2000,
  days: Array(7).fill(2000),
  floor_kcal: 1500,
  limit: null,
  without_kcal: 2000,
  change_kg: -0.4,
  macros: { kg: 60, protein: { low: 1.6, high: 2 }, fat_floor: 0.6, lean: null },
  fibre_g: 30,
};
const logged = Array.from({ length: 21 }, (_, day) => ({
  date: date(day),
  weight_kg: 80,
  kcal: 2100,
  fibre_g: 25,
}));

test("shows a care team's diet without any of our targets, breaks or rates", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(21));
  // They'd accepted a target and planned a break before it.
  await restore(page, {
    app: "trendline",
    format: 10,
    made: date(0),
    settings: {
      unit: "kg",
      length_unit: "cm",
      guess_kcal: null,
      ...untouched,
      macros: { ...untouched.macros, fibre_g: 30 },
      plan: { kind: "supervised", kcal: 800 },
    },
    days: logged,
    weeks: [week],
    calendar: {
      day_types: [],
      usual_week: Array(7).fill(""),
      changed: [],
      breaks: [{ first: date(16), last: date(18) }],
      turned_down: null,
      not_breaks: [],
    },
    renamed_scales: [],
    home: ["kcal", "fibre_g", "rate"],
  });
  await expect(card(page, "Calories")).toContainText("2,100 kcal");
  for (const name of ["Calories", "Fibre", "Rate of change"]) {
    await expect(card(page, name)).not.toContainText(/target|break|aiming/i);
  }
});

test("shows the newest estimate by eye beside a DEXA's body fat, as it was logged", async ({
  page,
}) => {
  const fat = (method: string, low: number, high = low) => ({
    body_fat: [{ method, device: "", low, high }],
  });
  const readings: Record<number, object> = {
    4: fat("eye", 45),
    9: fat("dexa", 30),
    15: fat("eye", 28, 32),
  };
  const days = logged.map((day, n) => ({ ...day, ...readings[n] }));
  await page.clock.setFixedTime(on(20));
  // Their device had the wrong date when they logged the last one.
  const ahead = { date: date(22), weight_kg: null, kcal: null, ...fat("eye", 50) };
  await begin(page, [...days, ahead]);
  await chooseHome(page, ["body_fat"]);
  await page.reload();
  const chart = card(page, "Body fat");
  await expect(chart.locator(".figure")).toHaveText("30.0%");
  const beside = chart.getByText(/^Your estimate by eye/);
  await expect(beside).toContainText("28 to 32% on Tue 20 January");
  await comeBack(page, [logged[9]]);
  await expect(chart.locator(".figure")).toHaveText("30.0%");
  await expect(chart).toContainText("from your estimate");
  await expect(beside).toBeHidden();
});

test("ends on yesterday when the clocks have just gone forward", async ({ page }) => {
  // The clocks went forward on Sunday 29 March, day 83, and it's just after midnight.
  await page.clock.setFixedTime(new Date("2026-03-29T23:30:00Z"));
  await begin(
    page,
    Array.from({ length: 84 }, (_, day) => ({
      date: date(day),
      weight_kg: 80,
      kcal: day === 83 ? 3000 : 2000,
    })),
  );
  await page.getByRole("link", { name: "Charts", exact: true }).click();
  await page.getByLabel("Chart", { exact: true }).selectOption("Calories");
  await page.getByLabel("Time").selectOption("1 week");
  await expect(card(page, "Calories")).toContainText("the average of the 7 days");
  await expect(graph(page)).toHaveAttribute(
    "aria-valuetext",
    "Sun 29 March. Calories 3,000 kcal.",
  );
  await graph(page).press("Home");
  await expect(graph(page)).toHaveAttribute(
    "aria-valuetext",
    "Mon 23 March. Calories 2,000 kcal.",
  );
});

test("goes from one measurement to the next, however far apart", async ({ page }) => {
  await page.clock.setFixedTime(on(100));
  await begin(
    page,
    [0, 40, 95].map((day) => ({
      date: date(day),
      weight_kg: null,
      kcal: null,
      waist_cm: 90 - day / 10,
    })),
    { plan: own },
  );
  await page.goto("/#charts");
  await page.getByLabel("Chart", { exact: true }).selectOption("Waist");
  await page.getByLabel("Time").selectOption("Everything");
  const steps = [
    ["End", "Fri 10 April"],
    ["ArrowLeft", "Sat 14 February"],
    ["PageDown", "Mon 5 January"],
    ["PageUp", "Sat 14 February"],
  ];
  for (const [key, day] of steps) {
    await graph(page).press(key);
    await expect(graph(page)).toHaveAttribute("aria-valuetext", new RegExp(`^${day}`));
  }
});

test("says the same weight on the graph as in the table when it's halfway", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(2));
  await begin(
    page,
    [80.05, 80.25].map((weight_kg, day) => ({
      date: date(day),
      weight_kg,
      kcal: 2000,
    })),
  );
  await page.goto("/#charts");
  await page.getByText("Show as a table").click();
  await expect(page.getByRole("row").nth(1)).toContainText("80.2");
  await expect(graph(page)).toHaveAttribute("aria-valuetext", /Weigh-in 80\.2 kg/);
});
