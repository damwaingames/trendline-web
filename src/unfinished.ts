/** Days in a file that weren't over, or weren't logged. */
import type { Day } from "./days";
import { named } from "./files";
import { showCount } from "./numbers";
import { FOOD, isEmpty } from "./records";
import type { History } from "./rows";

/**
 * Drops food that may not be all they ate that day, in a file from another app.
 * `exported` is the day it was made, if there's a way to tell.
 */
export function leaveOut(history: History, exported: Day | null, today: Day): History {
  const from = exported && exported < today ? exported : today;
  const days = new Map(history.days);
  let unfinished = 0;
  let zeros = 0;
  for (const [day, logged] of history.days) {
    const isUnfinished = day >= from;
    const dropped = FOOD.filter((name) => {
      const amount = logged[name] ?? null;
      // They could eat no fat in a day, but only if they ate something else.
      return amount !== null && (isUnfinished || (amount === 0 && !logged.kcal));
    });
    if (!dropped.length) continue;
    if (isUnfinished) unfinished += 1;
    else zeros += 1;
    const rest = { ...logged };
    for (const name of dropped) {
      if (name === "kcal") rest.kcal = null;
      else delete rest[name];
    }
    if (isEmpty(rest)) days.delete(day);
    else days.set(day, rest);
  }
  const leftOut = [...history.leftOut];
  if (unfinished) {
    leftOut.push({
      what: `Food from ${named(from)} on`,
      many: null,
      why: "that day may not have been over when you exported the file. If it was, you can log its calories yourself",
    });
  }
  if (zeros) {
    leftOut.push({
      what: `Food of 0 on ${showCount(zeros, "day")}`,
      many: null,
      why: `${zeros === 1 ? "that day" : "those days"} may not have been logged`,
    });
  }
  return { ...history, days, leftOut };
}
