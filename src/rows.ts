/** The rules for rows of entries, whichever file they're from. */
import { isShared } from "./calendar";
import { type Day, FIRST_DAY, isDay, LAST_DAY } from "./days";
import { labelOf } from "./describe";
import { named, Problem, quoted } from "./files";
import { amountLimit, IMPERIAL, isAmount, isSpan, SPAN_LIMIT, sizeOf } from "./numbers";
import {
  AMOUNTS,
  type Amount,
  type Break,
  type Days,
  isEmpty,
  isSameSource,
  isSameSpan,
  type Logged,
  METHODS,
  type Part,
  type Source,
  type Span,
  withChange,
} from "./records";

export interface History {
  /** Only days with something the app keeps. */
  days: Days;
  breaks: readonly Break[];
  /** Body fat readings when the file doesn't say where they came from. */
  unsourced: ReadonlyMap<Day, Span>;
  /** Their own estimates from MacroFactor, which are only added if they want them. */
  estimates: ReadonlyMap<Day, Span>;
  /** Sizes when the file doesn't say which side they're of. */
  unsided: readonly Unsided[];
  /** Whether its bust is saved as chest, and its chest as underbust. */
  hasBust: boolean;
  /** Whole sentences about food that isn't added. */
  foodLeftOut: readonly string[];
  /** Everything else that isn't. */
  leftOut: readonly LeftOut[];
}
export interface Unsided {
  day: Day;
  part: Part;
  cm: number;
}
/** Things in the file that aren't added, such as 2 sizes. */
export interface LeftOut {
  what: string;
  many: number;
  why: string;
}

/** A CSV file, or one sheet of a spreadsheet. */
export interface Table {
  sheet?: string;
  /** The first has the titles. They're numbered as they are in the file. */
  rows: { number: number; cells: string[] }[];
  /** The last day it can have, or null for any. */
  last: Day | null;
  /** Turns a date into one like 2026-01-31, if they aren't written that way. */
  toDay?: (cell: string) => string;
  /** Whether it has a lot that isn't for this app, so columns it doesn't know are fine. */
  isMixed?: boolean;
  /** Whether body fat with no source is their own estimate. */
  isByEye?: boolean;
}

const FAT_COLUMNS = ["body_fat", "body_fat_method", "body_fat_device"] as const;
type FatColumn = (typeof FAT_COLUMNS)[number];
/** A break's last day, on the row for its first. */
export const BREAK_UNTIL = "break_until";
const ALIASES = new Map([
  ["calories_kcal", "kcal"],
  ["fiber_g", "fibre_g"],
  ["fat_percent", "body_fat"],
]);
const METRIC = new Map([
  ["lb", "kg"],
  ["lbs", "kg"],
  ["in", "cm"],
]);
/** The terminal app skips these too, as they're worked out from the rest. */
const WORKED_OUT = [
  "waist_to_hip_ratio",
  "waist_to_height_ratio",
  "est_dress_size_uk",
  "est_bra_size_uk",
];

type Column =
  | { is: "unnamed" | "skipped" }
  | { is: "date"; name: "date" }
  | { is: "break"; name: typeof BREAK_UNTIL }
  | { is: "amount"; name: Amount; imperial: boolean }
  | { is: "body fat"; name: FatColumn };

/** The terminal app takes the same names, so "Weight (kg)" is weight_kg. */
export const nameOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
export const isAmountName = (name: string): name is Amount =>
  (AMOUNTS as readonly string[]).includes(name);
const isFatColumn = (name: string): name is FatColumn =>
  (FAT_COLUMNS as readonly string[]).includes(name);

function readColumn(title: string, it: string, isMixed: boolean): Column {
  const plain = nameOf(title);
  const name = ALIASES.get(plain) ?? plain;
  if (!title) return { is: "unnamed" };
  if (name === "date") return { is: "date", name };
  if (name === BREAK_UNTIL) return { is: "break", name };
  if (isAmountName(name)) return { is: "amount", name, imperial: false };
  if (isFatColumn(name)) return { is: "body fat", name };
  const [, stem, unit] = /^(.+)_([a-z]+)$/.exec(name) ?? [];
  const metric = `${stem}_${METRIC.get(unit)}`;
  if (isAmountName(metric)) return { is: "amount", name: metric, imperial: true };
  if (isMixed || WORKED_OUT.includes(name)) return { is: "skipped" };
  throw new Problem(
    `${it} has a column this app doesn't know: ${quoted(title)}. Weights have to be in kg or lb, calories in kcal, food in g, and measurements in cm or in.`,
  );
}

