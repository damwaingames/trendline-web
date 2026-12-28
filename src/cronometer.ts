/** The CSV files from Cronometer's "Export Data". */
import { addDays, type Day, MOST_AHEAD } from "./days";
import { Problem, quoted } from "./files";
import { PARTS, type Part } from "./records";
import {
  type History,
  isAmountName,
  type LeftOut,
  nameOf,
  readTables,
  type Table,
} from "./rows";
import { countLeftOut } from "./sources";
import { leaveOut } from "./unfinished";

type Rows = Table["rows"];

const KCAL = "Energy (kcal)";
const FOOD_COLUMNS = {
  Date: "date",
  [KCAL]: "kcal",
  "Protein (g)": "protein_g",
  "Fat (g)": "fat_g",
  // The total. It has net carbs too.
  "Carbs (g)": "carbs_g",
  "Fiber (g)": "fibre_g",
};
/** Its other files have a day and one of these. */
const OTHERS = ["Food Name", "Exercise", "Note"];

/** Old files can have 2017-5-26. */
const toDay = (cell: string) =>
  cell.replace(
    /^(\d{4})-(\d\d?)-(\d\d?)$/,
    (_, year, month, day) =>
      `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`,
  );

/** Only these columns, with the names that rows.ts knows them by. */
function pick(
  titles: string[],
  rows: Rows,
  names: Record<string, string>,
  last: Day | null,
): Table {
  const places = Object.keys(names).map((name) => titles.indexOf(name));
  const picked = rows.map(({ number, cells }) => ({
    number,
    // Any after the last title show that a decimal comma has split a number.
    cells: [
      ...places.map((place) => cells[place] ?? ""),
      ...cells.slice(titles.length),
    ],
  }));
  return {
    rows: [{ number: 1, cells: Object.values(names) }, ...picked],
    last,
    toDay,
  };
}

function readNutrition(
  titles: string[],
  rows: Rows,
  modified: Day | null,
  today: Day,
): History {
  if (!titles.includes(KCAL)) {
    const energy = titles.find((title) => title.startsWith("Energy"));
    throw new Problem(
      `It has no ${quoted(KCAL)} column${energy ? `, only ${quoted(energy)}` : ""}. This app needs calories in kcal.`,
    );
  }
  const group = titles.indexOf("Group");
  // Each meal can have a row too.
  const days = rows.filter(({ cells }) => group < 0 || cells[group] === "Total");
  // Food can be planned, so any day will do.
  const table = pick(titles, days, FOOD_COLUMNS, null);
  return leaveOut(readTables([table]), modified, today);
}

/** Minutes after midnight for "8:33 AM" or "20:33", or after any time if there isn't one. */
function minutesOf(cell: string): number {
  const [, hour, minute, half] =
    /^(\d\d?):(\d\d)(?::\d\d)?\s*([AP]M)?$/i.exec(cell) ?? [];
  if (!hour) return Number.POSITIVE_INFINITY;
  const hours = half
    ? (Number(hour) % 12) + (half.toUpperCase() === "PM" ? 12 : 0)
    : Number(hour);
  return hours * 60 + Number(minute);
}

/** Its names for what this app calls something else. */
const RENAMED = new Map([
  ["hips", "hip"],
  ["bicep", "upper_arm"],
  ["biceps", "upper_arm"],
  ["shoulder", "shoulders"],
]);
/** What a chest is depends on whether they fill in a bust too. */
const CHESTS = new Map([
  ["bust", "chest"],
  ["chest", "underbust"],
]);
const LENGTH_UNITS = new Map([
  ["cm", "cm"],
  ["in", "in"],
  ["inches", "in"],
]);
const isBust = (metric: string) => /^bust\b/i.test(metric);

interface Metric {
  /** Without its unit, such as "weight", "body_fat", "waist" or "left_thigh". */
  name: string;
  what: "weight" | "body fat reading" | "size";
  /** For a thigh that could be either side, `name` is left_thigh and this is thigh. */
  unsided?: Part;
}

