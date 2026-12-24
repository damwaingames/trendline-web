/** The CSV file that this app and trendline's terminal app both read and write. */
import { addDays, type Day, FIRST_DAY, isDay, MOST_AHEAD } from "./days";
import { isBackup, named, Problem, quoted, readFile } from "./files";
import { isFood, isWeight, KG_PER, kcalLimit, weightLimit } from "./numbers";
import { type Days, isEmpty, type Logged, NOTHING, type Unit } from "./records";

export interface History {
  /** Only days with a weight or calories. */
  days: Map<Day, Logged>;
  /** What else is in it, such as "macros". This app doesn't keep any of it. */
  others: string[];
}

const WEIGHTS: Record<string, Unit> = {
  weight_kg: "kg",
  weight_lb: "lb",
  weight_lbs: "lb",
};
const OTHERS = [
  ["macros", /^(protein|fat|carbs)_g$/],
  ["fibre", /^fib(re|er)_g$/],
  ["body fat", /^(body_fat(_method|_device)?|fat_percent)$/],
  [
    "measurements",
    /^(waist|hip|abdomen|neck|shoulders|chest|underbust|(left|right)_(upper_arm|forearm|wrist|thigh|calf|ankle))_(cm|in)$/,
  ],
] as const;

type Column =
  | { is: "date" | "calories" | "unnamed" }
  | { is: "weight"; unit: Unit }
  | { is: "other"; name: string };

/** One cell, and the comma or line ending after it. Quotes only count at its start. */
const CELL = /(?:"([^"]*(?:""[^"]*)*)"|([^",\r\n][^,\r\n]*)?)(,|\r\n|\n|\r|$)/y;

function split(text: string): string[][] {
  const rows: string[][] = [[]];
  CELL.lastIndex = 0;
  while (true) {
    const found = CELL.exec(text);
    if (!found) throw new Problem(`Row ${rows.length} has a quote mark on its own.`);
    const [, inQuotes, plain = "", end] = found;
    rows[rows.length - 1].push((inQuotes?.replaceAll('""', '"') ?? plain).trim());
    if (!end) return rows;
    if (end !== ",") rows.push([]);
  }
}

/** The terminal app takes the same names, so "Weight (kg)" is weight_kg. */
const nameOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

function readColumn(title: string): Column {
  const name = nameOf(title);
  if (!title) return { is: "unnamed" };
  if (name === "date") return { is: "date" };
  if (name === "kcal" || name === "calories_kcal") return { is: "calories" };
  if (Object.hasOwn(WEIGHTS, name)) return { is: "weight", unit: WEIGHTS[name] };
  const other = OTHERS.find(([, names]) => names.test(name));
  if (other) return { is: "other", name: other[0] };
  throw new Problem(`It has a column this app doesn't know: ${quoted(title)}.`);
}

function readHeader(titles: string[]): Column[] {
  if (!titles.some((title) => nameOf(title) === "date")) {
    throw new Problem(
      'It has to be a CSV file with the names of its columns in the first row, and one of them has to be "date".',
    );
  }
  const columns = titles.map(readColumn);
  for (const is of ["date", "weight", "calories"]) {
    if (columns.filter((column) => column.is === is).length > 1) {
      throw new Problem(`It has two columns for ${is}.`);
    }
  }
  return columns;
}

function readDate(cell: string, row: string, today: Day): Day {
  if (!cell) throw new Problem(`${row} has no date.`);
  if (!isDay(cell)) {
    throw new Problem(
      `${row} has the date ${quoted(cell)}. Dates have to be real ones, written like 2026-01-31.`,
    );
  }
  if (cell < FIRST_DAY || cell > addDays(today, MOST_AHEAD)) {
    throw new Problem(
      `${row} has the date ${named(cell)}. Dates have to be from 1950 up to today.`,
    );
  }
  return cell;
}

/** Unlike in a box, a comma isn't a guess. It could be a decimal or thousands. */
function readNumber(cell: string, found: string): number {
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(cell)) return Number(cell);
  throw new Problem(
    cell.includes(",")
      ? `${found}. Write decimals with a full stop, like 74.6, and leave commas out of thousands, like 2100.`
      : `${found}, which isn't a number.`,
  );
}

function read(text: string, today: Day): History {
  if (isBackup(text)) throw new Problem("It's a trendline backup.", "backup");
  // Only the first line, and before anything else, as it can have quotes too.
  if (/^.*;/.test(text)) {
    throw new Problem(
      "It has semicolons between its columns. Save it again with commas between them, and with full stops in decimals, like 74.6.",
    );
  }
  const [titles, ...rows] = split(text);
  const columns = readHeader(titles);
  const dated = columns.findIndex(({ is }) => is === "date");
  const days: History["days"] = new Map();
  const others = new Set<string>();
  for (const [n, cells] of rows.entries()) {
    if (cells.every((cell) => !cell)) continue;
    const row = `Row ${n + 2}`;
    const day = readDate(cells[dated] ?? "", row, today);
    const logged = { ...(days.get(day) ?? NOTHING) };
    for (const [at, cell] of cells.entries()) {
      if (!cell) continue;
      const column = columns[at] ?? { is: "unnamed" };
      if (column.is === "unnamed") {
        throw new Problem(
          `${row} has ${quoted(cell)} in a column with no name. If it has decimals, write them with a full stop, like 74.6.`,
        );
      }
      if (column.is === "other") others.add(column.name);
      if (column.is === "weight") {
        const found = `${row} has ${quoted(cell)} for weight`;
        if (logged.weight_kg !== null) {
          throw new Problem(`${row} has a second weight for ${named(day)}.`);
        }
        logged.weight_kg = readNumber(cell, found) * KG_PER[column.unit];
        if (!isWeight(logged.weight_kg)) {
          throw new Problem(`${found}. ${weightLimit(column.unit)}`);
        }
      }
      if (column.is === "calories") {
        const found = `${row} has ${quoted(cell)} for calories`;
        if (logged.kcal !== null) {
          throw new Problem(
            `${row} has a second number of calories for ${named(day)}.`,
          );
        }
        // Adding 0 is for "-0".
        logged.kcal = readNumber(cell, found) + 0;
        if (!isFood(logged.kcal)) throw new Problem(`${found}. ${kcalLimit(0)}`);
      }
    }
    if (!isEmpty(logged)) days.set(day, logged);
  }
  if (!days.size) throw new Problem("It has no weights or calories.");
  const names = OTHERS.map(([name]) => name).filter((name) => others.has(name));
  return { days, others: names };
}

/** What's in a file, or what's wrong with it. */
export const readHistory = (file: File, today: Day) =>
  readFile(file, "a file from trendline", (text) => read(text, today));

/**
 * One that either app can read. Numbers are written in full, so they come back exactly the
 * same.
 */
export function makeCsv(days: Days, made: Day): File {
  const rows = [...days]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, { weight_kg, kcal }]) => [day, weight_kg ?? "", kcal ?? ""].join(","));
  const text = ["date,weight_kg,kcal", ...rows, ""].join("\r\n");
  return new File([text], `trendline-${made}.csv`, { type: "text/csv" });
}
