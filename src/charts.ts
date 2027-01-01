/** Every chart, worked out from what's logged: its numbers, and what to draw. */
import { asTarget, BOUNDS, isVaried } from "./basis";
import { addDays, type Day, daysBetween, monthsBefore, showDay } from "./days";
import { inTitle, labelOf } from "./describe";
import {
  changesIn,
  type Measured,
  measuredLengths,
  measuredRatios,
  rowFor,
} from "./measured";
import { type LeanNow, type Model, type TrendDay, tdeeOn } from "./model";
import { KG_PER, mean, round, showCount, showNumber, showRange } from "./numbers";
import {
  type Amount,
  CHARTS,
  type ChartName,
  type Days,
  FOOD,
  isPossible,
  type Records,
  type Week,
} from "./records";
import { scalesIn } from "./scales";
import { findWait, thisWeek } from "./targets";

/** How far back a chart goes. The numbers are days, or months if it says so. */
const TIMES = {
  "1 week": { days: 7 },
  "2 weeks": { days: 14 },
  "4 weeks": { days: 28 },
  "1 month": { months: 1 },
  "3 months": { months: 3 },
  "6 months": { months: 6 },
  "1 year": { months: 12 },
  Everything: null,
} as const;
export type Time = keyof typeof TIMES;
export const ALL_TIMES = Object.keys(TIMES) as Time[];

/** What charts are worked out from. */
export interface About {
  records: Records;
  trend: readonly TrendDay[];
  model: Model;
  now: Day;
}

type Values = (number | null)[];
/** One number, or the least and the most. It's empty without any. */
type Ends = readonly number[];

/** Part of what a day has, in the text under the heading and in the table. */
interface Column {
  name: string;
  /** By itself, with its unit. It's "" if there's nothing to say. */
  says: (n: number) => string;
  cell: (n: number) => string;
}

interface Drawn {
  /** Every day across it. */
  days: Day[];
  /** Which of those there's something to say about. */
  stops: number[];
  columns: Column[];
  caption: string;
  /** Whether they were on a break each day, if they were on any. */
  breaks?: boolean[];
}
export interface Lines extends Drawn {
  is: "line";
  /** A number on it, with its unit. */
  show: (value: number) => string;
  points: Values;
  /** What the line is called, and what each mark is. */
  line: string;
  dots?: { name: string; values: Values };
  /** These don't change the scale, so a typo can't. */
  aside?: { name: string; values: Values };
  ranges?: { name: string; ends: Ends[] };
  /** It covers at least this much from top to bottom, so small changes look small. */
  least: number;
}
export interface Bars extends Drawn {
  is: "bars";
  bar: string;
  values: Values;
  targets: Ends[];
}

/** Something about the whole of a chart. A large one has these under its graph. */
interface Fact {
  name: string;
  value: string;
}
interface Note {
  says: string;
  /** Whether the facts say it too. */
  isFact?: boolean;
}

export interface Chart {
  /** The latest, or the average for food. */
  figure: string;
  notes: Note[];
  facts?: Fact[];
  /** How far it moved over this time. The main screen leaves it out, to stay short. */
  change?: string;
  /** Why there's no graph, if there isn't. */
  needs: string;
  graph: Lines | Bars | null;
}

/** The ones that aren't logged as an amount, which have names already. */
const NAMES: Record<Exclude<ChartName, Amount>, string> = {
  weight: "Trend weight",
  tdee: "TDEE",
  waist_to_hip: "Waist to hip",
  waist_to_height: "Waist to height",
  bmi: "BMI",
  body_fat: "Body fat",
};
const isAmount = (name: ChartName): name is ChartName & Amount =>
  !Object.hasOwn(NAMES, name);
export const titleOf = (name: ChartName) =>
  isAmount(name) ? inTitle(labelOf(name)) : NAMES[name];

const WEIGHT_AND_FOOD: readonly ChartName[] = ["weight", "tdee", ...FOOD];
/** The charts in the order they're listed, by what they're about. */
export const GROUPS: { label: string; names: readonly ChartName[] }[] = [
  { label: "Weight and food", names: WEIGHT_AND_FOOD },
  { label: "Body", names: CHARTS.filter((name) => !WEIGHT_AND_FOOD.includes(name)) },
];