/** What one of its metrics is here, or null if the app doesn't keep it. */
function readMetric(metric: string, hasBust: boolean): Metric | null {
  const plain = nameOf(metric);
  if (plain === "weight") return { name: plain, what: "weight" };
  if (plain === "body_fat") return { name: plain, what: "body fat reading" };
  // People can add their own, so these can have a side.
  const [, side = "", part = ""] =
    /^(left_|right_)?(.+?)(?:_(?:size|measurement|circumference))?$/.exec(plain) ?? [];
  const name = side + ((hasBust && CHESTS.get(part)) || (RENAMED.get(part) ?? part));
  if (isAmountName(`${name}_cm`)) return { name, what: "size" };
  const unsided = PARTS.find((one) => one === name);
  return unsided ? { name: `left_${name}`, what: "size", unsided } : null;
}

/** The column it would be in one of trendline's files, or null if its unit won't do. */
function columnFor({ name, what }: Metric, unit: string, row: number): string | null {
  if (what === "body fat reading") return unit === "%" ? name : null;
  if (what === "size") {
    const found = LENGTH_UNITS.get(unit);
    return found ? `${name}_${found}` : null;
  }
  if (["kg", "lb", "lbs"].includes(unit)) return `${name}_${unit}`;
  throw new Problem(
    `Row ${row} has a weight in ${quoted(unit)}. Weights have to be in kg or lb.`,
  );
}

const WHY_ONE =
  "the app keeps one a day: the earliest, or the first in the file if there are no times";

function readBiometrics(titles: string[], rows: Rows, today: Day): History {
  type Kept = Metric & { row: Rows[number]; column: string; minutes: number };
  const kept = new Map<string, Kept>();
  let leftOut: readonly LeftOut[] = [];
  const cell = ({ cells }: Rows[number], title: string) =>
    cells[titles.indexOf(title)] ?? "";
  const filled = rows.filter((row) => cell(row, "Amount"));
  const hasBust = filled.some((row) => isBust(cell(row, "Metric")));
  for (const row of filled) {
    const metric = readMetric(cell(row, "Metric"), hasBust);
    if (!metric) continue;
    const { name, what, unsided } = metric;
    const column = columnFor(metric, cell(row, "Unit"), row.number);
    if (!column) {
      const why =
        what === "size" ? "sizes have to be in cm or in" : "body fat has to be in %";
      leftOut = countLeftOut(leftOut, what, 1, why);
      continue;
    }
    const minutes = minutesOf(cell(row, "Time"));
    const key = `${toDay(cell(row, "Day"))} ${unsided ?? name}`;
    const before = kept.get(key);
    if (before) leftOut = countLeftOut(leftOut, `other ${what}`, 1, WHY_ONE);
    if (!before || minutes < before.minutes) {
      kept.set(key, { ...metric, row, column, minutes });
    }
  }

  const all = [...kept.values()];
  const tables = (found: Kept[]) =>
    [...new Set(found.map(({ column }) => column))].map((column) =>
      pick(
        titles,
        found.filter((one) => one.column === column).map(({ row }) => row),
        { Day: "date", Amount: column },
        addDays(today, MOST_AHEAD),
      ),
    );
  const unsided = PARTS.flatMap((part) => {
    const { days } = readTables(tables(all.filter((one) => one.unsided === part)));
    return [...days].flatMap(([day, { [`left_${part}_cm` as const]: cm }]) =>
      cm === undefined ? [] : [{ day, part, cm }],
    );
  });
  const sided = readTables(tables(all.filter((one) => !one.unsided)));
  return { ...sided, unsided, hasBust, leftOut };
}

/**
 * What's in one of its files, or null if it's from somewhere else. `modified` is the day
 * the file was last changed, if that's known.
 */
export function readCronometer(
  all: Rows,
  modified: Day | null,
  today: Day,
): History | null {
  const [{ cells: titles }, ...rows] = all.map(({ number, cells }) => ({
    number,
    cells: cells.map((cell) => cell.trim()),
  }));
  const has = (...names: string[]) => names.every((name) => titles.includes(name));
  if (has("Date", "Completed")) return readNutrition(titles, rows, modified, today);
  if (has("Day", "Metric", "Unit", "Amount")) {
    return readBiometrics(titles, rows, today);
  }
  if (has("Day") && OTHERS.some((name) => has(name))) {
    throw new Problem(
      'It looks like another of Cronometer\'s files. This app can only read the ones from "Export Daily Nutrition", for food, and "Export Biometrics", for weight, body fat and sizes.',
    );
  }
  return null;
}
