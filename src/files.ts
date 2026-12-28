/** Reading a file they've chosen, which could be from anyone. */
import { type Day, showDay } from "./days";

/**
 * Logging weight and calories every day since 1950 takes about half of what an import can
 * have. One of Cronometer's with a row for each meal reaches it sooner. A backup can have
 * more, as it takes up to four times the space for the same entries, and nobody should
 * have one that's too big to restore.
 */
export const MOST_MB = { backup: 50, import: 10 };

/** What's wrong with a file, for whoever chose it. */
export class Problem extends Error {}

/** The page that reads a kind of file. */
export type Page = "backup" | "import";
const TOO_BIG = {
  backup: "too big to be a trendline backup.",
  import:
    'more than this app can read. From Cronometer, use "Export Daily Nutrition" without a row for each meal, or "Export Biometrics".',
};
/** Enough of a file, in bytes, to tell what kind it is. */
const START = 10_000;

/** This comes before any lists in a backup, so it shows even in a damaged or newer one. */
const isBackup = (text: string) => /^\s*\{[^{}[\]]*"app"\s*:\s*"trendline"/.test(text);

/**
 * A first row with a date column, whatever is between the columns. Some of Cronometer's
 * call it a day. JSON is never one.
 */
function isCsv(text: string): boolean {
  if (/^\s*[{[]/.test(text)) return false;
  const titles = text
    .trimStart()
    .split(/[\r\n]/, 1)[0]
    .split(/[,;\t]/);
  return titles.length > 1 && titles.some((title) => /^\W*(date|day)\W*$/i.test(title));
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
  const most = MOST_MB[page];
  const isTooBig = file.size > most * 1_000_000;
  let bytes: ArrayBuffer;
  try {
    bytes = await (isTooBig ? file.slice(0, START) : file).arrayBuffer();
  } catch {
    return { problem: "This device couldn't open it." };
  }
  const text = new TextDecoder().decode(bytes);
  try {
    if (isTooBig) {
      throw new Problem(`It's over ${most} MB, which is ${TOO_BIG[page]}`);
    }
    return { found: await read(text, bytes) };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    const kind = KINDS.find(({ fits }) => fits(text));
    return kind && kind.page !== page
      ? { problem: kind.says, page: kind.page }
      : { problem: error.message };
  }
}