const firstOf = (days: Days, now: Day) => [now, ...days.keys()].sort()[0];

function countOf(time: Time, days: Days, now: Day): number {
  const back = TIMES[time];
  if (!back) return daysBetween(firstOf(days, now), now) + 1;
  return "days" in back ? back.days : daysBetween(monthsBefore(now, back.months), now);
}

/** Whether a longer time than this has anything more in it. */
export const isMoreThan = (time: Time, days: Days, now: Day) =>
  countOf("Everything", days, now) > countOf(time, days, now);

interface Span {
  /** How many days there'd be if they'd logged for long enough. */
  count: number;
  days: Day[];
}

/** The days up to `last`, from no earlier than the first with anything logged. */
function spanOf(time: Time, days: Days, now: Day, last: Day): Span {
  const count = countOf(time, days, now);
  // Dates sort as text.
  const [, from] = [addDays(last, 1 - count), firstOf(days, now)].sort();
  const length = Math.max(0, daysBetween(from, last) + 1);
  return { count, days: Array.from({ length }, (_, n) => addDays(from, n)) };
}

const stopsIn = (days: Day[], ...lists: ((n: number) => boolean)[]) =>
  days.map((_, n) => n).filter((n) => lists.some((has) => has(n)));
const show = (value: number, places = 0) => showNumber(round(value, places), places);

function weight({ records, trend, now }: About, { count, days }: Span): Chart {
  const { unit } = records.settings;
  const latest = trend.at(-1);
  if (!latest) {
    return {
      figure: "",
      notes: [],
      needs: "This needs at least one weigh-in.",
      graph: null,
    };
  }
  const notes: Note[] = [];
  if (latest.date !== now) {
    notes.push({ says: lastWeighed(trend, now) });
  }
  const per = KG_PER[unit];
  const all = onEach(trend, days);
  const points = all.map((day) => day && day.trend_kg / per);
  const weighed = (left_out: boolean) =>
    all.map((day) =>
      day?.weight_kg && day.left_out === left_out ? day.weight_kg / per : null,
    );
  const [dots, aside] = [weighed(false), weighed(true)];
  const figure = `${show(latest.trend_kg / per, 1)} ${unit}`;
  const stops = stopsIn(days, (n) => points[n] !== null);
  if (!stops.length) {
    return {
      figure,
      notes,
      needs: "There are no weigh-ins in this time.",
      graph: null,
    };
  }
  const before = trend.slice(-count - 1)[0];
  const moved = round(latest.trend_kg / per - before.trend_kg / per, 2);
  const weighIn = (n: number) => dots[n] ?? aside[n];
  const isAside = aside.some((kg) => kg !== null);
  const change = showChange(moved, 2, unit);
  return {
    figure,
    notes,
    ...(before !== latest && {
      change: `${change} since ${showDay(before.date, now)}.`,
      facts: [{ name: CHANGE, value: change }],
    }),
    needs: "",
    graph: {
      is: "line",
      show: (value) => `${show(value, 1)} ${unit}`,
      days,
      stops,
      caption: `Trend and weigh-ins in ${unit}`,
      points,
      line: "Trend",
      dots: { name: "Weigh-in", values: dots },
      ...(isAside && {
        aside: {
          name: "Weigh-in left out of the trend, at the edge if it doesn't fit",
          values: aside,
        },
      }),
      least: 2 / per,
      columns: [
        {
          name: "Trend",
          says: (n) => `Trend ${show(points[n] ?? 0, 1)} ${unit}`,
          cell: (n) => show(points[n] ?? 0, 1),
        },
        {
          name: "Weigh-in",
          says: (n) => {
            const value = weighIn(n);
            if (value === null) return "No weigh-in";
            const out = aside[n] === null ? "" : ", left out";
            return `Weigh-in ${show(value, 1)} ${unit}${out}`;
          },
          cell: (n) => {
            const value = weighIn(n);
            if (value === null) return "";
            return `${show(value, 1)}${aside[n] === null ? "" : " (left out)"}`;
          },
        },
      ],
    },
  };
}

const CHANGE = "Change over this time";

const lastWeighed = (trend: readonly TrendDay[], now: Day) =>
  `Your last weigh-in was on ${showDay(trend[trend.length - 1].date, now)}.`;

