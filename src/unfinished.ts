/** Days in a file that weren't over, or weren't logged. */
import type { Day } from "./days";
import { named, Problem } from "./files";
import { showCount } from "./numbers";
import { isEmpty } from "./records";
import type { History } from "./rows";

/**
 * Drops calories that may not be all they ate that day, in a file from another app.
 * `exported` is the day it was made, if there's a way to tell.
 */
export function leaveOut(history: History, exported: Day | null, today: Day): History {
  const from = exported && exported < today ? exported : today;
  const days = new Map(history.days);
  let unfinished = 0;
  let zeros = 0;
  for (const [day, logged] of history.days) {
    if (logged.kcal === null) continue;
    if (day >= from) unfinished += 1;
    else if (logged.kcal === 0) zeros += 1;
    else continue;
    const rest = { ...logged, kcal: null };
    if (isEmpty(rest)) days.delete(day);
    else days.set(day, rest);
  }
  const leftOut = [
    unfinished &&
      `Calories from ${named(from)} on are left out, as that day may not have been over when you exported the file. If it was, you can log its calories yourself.`,
    zeros &&
      `The 0 calories for ${showCount(zeros, "day")} are left out, as ${zeros === 1 ? "that day" : "those days"} may not have been logged.`,
  ].filter((says) => typeof says === "string");
  if (!days.size) {
    throw new Problem(`There's nothing in it to import. ${leftOut.join(" ")}`);
  }
  return { ...history, days, leftOut };
}
