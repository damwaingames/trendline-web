/** MacroFactor's Granular Export. */
import { addDays, type Day, isDay, MOST_AHEAD } from "./days";
import { Problem } from "./files";
import { type History, readTables } from "./rows";
import { readSheets } from "./spreadsheet";
import { leaveOut } from "./unfinished";

const FOOD = "Calories & Macros";
/** The others repeat these, or are MacroFactor's own trend and estimates. */
const SHEETS = [FOOD, "Scale Weight"];

/** The day it was exported, if it still has the name MacroFactor gave it. */
function exportedOn(name: string): Day | null {
  const day = name
    .match(/^MacroFactor-(\d{4})(\d\d)(\d\d)/)
    ?.slice(1)
    .join("-");
  return isDay(day) ? day : null;
}

export async function readMacroFactor(
  file: ArrayBuffer,
  name: string,
  today: Day,
): Promise<History> {
  const sheets = await readSheets(file, SHEETS);
  if (!sheets.length) {
    throw new Problem(
      `It has no "${SHEETS.join('" or "')}" sheet. In MacroFactor, choose More, Data Management, Data Export, then Granular Export. This app can't read a Quick Export.`,
    );
  }
  // Food can be planned.
  const tables = sheets.map((table) => ({
    ...table,
    last: table.sheet === FOOD ? null : addDays(today, MOST_AHEAD),
  }));
  return leaveOut(readTables(tables), exportedOn(name), today);
}
