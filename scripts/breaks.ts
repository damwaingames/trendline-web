/// <reference types="vite/client" />
/**
 * Measures how well src/likely.ts finds the breaks that made-up people had.
 *
 * node scripts/breaks.ts [people of each kind] [seed]
 * node scripts/breaks.ts --weekly [people of each kind] [seed]
 *
 * It looks once, at the end of what each person logged. With --weekly, it looks every week
 * as they log, only at people who had no break, and they say no each time it asks.
 *
 * Its rules were chosen on people from seeds 1 to 9 and 77. To try changing them, use one of
 * those, and only then check the result on a new one.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import type { Break, Logged } from "../src/records";

const { values: options, positionals } = parseArgs({
  options: { weekly: { type: "boolean", default: false } },
  allowPositionals: true,
});
const [COUNT = options.weekly ? 40 : 300, SEED = 2029] = positionals.map(Number);
const FIRST = "2020-01-01";
const KCAL_PER_KG = 7700;

interface Person {
  /** By day, from FIRST. */
  days: Logged[];
  /** When they really had one, or a holiday, as days from FIRST. */
  breaks: Span[];
}
interface Span {
  first: number;
  last: number;
}

type Chance = () => number;
/** The same numbers every time for the same seed. */
function chanceFrom(seed: number): Chance {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Some days in a row. `eats` is how far from their TDEE they are, on day n of them. */
interface Stretch {
  days: number;
  eats: (n: number) => number;
  is_break?: boolean;
  /** How likely each day's food is to be missing, on top of what they usually miss. */
  misses?: number;
}

interface Body {
  between: (low: number, high: number) => number;
  whole: (low: number, high: number) => number;
  /** How far under their TDEE they eat to lose weight. */
  deficit: number;
  cut: (weeks_low: number, weeks_high: number, share?: number) => Stretch;
  rest: (days: number, share?: number) => Stretch;
}

type Plan = (body: Body) => Stretch[];

const weeks = (count: number) => count * 7;

/** Each kind of person, and what they do. */
const KINDS: Record<string, Plan> = {
  "break of 1 week": ({ cut, rest }) => [cut(6, 20), rest(7), cut(5, 16)],
  "break of 2 weeks": ({ cut, rest }) => [cut(6, 20), rest(14), cut(5, 16)],
  "break of 3 weeks": ({ cut, rest }) => [cut(6, 20), rest(21), cut(5, 16)],
  "break a bit under TDEE": ({ cut, rest, whole, between }) => [
    cut(6, 20),
    rest(whole(7, 21), between(0.15, 0.35)),
    cut(5, 16),
  ],
  "two or three breaks": ({ cut, rest, whole }) => [
    cut(8, 14),
    rest(whole(7, 21)),
    cut(8, 14),
    rest(whole(7, 21)),
    ...(whole(0, 1) ? [cut(8, 14), rest(whole(7, 21))] : []),
    cut(5, 10),
  ],
  "break, then a different rate": ({ cut, rest, whole, between }) => [
    cut(6, 20),
    rest(whole(7, 21)),
    cut(5, 16, whole(0, 1) ? between(0.5, 0.75) : between(1.25, 1.6)),
  ],
  "break with food missing on 1 day in 4": ({ cut, rest, whole }) => [
    { ...cut(6, 20), misses: 0.25 },
    { ...rest(whole(7, 21)), misses: 0.25 },
    { ...cut(5, 16), misses: 0.25 },
  ],
  "break with a week missing beside it": ({ cut, rest, whole }) => {
    const gap = { ...cut(1, 1), misses: 1 };
    const both = [rest(whole(10, 21))];
    if (whole(0, 1)) both.push(gap);
    else both.unshift(gap);
    return [cut(6, 20), ...both, cut(5, 16)];
  },
  "still on a break": ({ cut, rest, whole }) => [cut(8, 24), rest(whole(8, 21))],
  "break of 5 to 8 weeks": ({ cut, rest, whole }) => [
    cut(8, 20),
    rest(whole(35, 56)),
    cut(5, 16),
  ],
  holiday: ({ cut, whole, between }) => {
    const more = between(200, 1000);
    return [
      cut(6, 20),
      { days: whole(7, 16), eats: () => more, is_break: true },
      cut(5, 16),
    ];
  },
  illness: ({ cut, whole, between, deficit }) => {
    const less = -deficit - between(300, 1000);
    return [
      cut(6, 20),
      { days: whole(3, 9), eats: () => less },
      // Then they're hungry for a few days.
      { days: whole(0, 4), eats: () => 0 },
      cut(5, 16),
    ];
  },
  "a few big days": ({ cut, whole, between }) =>
    Array.from({ length: whole(2, 5) }, () => [
      cut(3, 7),
      { days: whole(1, 4), eats: () => between(500, 2500) },
    ])
      .flat()
      .concat(cut(4, 8)),
  "big weekends every week": ({ whole, between, deficit }) => {
    const more = between(600, 1800);
    const starts = whole(0, 6);
    return [
      {
        days: weeks(whole(16, 40)),
        eats: (n) => ((n + starts) % 7 > 4 ? more - deficit : -deficit - more / 5),
      },
    ];
  },
  "big weekends, some working weeks missing": ({ whole, between, deficit }) => {
    const more = between(600, 1800);
    const [before, gap, after] = [whole(8, 20), whole(1, 3), whole(6, 16)];
    return Array.from({ length: before + gap + after }, (_, week) => [
      {
        days: 5,
        eats: () => -deficit - more / 5,
        misses: Number(week >= before && week < before + gap),
      },
      { days: 2, eats: () => more - deficit },
    ]).flat();
  },
  "bulk between cuts": ({ cut, whole, between }) => {
    const more = between(200, 600);
    return [cut(8, 20), { days: weeks(whole(8, 20)), eats: () => more }, cut(6, 16)];
  },
  "slowly raises calories": ({ cut, whole, between, deficit }) => {
    const days = weeks(whole(6, 14));
    const end = between(-50, 150);
    return [
      cut(8, 20),
      { days, eats: (n) => -deficit + ((deficit + end) * n) / days },
      { days: weeks(whole(0, 10)), eats: () => end },
    ];
  },
  "slows down, with no break": ({ cut, between }) => [
    cut(8, 20),
    cut(8, 20, between(0.4, 0.7)),
  ],
  "whole weeks missing": ({ cut, whole }) => [
    cut(6, 14),
    { ...cut(1, 4), misses: 1 },
    cut(4, 10),
    { ...cut(1, whole(1, 4)), misses: 1 },
    cut(4, 10),
  ],
  "loses weight the whole time": ({ cut }) => [cut(16, 50)],
  "some weeks looser than others": ({ whole, between, deficit }) => {
    // Up to half of what they're under by, changing over a few weeks.
    const [size, length] = [between(0.2, 0.5) * deficit, between(20, 50)];
    return [
      {
        days: weeks(whole(16, 40)),
        eats: (n) => -deficit + size * Math.sin((2 * Math.PI * n) / length),
      },
    ];
  },
  "eats the same all year": ({ whole, between }) => {
    const near = between(-80, 80);
    return [{ days: weeks(whole(26, 60)), eats: () => near }];
  },
  "never cuts, slowly gains": ({ whole, between }) => {
    const near = between(100, 400);
    return [{ days: weeks(whole(26, 60)), eats: () => near }];
  },
  "finishes losing, then stays the same": ({ cut, whole, between }) => {
    const near = between(-60, 60);
    return [cut(10, 24), { days: weeks(whole(12, 30)), eats: () => near }];
  },
};

/** `rough` people vary more from day to day, weigh themselves less and make more typos. */
function makePerson(kind: string, chance: Chance, rough = false): Person {
  const between = (low: number, high: number) => low + (high - low) * chance();
  const whole = (low: number, high: number) => Math.floor(between(low, high + 1));
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - chance())) * Math.cos(2 * Math.PI * chance());

  let kg = between(55, 140);
  let tdee = (900 + 15 * kg) * between(0.85, 1.25);
  // Between 0.3% and 1% of their weight a week, but never too little food.
  const wanted = ((kg * between(0.3, 1)) / 100 / 7) * KCAL_PER_KG;
  const deficit = Math.min(wanted, tdee - 1200);
  const eats = (share: number) => () => -deficit * share;
  const stretches = KINDS[kind]({
    between,
    whole,
    deficit,
    cut: (low, high, share = 1) => ({
      days: weeks(whole(low, high)),
      eats: eats(share),
    }),
    rest: (days, share = 0) => ({ days, eats: eats(share), is_break: true }),
  });

  const daily = rough ? between(200, 450) : between(80, 300);
  const weekly = rough ? between(50, 150) : between(0, 100);
  const weekend = chance() < 0.5 ? between(0, rough ? 700 : 400) : 0;
  const drift = between(-1, 1);
  const water_per_kcal = between(0.0003, 0.002);
  const monthly = chance() < 0.4 ? between(0.2, 1) : 0;
  const month = between(26, 33);
  const scale = rough ? between(0.4, 0.9) : between(0.2, 0.6);
  const weighs = rough ? between(0.25, 0.7) : between(0.5, 1);
  const forgets = rough ? between(0.05, 0.2) : between(0, 0.1);
  const skips_weekends = chance() < 0.12;
  const typos = rough ? 0.01 : 0.003;

  const person: Person = { days: [], breaks: [] };
  let [water, wave] = [-deficit * water_per_kcal, 0];
  for (const { days, eats, is_break, misses = 0 } of stretches) {
    const first = person.days.length;
    for (let n = 0; n < days; n++) {
      const day = first + n;
      const is_weekend = day % 7 > 4;
      // Some weeks are looser than others for everyone.
      wave = wave * 0.85 + normal() * weekly * 0.53;
      const more = is_weekend ? weekend : -weekend * 0.4;
      const over = eats(n) + more + wave + normal() * daily;
      const kcal = Math.max(300, tdee + over);
      kg += (kcal - tdee) / KCAL_PER_KG;
      tdee += ((kcal - tdee) / KCAL_PER_KG) * 14 + drift;
      water += (over * water_per_kcal - water) * 0.25;
      const swing = monthly * Math.sin((2 * Math.PI * day) / month);
      const weighed = kg + water + swing + normal() * scale;

      const is_missing =
        chance() < Math.max(misses, forgets) || (skips_weekends && is_weekend);
      const typo = chance() < typos ? [0.1, 10][whole(0, 1)] : 1;
      const mistyped = chance() < typos ? between(-15, 15) : 0;
      person.days.push({
        weight_kg:
          chance() < weighs ? Math.round((weighed + mistyped) * 10) / 10 : null,
        kcal: is_missing ? null : Math.round(kcal * typo),
      });
    }
    if (is_break) person.breaks.push({ first, last: person.days.length - 1 });
  }
  return person;
}