/** "Down 1.24 kg", or "No change". */
function showChange(moved: number, places: number, unit: string): string {
  if (!moved) return "No change";
  const by = `${show(Math.abs(moved), places)}${unit && ` ${unit}`}`;
  return `${moved > 0 ? "Up" : "Down"} ${by}`;
}

/** What the trend has for each of these days. */
const onEach = (trend: readonly TrendDay[], days: Day[]) =>
  days.map((day) => trend[daysBetween(trend[0].date, day)] ?? null);

/** Tdee.svelte has its text, which is on the main screen without a graph too. */
function tdee({ records, trend, model, now }: About, { days }: Span): Chart {
  const { settings } = records;
  const latest = model.tdee(trend, records.days, settings.guess_kcal);
  const none = { figure: "", notes: [], needs: "", graph: null };
  if (!latest) return none;
  const all = onEach(trend, days).map((day) => day && tdeeOn(day));
  const stops = stopsIn(days, (n) => all[n] !== null);
  if (!stops.length) return { ...none, needs: lastWeighed(trend, now) };
  const ends = all.map((day) => (day ? [day.low, day.high] : []));
  const range = {
    name: "Likely range",
    says: (n: number) => `Likely ${showRange(ends[n])} kcal`,
    cell: (n: number) => showRange(ends[n]),
  };
  const graph: Lines = {
    is: "line",
    show: (value) => `${show(value)} kcal`,
    days,
    stops,
    caption: "TDEE in kcal",
    points: all.map((day) => day?.kcal ?? null),
    line: "TDEE",
    ranges: { name: "Likely range", ends },
    least: 300,
    columns: [
      {
        name: "TDEE",
        says: (n) => `TDEE ${show(all[n]?.kcal ?? 0)} kcal`,
        cell: (n) => show(all[n]?.kcal ?? 0),
      },
      range,
    ],
  };
  // Until the wait is over, it mostly follows what they eat.
  return findWait(settings, records.days, now)
    ? { ...none, graph: { ...graph, points: days.map(() => null), columns: [range] } }
    : { ...none, graph };
}

type Food = (typeof FOOD)[number];
type Targets = Partial<Record<Food, Ends>>;

/** What a week's calories make each target, or one of its days'. */
function targetsFor(model: Model, { macros, fibre_g }: Week, kcal: number): Targets {
  const grams = macros && model.grams(kcal, macros);
  return {
    kcal: [kcal],
    ...(grams && {
      protein_g: grams.protein,
      fat_g: [grams.fat],
      carbs_g: grams.carbs,
    }),
    ...(fibre_g && { fibre_g: [fibre_g] }),
  };
}

/**
 * What they were aiming for on each of these days. A week they accepted carries on until
 * the next one starts. Before the first, there's only fibre, which doesn't need a week.
 */
function targetsOn({ records, model, now }: About, days: Day[]): Targets[] {
  const { settings, calendar } = records;
  if (settings.plan.kind === "supervised") return days.map(() => ({}));
  const weeks = records.weeks.filter((week) => isPossible(week, now));
  const { fibre_g } = settings.macros;
  let next = 0;
  let [until, planned]: [Day, ReturnType<typeof thisWeek>] = ["", []];
  return days.map((day) => {
    while (next < weeks.length && weeks[next].start <= day) {
      next += 1;
      until = "";
    }
    const week = weeks[next - 1];
    if (!week) return fibre_g ? { fibre_g: [fibre_g] } : {};
    if (day > until) {
      planned = thisWeek(model, calendar, week, day);
      until = planned[6].date;
    }
    const kcal = planned[6 - daysBetween(day, until)].kcal;
    return kcal === null ? {} : targetsFor(model, week, kcal);
  });
}

/** How far over a target, or under it if it's negative. Anywhere in a range is neither. */
const apart = (value: number, target: Ends) =>
  Math.max(0, value - target[target.length - 1]) - Math.max(0, target[0] - value);

/**
 * How many days were above and below, and by how much on average. Above the least isn't
 * missing a target, and nor is below the most.
 */
