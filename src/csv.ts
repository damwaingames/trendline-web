/** Splitting any CSV file into rows, and writing the one trendline's terminal app reads. */
import type { Day } from "./days";
import { Problem } from "./files";
import { AMOUNTS, type BodyFat, type Break, type Days, NOTHING } from "./records";
import { BREAK_UNTIL, type Table } from "./rows";

/** One cell, and the comma or line ending after it. Quotes only count at its start. */
const CELL = /(?:"([^"]*(?:""[^"]*)*)"|([^",\r\n][^,\r\n]*)?)(,|\r\n|\n|\r|$)/y;

function split(text: string): string[][] {
  const rows: string[][] = [[]];
  CELL.lastIndex = 0;
  while (true) {
    const found = CELL.exec(text);
    if (!found) throw new Problem(`Row ${rows.length} has a quote mark on its own.`);
    const [, inQuotes, plain = "", end] = found;
    rows[rows.length - 1].push(inQuotes?.replaceAll('""', '"') ?? plain);
    if (!end) return rows;
    if (end !== ",") rows.push([]);
  }
}

export function readCsv(text: string): Table["rows"] {
  // Only the first line, and before anything else, as it can have quotes too.
  if (/^.*;/.test(text)) {
    throw new Problem(
      "It has semicolons between its columns. Save it again with commas between them, and with full stops in decimals, like 74.6.",
    );
  }
  return split(text).map((cells, n) => ({ number: n + 1, cells }));
}

const write = (value: string | number | null | undefined) => {
  const cell = String(value ?? "");
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
};
const readingOf = (fat?: BodyFat) => {
  if (!fat) return ["", "", ""];
  const { low, high, method, device } = fat;
  return [low === high ? low : `${low}-${high}`, method, device];
};

/**
 * One that either app can read. Numbers are written in full, so they come back exactly the
 * same. A day's second body fat reading gets a row of its own. The terminal app's 0.6.0 and
 * older refuse the column for breaks, so it's only there if there are any.
 */
export function makeCsv(days: Days, breaks: readonly Break[], made: Day): File {
  const until = new Map(breaks.map(({ first, last }) => [first, last]));
  const end = (cell?: string) => (breaks.length ? [cell] : []);
  const rows: (string | number | null | undefined)[][] = [
    [
      ...["date", ...AMOUNTS, "body_fat", "body_fat_method", "body_fat_device"],
      ...end(BREAK_UNTIL),
    ],
  ];
  for (const day of [...new Set([...days.keys(), ...until.keys()])].sort()) {
    const logged = days.get(day) ?? NOTHING;
    const [first, ...others] = logged.body_fat ?? [];
    const amounts = AMOUNTS.map((name) => logged[name]);
    rows.push([day, ...amounts, ...readingOf(first), ...end(until.get(day))]);
    for (const fat of others) {
      rows.push([day, ...AMOUNTS.map(() => ""), ...readingOf(fat), ...end()]);
    }
  }
  const text = [...rows.map((row) => row.map(write).join(",")), ""].join("\r\n");
  return new File([text], `trendline-${made}.csv`, { type: "text/csv" });
}