// Vite reads the app's modules as it does for the app.
const vite = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const load = <Module>(path: string) => vite.ssrLoadModule(path) as Promise<Module>;
const { loadModel } = await load<typeof import("../src/model")>("/src/model.ts");
const { likelyBreaks } = await load<typeof import("../src/likely")>("/src/likely.ts");
const { isShared } = await load<typeof import("../src/calendar")>("/src/calendar.ts");
const { addDays, daysBetween } =
  await load<typeof import("../src/days")>("/src/days.ts");
const wasm = readFileSync(
  new URL(import.meta.resolve("trendline-core/trendline_core.wasm")),
);
globalThis.fetch = async () =>
  new Response(wasm, { headers: { "content-type": "application/wasm" } });
const model = await loadModel();
await vite.close();

function findIn(days: readonly Logged[]): Break[] {
  const logged = days
    .map((day, n) => [addDays(FIRST, n), day] as const)
    .filter(([, { weight_kg, kcal }]) => weight_kg !== null || kcal !== null);
  const known = new Map(logged);
  const today = addDays(FIRST, days.length);
  return likelyBreaks(known, model.trend(known, null), today);
}

const find = ({ days }: Person): Span[] =>
  findIn(days).map(({ first, last }) => ({
    first: daysBetween(FIRST, first),
    last: daysBetween(FIRST, last),
  }));