function summaryOf(
  name: Food,
  values: Values,
  targets: Ends[],
  unit: string,
): (Fact & { says: string })[] {
  const all = values.flatMap((value, n) =>
    value === null || !targets[n].length ? [] : [round(apart(value, targets[n]), 0)],
  );
  return [
    { where: "above", fine: "least", far: all.filter((by) => by > 0) },
    { where: "below", fine: "most", far: all.filter((by) => by < 0).map((by) => -by) },
  ]
    .filter(({ fine, far }) => far.length && BOUNDS[name] !== fine)
    .map(({ where, far }) => {
      const by = `${show(mean(far))} ${unit}`;
      return {
        name: `${inTitle(where)} the target`,
        value: `${showCount(far.length, "day")}, by ${by}`,
        says:
          far.length === 1
            ? `1 day was ${where} the target, by ${by}.`
            : `${show(far.length)} days were ${where} the target, by ${by} on average.`,
      };
    });
}

function food(about: About, { days }: Span, name: Food): Chart {
  const { records, model, now } = about;
  const { settings } = records;
  const unit = name === "kcal" ? "kcal" : "g";
  const label = labelOf(name);
  const title = inTitle(label);
  const values = days.map((day) => records.days.get(day)?.[name] ?? null);
  const targets = targetsOn(about, days).map((target) => target[name] ?? []);
  const logged = values.filter((value) => value !== null);

  const inWords = (ends: Ends) => asTarget(name, `${showRange([...ends])} ${unit}`);
  const week = records.weeks.findLast(
    (week) => week.start <= now && isPossible(week, now),
  );
  const target = week
    ? targetsFor(model, week, week.kcal)[name]
    : targetsOn(about, [now])[0][name];
  const notes: Note[] = [];
  if (settings.plan.kind === "own") {
    if (target) {
      const average = week && isVaried(week) && name !== "fibre_g" ? " on average" : "";
      notes.push({ says: `Your target now is ${inWords(target)} a day${average}.` });
    } else if (name !== "fibre_g") {
      notes.push({
        says: week
          ? "There's no target for this, as this week's was set without a goal weight or your body fat."
          : "You don't have a target yet.",
      });
    }
  }
  if (!logged.length) {
    const ever = [...records.days].some(([day, all]) => day < now && all[name] != null);
    const when = ever ? "in this time" : "yet";
    return { figure: "", notes, needs: `No ${label} logged ${when}.`, graph: null };
  }
  const hasTarget = targets.some((ends) => ends.length);
  const places = name === "kcal" ? 0 : 1;
  const figure = `${show(mean(logged))} ${unit}`;
  const summary = summaryOf(name, values, targets, unit);
  const says =
    logged.length === 1
      ? "You logged 1 day."
      : `That's the average of the ${show(logged.length)} days you logged.`;
  return {
    figure,
    notes: [
      { says, isFact: true },
      ...notes,
      ...summary.map(({ says }) => ({ says, isFact: true })),
    ],
    facts: [
      { name: "Average", value: figure },
      { name: "Days logged", value: show(logged.length) },
      ...summary,
    ],
    needs: "",
    graph: {
      is: "bars",
      days,
      stops: stopsIn(
        days,
        (n) => values[n] !== null,
        (n) => targets[n].length > 0,
      ),
      caption: `${title} in ${unit}`,
      bar: title,
      values,
      targets,
      columns: [
        {
          name: title,
          says: (n) => {
            const value = values[n];
            return value === null
              ? "Not logged"
              : `${title} ${showNumber(round(value, places), 0, places)} ${unit}`;
          },
          cell: (n) => {
            const value = values[n];
            return value === null ? "" : showNumber(round(value, places), 0, places);
          },
        },
        ...(hasTarget
          ? [
              {
                name: "Target",
                says: (n: number) =>
                  targets[n].length ? `Target ${inWords(targets[n])}` : "",
                cell: (n: number) =>
                  targets[n].length ? asTarget(name, showRange([...targets[n]])) : "",
              },
            ]
          : []),
      ],
    },
  };
}

const FROM = { dexa: "your DEXA", eye: "your estimate" };