function readHeader({ sheet, rows: [titles], isMixed = false }: Table): Column[] {
  const it = sheet ? `The ${quoted(sheet)} sheet` : "It";
  const cells = (titles?.cells ?? []).map((title) => title.trim());
  if (!cells.some((title) => nameOf(title) === "date")) {
    const names =
      'the names of its columns in the first row, and one of them has to be "date".';
    throw new Problem(
      sheet
        ? `${it} has to have ${names}`
        : `It has to be a CSV file with ${names} MacroFactor's .xlsx file and two of Cronometer's CSV files work too.`,
    );
  }
  const columns = cells.map((title) => readColumn(title, it, isMixed));
  const found = new Set<string>();
  for (const column of columns) {
    if (!("name" in column)) continue;
    const what =
      column.is === "amount" ? labelOf(column.name) : column.name.replaceAll("_", " ");
    if (found.has(what)) throw new Problem(`${it} has two columns for ${what}.`);
    found.add(what);
  }
  return columns;
}

const DAY_LIMITS = "Dates have to be from 1950 up to today.";
const BREAK_LIMITS = "Breaks have to be from 1950 to 2099.";

function readDate(
  cell: string,
  row: string,
  last: Day | null,
  limits = DAY_LIMITS,
): Day {
  if (!cell) throw new Problem(`${row} has no date.`);
  if (!isDay(cell)) {
    throw new Problem(
      `${row} has the date ${quoted(cell)}. Dates have to be real ones, written like 2026-01-31.`,
    );
  }
  if (cell < FIRST_DAY || (last && cell > last)) {
    throw new Problem(`${row} has the date ${named(cell)}. ${limits}`);
  }
  return cell;
}

const NUMBER = String.raw`(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const ONE = new RegExp(`^[+-]?${NUMBER}$`, "i");
const ONE_OR_TWO = new RegExp(`^(${NUMBER})(?:\\s*-\\s*(${NUMBER}))?$`, "i");
const NO_COMMAS =
  "Write decimals with a full stop, like 74.6, and leave commas out of thousands, like 2100.";

/** In metric. Unlike in a box, a comma isn't a guess. It could be a decimal or thousands. */
function readAmount(
  cell: string,
  { name, imperial }: { name: Amount; imperial: boolean },
  row: string,
): number {
  const found = `${row} has ${quoted(cell)} for ${labelOf(name)}`;
  if (!ONE.test(cell)) {
    throw new Problem(
      cell.includes(",") ? `${found}. ${NO_COMMAS}` : `${found}, which isn't a number.`,
    );
  }
  // Adding 0 is for "-0".
  const value = Number(cell) * (imperial ? sizeOf(name, IMPERIAL) : 1) + 0;
  if (!isAmount(name, value)) {
    throw new Problem(`${found}. ${amountLimit(name, imperial)}`);
  }
  return value;
}

/** "31.4", "31.4%" or "28-32". */
export function readSpan(cell: string, row: string): Span {
  const found = `${row} has ${quoted(cell)} for body fat`;
  const [, low, high = low] = ONE_OR_TWO.exec(cell.replaceAll("%", "").trim()) ?? [];
  if (!low) {
    throw new Problem(
      `${found}. ${cell.includes(",") ? NO_COMMAS : "It has to be a percentage or a range, like 31.4 or 28-32."}`,
    );
  }
  const span = { low: Number(low), high: Number(high) };
  if (!isSpan(span)) throw new Problem(`${found}. ${SPAN_LIMIT}`);
  return span;
}

/** Where a reading is from, or null if the row doesn't say. */
function readSource(
  fat: Partial<Record<FatColumn, string>>,
  row: string,
): Source | null {
  if (!fat.body_fat_method && !fat.body_fat_device) return null;
  const text = fat.body_fat_method ?? "scale";
  const method = METHODS.find((method) => method === text.toLowerCase());
  if (!method) {
    throw new Problem(
      `${row} has ${quoted(text)} for body fat method. It has to be scale, dexa or eye.`,
    );
  }
  return { method, device: fat.body_fat_device ?? "" };
}

/** One row, whatever the others have. */
interface Row {
  /** What to call it in a message. */
  row: string;
  day: Day;
  rest: Break | null;
  amounts: Map<Amount, number>;
  /** The source is null if the row doesn't say. */
  fat: { source: Source | null; span: Span } | null;
}

function readBreak(first: Day, until: string, row: string): Break {
  const last = readDate(until, row, LAST_DAY, BREAK_LIMITS);
  if (last < first) {
    throw new Problem(
      `${row} has a break that ends before it starts, from ${named(first)} to ${named(last)}.`,
    );
  }
  return { first, last };
}

