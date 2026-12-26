/** Splitting any CSV file into rows, and writing the one trendline's terminal app reads. */
import type { Day } from "./days";
import { Problem } from "./files";
import type { Days } from "./records";
import type { Table } from "./rows";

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

export function readCsv(text: string): Table["rows"] {
  // Only the first line, and before anything else, as it can have quotes too.
  if (/^.*;/.test(text)) {
    throw new Problem(
      "It has semicolons between its columns. Save it again with commas between them, and with full stops in decimals, like 74.6.",
    );
  }
  return split(text).map((cells, n) => ({ number: n + 1, cells }));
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
