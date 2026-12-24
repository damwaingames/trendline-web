/** MacroFactor's Granular Export. */
import { type History, readTables } from "./csv";
import type { Day } from "./days";
import { Problem } from "./files";
import { showCount } from "./numbers";
import { isEmpty } from "./records";
import { readSheets } from "./spreadsheet";

/** The others repeat these, or are MacroFactor's own trend and estimates. */
const SHEETS = ["Calories & Macros", "Scale Weight"];

/** Drops calories that may not be all they ate that day. */
function leaveOut(history: History, today: Day): History {
  const days = new Map(history.days);
  let unfinished = 0;
  let zeros = 0;
  for (const [day, logged] of history.days) {
    if (logged.kcal === null) continue;
    if (day >= today) unfinished += 1;
    else if (logged.kcal === 0) zeros += 1;
    else continue;
    const rest = { ...logged, kcal: null };
    if (isEmpty(rest)) days.delete(day);
    else days.set(day, rest);
  }
  const leftOut = [
    unfinished && "Calories from today on are left out, as the day isn't over.",
    zeros &&
      `The 0 calories for ${showCount(zeros, "day")} are left out, as ${zeros === 1 ? "that day" : "those days"} may not have been logged.`,
  ].filter((says) => typeof says === "string");
  if (!days.size) {
    throw new Problem(`There's nothing in it to import. ${leftOut.join(" ")}`);
  }
  return { ...history, days, leftOut };
}

export async function readMacroFactor(file: ArrayBuffer, today: Day): Promise<History> {
  const tables = await readSheets(file, SHEETS);
  if (!tables.length) {
    throw new Problem(
      `It has no "${SHEETS.join('" or "')}" sheet. In MacroFactor, choose More, Data Management, Data Export, then Granular Export. This app can't read a Quick Export.`,
    );
  }
  return leaveOut(readTables(tables, today), today);
}