/** How many times it asks, if it looks every week and they always say no. */
function countWeekly({ days }: Person): number {
  const said_no: Break[] = [];
  for (let day = 7; day <= days.length; day += 7) {
    const asked = findIn(days.slice(0, day));
    said_no.push(...asked.filter((one) => !said_no.some((no) => isShared(no, one))));
  }
  return said_no.length;
}

/** Whether it's the same break: they share at least half of all the days in either. */
function isSame(one: Span, other: Span): boolean {
  const shared = Math.min(one.last, other.last) - Math.max(one.first, other.first) + 1;
  const all = Math.max(one.last, other.last) - Math.min(one.first, other.first) + 1;
  return shared / all >= 0.5;
}

/** How far out its worse end is, in days. */
const missBy = (one: Span, other: Span) =>
  Math.max(Math.abs(one.first - other.first), Math.abs(one.last - other.last));

const percent = (part: number, all: number) =>
  all ? `${Math.round((100 * part) / all)}%` : "";

const peopleOf = (kind: string, rough: boolean, number: number): Person[] =>
  Array.from({ length: COUNT }, (_, n) =>
    makePerson(kind, chanceFrom(SEED * 1_000_003 + number * 10_007 + n), rough),
  );

function measureWeekly(kind: string, people: Person[]): string {
  const counts = people.map(countWeekly);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const asked = percent(counts.filter(Boolean).length, COUNT);
  return `| ${kind} | ${asked} | ${(total / COUNT).toFixed(2)} |`;
}

function measure(kind: string, people: Person[]): string {
  let [had, found, close2, close3, wrongly] = [0, 0, 0, 0, 0];
  for (const person of people) {
    const asked = find(person);
    for (const real of person.breaks) {
      had += 1;
      const match = asked.find((one) => isSame(one, real));
      if (!match) continue;
      found += 1;
      close2 += Number(missBy(match, real) <= 2);
      close3 += Number(missBy(match, real) <= 3);
    }
    const others = asked.filter(
      (one) => !person.breaks.some((real) => isSame(one, real)),
    );
    wrongly += Number(others.length > 0);
  }
  const cells = [
    percent(found, had),
    percent(close2, found),
    percent(close3, found),
    percent(wrongly, COUNT),
  ];
  return `| ${[kind, ...cells].join(" | ")} |`;
}

for (const rough of [false, true]) {
  console.log(
    `\n${rough ? "People whose food and weight vary more" : "Most people"}\n`,
  );
  console.log(
    options.weekly
      ? "| Kind | Ever asked | Times asked, on average |\n|---|---|---|"
      : "| Kind | Found | Within 2 days | Within 3 days | Asked about another time |\n|---|---|---|---|---|",
  );
  for (const [number, kind] of Object.keys(KINDS).entries()) {
    const people = peopleOf(kind, rough, number);
    if (!options.weekly) console.log(measure(kind, people));
    else if (people.every(({ breaks }) => !breaks.length)) {
      console.log(measureWeekly(kind, people));
    }
  }
}
