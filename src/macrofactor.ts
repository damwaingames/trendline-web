/** MacroFactor's Granular Export. */
import { addDays, type Day, isDay, MOST_AHEAD } from "./days";
import { Problem } from "./files";
import { type History, readTables, type Table } from "./rows";
import { readSheets } from "./spreadsheet";
import { leaveOut } from "./unfinished";

const BODY = "Body Metrics";
/**
 * The terminal app reads these too. The others repeat them, or are MacroFactor's own trend
 * and estimates.
 */
const SHEETS: Record<string, Pick<Table, "isMixed" | "isByEye"> & { isFood?: true }> = {
  "Calories & Macros": { isFood: true },
  // Its only column for this app is fibre, among dozens of others.
  Micronutrients: { isFood: true, isMixed: true },
  "Scale Weight": {},
  Measurements: {},
  [BODY]: { isByEye: true },
};

/** The day it was exported, if it still has the name MacroFactor gave it. */
function exportedOn(name: string): Day | null {
  const day = name
    .match(/^MacroFactor-(\d{4})(\d\d)(\d\d)/)
    ?.slice(1)
    .join("-");
  return isDay(day) ? day : null;
}

const NAMES: [RegExp, string][] = [
  [/Hips/, "Hip"],
  [/Bicep/, "Upper Arm"],
  [/Visual Body Fat Assessment/, "Body Fat"],
];

/**
 * The body sheet with the names used here. trendline's chest is the fullest part, so that's
 * their bust, and their chest is an underbust. If they've never filled in a bust, their
 * chest is the only one they have, so it stays as it is.
 */
function renameBody(rows: Table["rows"]): { rows: Table["rows"]; hasBust: boolean } {
  const [titles, ...rest] = rows;
  const busts = (titles?.cells ?? []).flatMap((title, at) =>
    title.startsWith("Bust") ? [at] : [],
  );
  const hasBust = rest.some(({ cells }) => busts.some((at) => cells[at]));
  const chests: [RegExp, string][] = hasBust
    ? [
        [/Chest/, "Underbust"],
        [/^Bust/, "Chest"],
      ]
    : [[/^Bust/, "Underbust"]];
  const cells = (titles?.cells ?? []).map((title) =>
    [...NAMES, ...chests].reduce((name, [old, next]) => name.replace(old, next), title),
  );
  return { rows: [{ number: titles?.number ?? 1, cells }, ...rest], hasBust };
}

export async function readMacroFactor(
  file: ArrayBuffer,
  name: string,
  today: Day,
): Promise<History> {
  const names = Object.keys(SHEETS);
  const sheets = await readSheets(file, names);
  if (!sheets.length) {
    throw new Problem(
      `It has none of the sheets this app reads: ${names.join(", ")}. In MacroFactor, choose More, Data Management, Data Export, then Granular Export. This app can't read a Quick Export.`,
    );
  }
  let hasBust = false;
  const tables = sheets.map((sheet) => {
    const { isFood, ...how } = SHEETS[sheet.sheet ?? ""];
    // Food can be planned.
    const table = {
      ...sheet,
      ...how,
      last: isFood ? null : addDays(today, MOST_AHEAD),
    };
    if (sheet.sheet !== BODY) return table;
    const body = renameBody(sheet.rows);
    hasBust = body.hasBust;
    return { ...table, rows: body.rows };
  });
  const history = readTables(tables);
  return leaveOut({ ...history, hasBust }, exportedOn(name), today);
}
