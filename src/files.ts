/** Reading a file they've chosen, which could be from anyone. */
import { type Day, showDay } from "./days";

/** Logging every day since 1950 takes about half of this, in any file the app reads. */
export const MOST_MB = 10;

/** What's wrong with a file, for whoever chose it. */
export class Problem extends Error {}

/** The page that reads a kind of file. */
export type Page = "backup" | "import";
const EXPECTED = {
  backup: "a trendline backup",
  import: "a file from MacroFactor or trendline",
};

/** This comes before any lists in a backup, so it shows even in a damaged or newer one. */
const isBackup = (text: string) => /^\s*\{[^{}[\]]*"app"\s*:\s*"trendline"/.test(text);

/** A first row with a date column, whatever is between the columns. JSON is never one. */
function isCsv(text: string): boolean {
  if (/^\s*[{[]/.test(text)) return false;
  const titles = text
    .trimStart()
    .split(/[\r\n]/, 1)[0]
    .split(/[,;\t]/);
  return titles.length > 1 && titles.some((title) => /^\W*date\W*$/i.test(title));
}

export const isZip = (text: string) => text.startsWith("PK\x03\x04");
/** The names of the files in a zip aren't packed. */
const isSpreadsheet = (text: string) => isZip(text) && text.includes("xl/work");

/** The files that are clear, and where each belongs. */
const KINDS: { fits: (text: string) => boolean; page: Page; says: string }[] = [
  { fits: isBackup, page: "backup", says: "It's a trendline backup." },
  { fits: isSpreadsheet, page: "import", says: "It looks like a spreadsheet." },
  { fits: isCsv, page: "import", says: "It looks like a CSV file." },
];

/** With the year, as it can be any. */
export const named = (day: Day) => showDay(day, "");
/** Something from the file, which could be any length. */
export const quoted = (text: string) =>
  `"${text.length > 40 ? `${text.slice(0, 40)}…` : text}"`;

/**
 * What `read` finds in it, or what's wrong. That's the first problem `read` throws, unless
 * the file belongs on another page.
 */
export async function readFile<Found>(
  file: File,
  page: Page,
  read: (text: string, bytes: ArrayBuffer) => Found | Promise<Found>,
): Promise<{ found: Found } | { problem: string; page?: Page }> {
  if (file.size > MOST_MB * 1_000_000) {
    return {
      problem: `It's over ${MOST_MB} MB, which is too big to be ${EXPECTED[page]}.`,
    };
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { problem: "This device couldn't open it." };
  }
  const text = new TextDecoder().decode(bytes);
  try {
    return { found: await read(text, bytes) };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    const kind = KINDS.find(({ fits }) => fits(text));
    return kind && kind.page !== page
      ? { problem: kind.says, page: kind.page }
      : { problem: error.message };
  }
}