/** Each day's body fat goes by the readings there were by then. */
function bodyFat({ records, trend, model, now }: About, { days }: Span): Chart {
  const { macros } = records.settings;
  const none = { figure: "", notes: [], needs: "", graph: null };
  const latest = trend.at(-1);
  if (!latest) return { ...none, needs: "This needs at least one weigh-in." };
  const known = new Map([...records.days].filter(([day]) => day <= now));
  const scale = scalesIn(known, records.renamed_scales)[0] ?? null;
  const lean = model.leanMass(trend, known, macros, scale, latest.date);
  if (!lean) {
    const which = macros.use_scale
      ? "a DEXA, an estimate or a recent reading from a scale"
      : "a DEXA or an estimate";
    return { ...none, needs: `This needs ${which}.` };
  }
  const share = (kg: number, { trend_kg }: TrendDay) => 100 * (1 - kg / trend_kg);
  const figure = `${show(share(lean.kg, latest), 1)}%`;
  const ends = [share(lean.high_kg, latest), share(lean.low_kg, latest)].map((end) =>
    show(end),
  );
  const says =
    lean.method === "scale"
      ? "That's the average from your scale over 7 days."
      : `It's likely ${ends[0] === ends[1] ? `about ${ends[0]}` : `between ${ends.join("% and ")}`}%, from ${FROM[lean.method]}.`;
  const notes = [{ says }];

  const leanOn =
    lean.method === "scale"
      ? (day: TrendDay, n: number) => {
          // Its readings only count for a week, so there's no need to give it any more.
          const week = trend.slice(Math.max(0, n - 7), n + 1);
          const dates = Array.from({ length: 8 }, (_, ago) => addDays(day.date, -ago));
          const readings = new Map(
            dates.flatMap((date) => {
              const logged = known.get(date);
              return logged ? [[date, logged] as const] : [];
            }),
          );
          return model.leanMass(week, readings, macros, scale, day.date)?.kg ?? null;
        }
      : byReading(model, known, trend, macros);
  const all = onEach(trend, days);
  const points = all.map((day) => {
    if (!day) return null;
    const kg = leanOn(day, daysBetween(trend[0].date, day.date));
    return kg === null ? null : share(kg, day);
  });
  const stops = stopsIn(days, (n) => points[n] !== null);
  if (!stops.length) {
    const isOld = latest.date < days[0];
    const needs = isOld ? lastWeighed(trend, now) : "Weigh in again for a graph.";
    return { figure, notes, needs, graph: null };
  }
  return {
    figure,
    notes,
    needs: "",
    graph: {
      is: "line",
      show: (value) => `${show(value, 1)}%`,
      days,
      stops,
      caption: "Body fat as a % of your weight",
      points,
      line: "Body fat",
      least: 4,
      columns: [
        {
          name: "Body fat",
          says: (n) => `Body fat ${show(points[n] ?? 0, 1)}%`,
          cell: (n) => show(points[n] ?? 0, 1),
        },
      ],
    },
  };
}

/** From the last DEXA or estimate by each day, and their weight since. */
function byReading(
  model: Model,
  days: Days,
  trend: readonly TrendDay[],
  macros: Records["settings"]["macros"],
) {
  const readings: Pick<LeanNow, "method" | "day" | "percent">[] = [...days]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([day, { body_fat = [] }]) => {
      // A DEXA counts over an estimate from the same day.
      const best =
        body_fat.find(({ method }) => method === "dexa") ??
        body_fat.find(({ method }) => method === "eye");
      return best ? [{ method: best.method, day, percent: best }] : [];
    });
  return (day: TrendDay): number | null => {
    const reading = readings.findLast((reading) => reading.day <= day.date);
    if (!reading) return null;
    const then = trend[Math.max(0, daysBetween(trend[0].date, reading.day))];
    return model.leanAt(reading, macros, then.trend_kg, day.trend_kg);
  };
}

