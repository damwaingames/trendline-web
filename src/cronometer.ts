/** The CSV files from Cronometer's "Export Data". */
import { addDays, type Day, MOST_AHEAD } from "./days";
import { Problem, quoted } from "./files";
import { showCount } from "./numbers";
import type { Unit } from "./records";
import { type History, readTables, type Table } from "./rows";
import { leaveOut } from "./unfinished";

type Rows = Table["rows"];

const KCAL = "Energy (kcal)";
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
  const table = pick(titles, days, { Date: "date", [KCAL]: "kcal" }, null);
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

function readUnit(cell: string, row: number): Unit {
  if (cell === "kg") return "kg";
  if (cell === "lb" || cell === "lbs") return "lb";
  throw new Problem(
    `Row ${row} has a weight in ${quoted(cell)}. Weights have to be in kg or lb.`,
  );
}

function readBiometrics(titles: string[], rows: Rows, today: Day): History {
  const kept = new Map<string, { row: Rows[number]; unit: Unit; minutes: number }>();
  let others = 0;
  for (const row of rows) {
    const cell = (title: string) => row.cells[titles.indexOf(title)] ?? "";
    if (cell("Metric") !== "Weight" || !cell("Amount")) continue;
    const unit = readUnit(cell("Unit"), row.number);
    const minutes = minutesOf(cell("Time"));
    const day = toDay(cell("Day"));
    const before = kept.get(day);
    if (before) others += 1;
    if (!before || minutes < before.minutes) kept.set(day, { row, unit, minutes });
  }
  const tables = (["kg", "lb"] as const).map((unit) => {
    const weights = [...kept.values()].filter((weight) => weight.unit === unit);
    return pick(
      titles,
      weights.map(({ row }) => row),
      { Day: "date", Amount: `weight_${unit}` },
      addDays(today, MOST_AHEAD),
    );
  });
  const history = readTables(tables);
  if (!others) return history;
  const are = others === 1 ? "is" : "are";
  return {
    ...history,
    leftOut: [
      `${showCount(others, "other weight")} ${are} left out, as the app keeps one a day: the earliest, or the first in the file if there are no times.`,
    ],
  };
}

/**
 * What's in one of its files, or null if it's from somewhere else. `modified` is the day
 * the file was last changed, if that's known.
 */
export function readCronometer(
  [{ cells: titles }, ...rows]: Rows,
  modified: Day | null,
  today: Day,
): History | null {
  const has = (...names: string[]) => names.every((name) => titles.includes(name));
  if (has("Date", "Completed")) return readNutrition(titles, rows, modified, today);
  if (has("Day", "Metric", "Unit", "Amount")) {
    return readBiometrics(titles, rows, today);
  }
  if (has("Day") && OTHERS.some((name) => has(name))) {
    throw new Problem(
      'It looks like another of Cronometer\'s files. This app can only read the ones from "Export Daily Nutrition", for calories, and "Export Biometrics", for weights.',
    );
  }
  return null;
}
