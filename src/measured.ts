/** Measurements, and what comes from them and height, as in the terminal app. */
import { type Day, showDay } from "./days";
import { inTitle, labelOf } from "./describe";
import type { TrendDay } from "./model";
import { round, showList, showNumber, sizeOf } from "./numbers";
import {
  type ChartName,
  type Days,
  GARMENTS,
  type Garment,
  LENGTHS,
  type Logged,
  type Settings,
} from "./records";
import { MEASURED_FOR, NO_SIZE, sizeOn } from "./sizes";

/** Every one there is, oldest first. */
type Values<Value> = { day: Day; value: Value }[];

export interface Measured {
  key: ChartName;
  name: string;
  values: Values<number>;
  places: number;
  /** A chart covers at least this much, so small changes look small. */
  least: number;
  unit: string;
  /** What to log or set if there aren't any. */
  needs: string;
}

/** What to log or set if there aren't any. */
export interface Missing {
  name: string;
  needs: string;
}
export interface Row {
  name: string;
  /** Its chart, if it has one. */
  key?: ChartName;
  latest: string;
  day: string;
  /** How it's changed since the time before, if there's something to say about that. */
  since_before?: string;
  since_first?: string;
}
/** With only two times, both are the same. */
export const changesIn = ({ since_before, since_first }: Row): string[] => [
  ...new Set([since_before, since_first].filter((change) => change !== undefined)),
];

export const GARMENT_NAMES: Readonly<Record<Garment, string>> = {
  dress: "Dress",
  bra: "Bra",
  trousers: "Trousers",
  shirt: "Shirt",
  jacket: "Jacket",
};
export const systemName = (system: string) => (system === "in" ? "inches" : system);
export const lengthsFor = (garment: Garment) =>
  showList(MEASURED_FOR[garment].map(labelOf));

/** Whether there's anything of theirs to show, apart from their weight. */
export const hasBody = (days: Days) =>
  [...days.values()].some(
    (day) => day.body_fat?.length || LENGTHS.some((name) => day[name] !== undefined),
  );

const byDate = (days: Days) => [...days].sort(([a], [b]) => (a < b ? -1 : 1));
const ratio = (top?: number | null, bottom?: number | null) =>
  top && bottom ? top / bottom : null;

function each<Value>(days: Days, value: (day: Logged) => Value | null): Values<Value> {
  return byDate(days).flatMap(([day, logged]) => {
    const found = value(logged);
    return found === null ? [] : [{ day, value: found }];
  });
}

export const measuredLengths = (days: Days, settings: Settings): Measured[] =>
  LENGTHS.map((name) => ({
    key: name,
    name: inTitle(labelOf(name)),
    values: each(days, (day) => ratio(day[name], sizeOf(name, settings))),
    places: 1,
    least: 4 / sizeOf(name, settings),
    unit: ` ${settings.length_unit}`,
    needs: "",
  }));

/** BMI is from the trend, on each day they weighed themselves. */
export function measuredRatios(
  days: Days,
  trend: readonly TrendDay[],
  { height_cm }: Settings,
): Measured[] {
  const needsHeight = "Needs your height, in settings";
  const bmi = trend.flatMap(({ date, weight_kg, trend_kg }) =>
    height_cm && weight_kg !== null
      ? [{ day: date, value: trend_kg / (height_cm / 100) ** 2 }]
      : [],
  );
  return [
    {
      key: "waist_to_hip",
      name: "Waist to hip",
      values: each(days, ({ waist_cm, hip_cm }) => ratio(waist_cm, hip_cm)),
      places: 2,
      least: 0.04,
      unit: "",
      needs: "Needs both on one day",
    },
    {
      key: "waist_to_height",
      name: "Waist to height",
      values: each(days, ({ waist_cm }) => ratio(waist_cm, height_cm)),
      places: 2,
      least: 0.04,
      unit: "",
      needs: height_cm ? "Needs a waist" : needsHeight,
    },
    {
      key: "bmi",
      name: "BMI",
      values: bmi,
      places: 1,
      least: 1,
      unit: "",
      needs: height_cm ? "Needs a weigh-in" : needsHeight,
    },
  ];
}

/** Compares the latest with the time before, and with the first. */
function compare<Value>(
  values: Values<Value>,
  say: (then: Values<Value>[number]) => string | undefined,
): Pick<Row, "since_before" | "since_first"> {
  const [before, first] = [values.at(-2), values[0]];
  return before ? { since_before: say(before), since_first: say(first) } : {};
}

/** What to show for the latest, and for the ones before. */
export function rowFor(
  { key, name, values, places, unit, needs }: Measured,
  now: Day,
): Row | Missing {
  const latest = values.at(-1);
  if (!latest) return { name, needs };
  const show = (value: number) => showNumber(round(value, places), places);
  return {
    key,
    name,
    latest: show(latest.value) + unit,
    day: showDay(latest.day, now),
    ...compare(values, ({ day, value }) => {
      const moved = round(latest.value - value, places);
      const how = moved
        ? `${moved > 0 ? "Up" : "Down"} ${show(Math.abs(moved))}`
        : "No change";
      return `${how} since ${showDay(day, now)}`;
    }),
  };
}

/** The size of each garment they've chosen a system for. */
export function sizeRows(days: Days, { sizes }: Settings, now: Day): (Row | Missing)[] {
  return GARMENTS.flatMap((garment): (Row | Missing)[] => {
    const system = sizes[garment];
    if (!system) return [];
    const name = `${GARMENT_NAMES[garment]} (${systemName(system)})`;
    const values = each(days, (day) => sizeOn(day, garment, system));
    const latest = values.at(-1);
    if (!latest) {
      const sameDay = MEASURED_FOR[garment].length > 1 ? " on one day" : "";
      return [{ name, needs: `Needs ${lengthsFor(garment)}${sameDay}` }];
    }
    return [
      {
        name,
        latest: inTitle(latest.value),
        day: showDay(latest.day, now),
        // The charts don't say anything about sizes past their ends.
        ...compare(values, ({ day, value }) => {
          if (value === NO_SIZE) return undefined;
          return value === latest.value
            ? `No change since ${showDay(day, now)}`
            : `Was ${value} on ${showDay(day, now)}`;
        }),
      },
    ];
  });
}