function measured(
  { records, trend, now }: About,
  { days }: Span,
  name: ChartName,
): Chart {
  const { settings } = records;
  const found = [
    ...measuredLengths(records.days, settings),
    ...measuredRatios(records.days, trend, settings),
  ].find(({ key }) => key === name) as Measured;
  const row = rowFor(found, now);
  if ("needs" in row) {
    const needs = row.needs ? `${row.needs}.` : "This hasn't been measured yet.";
    return { figure: "", notes: [], needs, graph: null };
  }
  const { values, places, unit } = found;
  const by = new Map(values.map(({ day, value }) => [day, value]));
  const points = days.map((day) => by.get(day) ?? null);
  const stops = stopsIn(days, (n) => points[n] !== null);
  const notes = [
    `${name === "bmi" ? "Your last weigh-in was" : "Measured"} on ${row.day}.`,
    ...changesIn(row).map((change) => `${change}.`),
  ].map((says) => ({ says }));
  if (!stops.length) {
    return {
      figure: row.latest,
      notes,
      needs: "There's nothing from this time.",
      graph: null,
    };
  }
  const cell = (n: number) => show(points[n] ?? 0, places);
  return {
    figure: row.latest,
    notes,
    needs: "",
    graph: {
      is: "line",
      show: (value) => show(value, places) + unit,
      days,
      stops,
      caption: `${found.name}${unit && ` in ${unit === " in" ? "inches" : "cm"}`}`,
      points,
      line: found.name,
      ...(name !== "bmi" && { dots: { name: "Measured", values: points } }),
      least: found.least,
      columns: [
        { name: found.name, says: (n) => `${found.name} ${cell(n)}${unit}`, cell },
      ],
    },
  };
}

/** A care team's diet has none, as any that were planned don't change it. */
export const breaksIn = ({ settings, calendar }: Records) =>
  settings.plan.kind === "supervised" ? [] : calendar.breaks;

/** Marks the days on a break, which every chart does the same way. */
function withBreaks({ records }: About, chart: Chart): Chart {
  const { graph } = chart;
  if (!graph) return chart;
  const all = breaksIn(records);
  const breaks = graph.days.map((day) =>
    all.some(({ first, last }) => first <= day && day <= last),
  );
  if (!breaks.includes(true)) return chart;
  const says = (n: number) => (breaks[n] ? "On a break" : "");
  const columns = [...graph.columns, { name: "Break", says, cell: says }];
  return { ...chart, graph: { ...graph, breaks, columns } };
}

/** How far a line moved, and its ends. */
function withFacts(chart: Chart): Chart {
  const { graph, facts = [] } = chart;
  if (graph?.is !== "line") return chart;
  const values = graph.points.filter((value) => value !== null);
  if (values.length < 2) return chart;
  const { show } = graph;
  // The same as the difference between what it shows for each.
  const moved = values[values.length - 1] - values[0];
  const by = show(Math.abs(moved));
  const change = /[1-9]/.test(by) ? `${moved > 0 ? "Up" : "Down"} ${by}` : "No change";
  return {
    ...chart,
    facts: [
      ...(facts.length ? facts : [{ name: CHANGE, value: change }]),
      { name: "Highest", value: show(Math.max(...values)) },
      { name: "Lowest", value: show(Math.min(...values)) },
    ],
  };
}

const isFood = (name: ChartName): name is Food =>
  (FOOD as readonly string[]).includes(name);

function find(about: About, name: ChartName, time: Time): Chart {
  const { records, now } = about;
  const { days } = records;
  // Today isn't over, so its food can't be compared with a whole day's.
  if (isFood(name)) return food(about, spanOf(time, days, now, addDays(now, -1)), name);
  const span = spanOf(time, days, now, now);
  if (name === "weight") return weight(about, span);
  if (name === "tdee") return tdee(about, span);
  return name === "body_fat" ? bodyFat(about, span) : measured(about, span, name);
}

export const chartOf = (about: About, name: ChartName, time: Time): Chart =>
  withBreaks(about, withFacts(find(about, name, time)));

/** The latest of each one there is, or the average of the last 4 weeks for food. */
export function latestOf(about: About): Map<ChartName, string> {
  const { records, trend, model, now } = about;
  const { settings, days } = records;
  const found = new Map<ChartName, string>();
  // Going through every day once for these is much quicker than once for each chart.
  for (const each of [
    ...measuredLengths(days, settings),
    ...measuredRatios(days, trend, settings),
  ]) {
    const row = rowFor(each, now);
    if ("latest" in row) found.set(each.key, row.latest);
  }
  const burn =
    !findWait(settings, days, now) && model.tdee(trend, days, settings.guess_kcal);
  if (burn) found.set("tdee", `${show(burn.kcal)} kcal`);
  for (const name of ["weight", ...FOOD, "body_fat"] as const) {
    const { figure } = find(about, name, "4 weeks");
    if (figure) found.set(name, figure);
  }
  return found;
}
