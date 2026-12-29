/** What adding breaks from a file would change. The ones that are here never do. */
import { isSame, overlapping } from "./calendar";
import { named } from "./files";
import { showList } from "./numbers";
import type { Break, Calendar } from "./records";

export interface BreakMerge {
  added: readonly Break[];
  /** Whole sentences about each one that isn't added. */
  leftOut: readonly string[];
  /** Whether the file has any that are here already. */
  hasKnown: boolean;
}

const show = ({ first, last }: Break) => `${named(first)} to ${named(last)}`;
/** "Mon 5 January 2026 to Sun 18 January 2026". */
export const showBreaks = (breaks: readonly Break[]) => showList(breaks.map(show));

export function mergeBreaks(calendar: Calendar, file: readonly Break[]): BreakMerge {
  const added: Break[] = [];
  const leftOut: string[] = [];
  for (const rest of file) {
    const other = overlapping(calendar, rest, null);
    if (other && isSame(other, rest)) continue;
    let why = "";
    if (other) why = `it overlaps the one you have from ${show(other)}`;
    else if (calendar.not_breaks.some((time) => isSame(time, rest))) {
      why = "you've said here that it wasn't one, or removed or moved it";
    }
    if (why) leftOut.push(`The break from ${show(rest)} is left out, as ${why}.`);
    else added.push(rest);
  }
  return { added, leftOut, hasKnown: added.length + leftOut.length < file.length };
}
