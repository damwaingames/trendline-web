/** Reading a file they've chosen, which could be from anyone. */
import { type Day, showDay } from "./days";

/** Logging every day since 1950 takes about half of this, in any file the app reads. */
const MOST_MB = 10;

/** The page that reads a kind of file. */
export type Page = "backup" | "import";

/** What's wrong with a file, for whoever chose it. */
export class Problem extends Error {
  /** Where the file belongs, if that's another page. */
  readonly page?: Page;
  constructor(message: string, page?: Page) {
    super(message);
    this.page = page;
  }
}

/** This comes before any lists in a backup, so it shows even in a damaged or newer one. */
export const isBackup = (text: string) =>
  /^\s*\{[^{}[\]]*"app"\s*:\s*"trendline"/.test(text);

/** A first row with a date column, whatever is between the columns. */
export function isCsv(text: string): boolean {
  const titles = text
    .trimStart()
    .split(/[\r\n]/, 1)[0]
    .split(/[,;\t]/);
  return titles.length > 1 && titles.some((title) => /^\W*date\W*$/i.test(title));
}

/** With the year, as it can be any. */
export const named = (day: Day) => showDay(day, "");
/** Something from the file, which could be any length. */
export const quoted = (text: string) =>
  `"${text.length > 40 ? `${text.slice(0, 40)}…` : text}"`;

/** What `read` finds in it, or the first problem that it throws. */
export async function readFile<Found>(
  file: File,
  kind: string,
  read: (text: string) => Found,
): Promise<{ found: Found } | { problem: string; page?: Page }> {
  if (file.size > MOST_MB * 1_000_000) {
    return { problem: `It's over ${MOST_MB} MB, which is too big to be ${kind}.` };
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { problem: "This device couldn't open it." };
  }
  try {
    return { found: read(text) };
  } catch (error) {
    if (error instanceof Problem) {
      return { problem: error.message, page: error.page };
    }
    throw error;
  }
}
