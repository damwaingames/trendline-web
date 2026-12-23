/** Whether there can be weekly targets yet, and what they'd be. */
import { addDays, type Day } from "./days";
import type { Model, Week } from "./model";
import { LOWEST_FLOOR } from "./numbers";
import type { Days, Settings } from "./records";

/**
 * How long it takes without a first guess. Any sooner, someone partway through a crash
 * diet would have what they're eating taken for what they burn.
 */
const WAIT = 21;

export type Targets =
  | { kind: "supervised"; kcal: number }
  | { kind: "waiting"; days: number; until: Day }
  | { kind: "no weight" }
  | { kind: "ready"; week: Week };

export function findTargets(
  model: Model,
  { plan, guess_kcal }: Settings,
  days: Days,
  today: Day,
): Targets {
  if (plan.kind === "supervised") return { kind: "supervised", kcal: plan.kcal };
  if (guess_kcal === null) {
    const left = WAIT - daysLogging(days, today);
    if (left > 0) return { kind: "waiting", days: left, until: addDays(today, left) };
  }
  // Setup refuses a lower floor, but one could come from anywhere it's saved.
  const floor_kcal = Math.max(LOWEST_FLOOR, plan.floor_kcal);
  const week = model.week(days, guess_kcal, { ...plan, floor_kcal }, today);
  return week ? { kind: "ready", week } : { kind: "no weight" };
}

/**
 * Days before today, up to the wait, when both weight and food had been logged in the
 * last week. Skipping weekends doesn't hold anyone up, but a month away doesn't count.
 */
function daysLogging(days: Days, today: Day): number {
  const logged = [...days.keys()].sort();
  let count = 0;
  let [weighed, ate] = ["", ""];
  for (
    let day = logged[0] ?? today;
    day < today && count < WAIT;
    day = addDays(day, 1)
  ) {
    const entry = days.get(day);
    if (entry && entry.weight_kg !== null) weighed = day;
    if (entry && entry.kcal !== null) ate = day;
    const weekAgo = addDays(day, -7);
    if (weighed > weekAgo && ate > weekAgo) count += 1;
  }
  return count;
}
