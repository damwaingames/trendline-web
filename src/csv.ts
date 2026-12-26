/** The CSV file that this app and trendline's terminal app both read and write. */
import { readCronometer } from "./cronometer";
import { addDays, type Day, MOST_AHEAD } from "./days";
import { Problem } from "./files";
import type { Days } from "./records";
import { type History, readTables } from "./rows";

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

/** One of these, or of Cronometer's. `modified` is when the file was last changed. */
export function readCsv(text: string, modified: Day, today: Day): History {
  // Only the first line, and before anything else, as it can have quotes too.
  if (/^.*;/.test(text)) {
    throw new Problem(
      "It has semicolons between its columns. Save it again with commas between them, and with full stops in decimals, like 74.6.",
    );
  }
  const rows = split(text).map((cells, n) => ({ number: n + 1, cells }));
  return (
    readCronometer(rows, modified, today) ??
    readTables([{ rows, last: addDays(today, MOST_AHEAD) }])
  );
}

/**
 * One that either app can read, from days in order. Numbers are written in full, so they
 * come back exactly the same.
 */
export function makeCsv(days: Days, made: Day): File {
  const rows = [...days].map(([day, { weight_kg, kcal }]) =>
    [day, weight_kg ?? "", kcal ?? ""].join(","),
  );
  const text = ["date,weight_kg,kcal", ...rows, ""].join("\r\n");
  return new File([text], `trendline-${made}.csv`, { type: "text/csv" });
}