function readRow(
  { sheet, last, toDay = (cell) => cell }: Table,
  columns: Column[],
  { number, cells }: Table["rows"][number],
): Row {
  const row = `Row ${number}${sheet ? ` of ${quoted(sheet)}` : ""}`;
  const cellOf = (what: Column["is"]) =>
    (cells[columns.findIndex(({ is }) => is === what)] ?? "").trim();
  const amounts: Row["amounts"] = new Map();
  const fat: Partial<Record<FatColumn, string>> = {};
  for (const [at, whole] of cells.entries()) {
    const cell = whole.trim();
    if (!cell) continue;
    const column = columns[at] ?? { is: "unnamed" };
    if (column.is === "unnamed") {
      throw new Problem(
        `${row} has ${quoted(cell)} in a column with no name. If it has decimals, write them with a full stop, like 74.6.`,
      );
    }
    if (column.is === "amount") amounts.set(column.name, readAmount(cell, column, row));
    if (column.is === "body fat") {
      // A scale's name is kept as it is, or it would be another scale.
      fat[column.name] = column.name === "body_fat_device" ? whole : cell;
    }
  }
  const date = toDay(cellOf("date"));
  const until = cellOf("break");
  const isLogged = amounts.size > 0 || Object.keys(fat).length > 0;
  // A row with only a break can be for any day that's planned.
  const day =
    until && !isLogged
      ? readDate(date, row, LAST_DAY, BREAK_LIMITS)
      : readDate(date, row, last);
  const rest = until ? readBreak(day, toDay(until), row) : null;
  const source = readSource(fat, row);
  if (!fat.body_fat) {
    if (!source) return { row, day, rest, amounts, fat: null };
    throw new Problem(`${row} says where body fat came from, but not what it was.`);
  }
  const span = readSpan(fat.body_fat, row);
  return { row, day, rest, amounts, fat: { source, span } };
}

type Found = Record<"unsourced" | "estimates", Map<Day, Span>> & {
  days: Map<Day, Logged>;
  breaks: Break[];
};

/**
 * Adds a row to what's been found. `seen` is what its own table has had so far. Another
 * sheet can have the same thing for a day, but one can't have it twice.
 */
function addRow(
  { row, day, rest, amounts, fat }: Row,
  { days, breaks, unsourced, estimates }: Found,
  seen: Set<string>,
  isByEye: boolean,
) {
  const old = days.get(day);
  const check = (key: string, what: string, isDifferent: boolean) => {
    if (seen.has(`${day} ${key}`)) {
      throw new Problem(`${row} has a second ${what} for ${named(day)}.`);
    }
    seen.add(`${day} ${key}`);
    if (isDifferent) {
      throw new Problem(
        `${row} has a different ${what} for ${named(day)} than another sheet does.`,
      );
    }
  };

  if (rest) {
    const other = breaks.find((one) => isShared(one, rest));
    if (other) {
      throw new Problem(
        `${row} has a break that overlaps the file's one from ${named(other.first)} to ${named(other.last)}.`,
      );
    }
    breaks.push(rest);
  }
  for (const [name, value] of amounts) {
    const before = old?.[name] ?? null;
    const what = name === "kcal" ? "number of calories" : labelOf(name);
    check(name, what, before !== null && before !== value);
  }
  const change: Partial<Logged> = Object.fromEntries(amounts);
  if (fat) {
    const { source, span } = fat;
    const others = isByEye ? estimates : unsourced;
    const before = source
      ? old?.body_fat?.find((reading) => isSameSource(reading, source))
      : others.get(day);
    check(
      `body fat ${JSON.stringify(source)}`,
      "body fat reading from the same source",
      before !== undefined && !isSameSpan(before, span),
    );
    if (source) change.body_fat = [{ ...source, ...span }];
    else others.set(day, span);
  }
  if (!isEmpty(change)) days.set(day, withChange(old, change));
}

export function readTables(tables: Table[]): History {
  const found: Found = {
    days: new Map(),
    breaks: [],
    unsourced: new Map(),
    estimates: new Map(),
  };
  for (const table of tables) {
    const columns = readHeader(table);
    const seen = new Set<string>();
    for (const row of table.rows.slice(1)) {
      if (row.cells.every((cell) => !cell.trim())) continue;
      addRow(readRow(table, columns, row), found, seen, table.isByEye ?? false);
    }
  }
  return { ...found, unsided: [], hasBust: false, foodLeftOut: [], leftOut: [] };
}
