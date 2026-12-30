/** What trendline would have said about weeks that are over. None of it is ever saved. */
import { addDays, type Day, daysBetween } from "./days";
import type { Model, Tdee } from "./model";
import {
  aimOf,
  type Days,
  isPossible,
  type OwnPlan,
  type Settings,
  safeFloor,
  type Week,
} from "./records";
import { afterThreeWeeks } from "./targets";

/** What they were aiming for until the next stretch starts. */
export interface Stretch {
  /** null for the first one, which goes back to when they started logging. */
  from: Day | null;
  plan: OwnPlan | { kind: "supervised" };
}

/** What they've said about each stretch, and whether they've said it's right. */
export interface Confirming {
  stretches: readonly Stretch[];
  confirmed: boolean;
}

export interface PastWeek {
  start: Day;
  /** This can be less than a week later, if a new stretch starts. */
  last: Day;
  days: number;
  /** How many of those days have food. */
  logged: number;
  /** The average of those. */
  ate_kcal: number | null;
  supervised: boolean;
  /** From only what was logged by its first day, if that was enough. */
  by_then: { tdee: Tdee; target: Week | null } | null;
}

const later = (one: Day, other: Day) => [one, other].sort()[1];

const planOf = (plan: Settings["plan"] | Week): Stretch["plan"] =>
  "kind" in plan && plan.kind === "supervised"
    ? { kind: "supervised" }
    : { kind: "own", ...aimOf(plan), floor_kcal: safeFloor(plan) };

/** The best there is to start from: the targets they've accepted, then their settings. */
export function suggestStretches(
  settings: Settings,
  weeks: readonly Week[],
  today: Day,
): Stretch[] {
  const found: Stretch[] = [];
  const add = (from: Day, plan: Stretch["plan"]) => {
    // If they changed it twice in a day, the first one didn't last.
    if (found.at(-1)?.from === from) found.pop();
    const last = found.at(-1);
    if (JSON.stringify(last?.plan) === JSON.stringify(plan)) return;
    found.push({ from: last ? from : null, plan });
  };
  let next: Day = "";
  for (const week of weeks) {
    const from = later(week.start, week.since);
    if (!isPossible(week, today) || week.start >= today) continue;
    if (from < today) add(from, planOf(week));
    next = addDays(week.start, 7);
  }
  if (next < today || !found.length) add(next, planOf(settings.plan));
  return found;
}

/** Whether there was a weigh-in and some food in the week before, or a weigh-in that day. */
function hasEnough(days: Days, start: Day): boolean {
  const before = Array.from({ length: 7 }, (_, n) => days.get(addDays(start, n - 7)));
  return (
    before.some((day) => day && day.kcal !== null) &&
    [...before, days.get(start)].some((day) => day && day.weight_kg !== null)
  );
}

/** What was logged by the morning of a day: that day's weight, but not its food. */
export const loggedBy = (days: Days, morning: Day): Days =>
  new Map(
    [...days]
      .filter(([day]) => day <= morning)
      .map(([day, logged]) => [
        day,
        day === morning ? { ...logged, kcal: null } : logged,
      ]),
  );

/** Gives the trend on any morning, from only what was logged by then. */
function trendsBy(model: Model, days: Days, today: Day) {
  // One run does for most weeks, as each day in it only uses what was logged by then. The
  // first guess is the exception, as it's from their first 7 days of food.
  const all = model.trend(loggedBy(days, today), null);
  const seventh = [...days.keys()]
    .filter((day) => days.get(day)?.kcal != null)
    .sort()[6];
  return (morning: Day) => {
    if (!seventh || seventh >= morning) {
      return model.trend(loggedBy(days, morning), null);
    }
    const until = all.slice(0, daysBetween(all[0].date, morning) + 1);
    // Like any trend, it stops at the last weigh-in.
    return until.slice(
      0,
      until.findLastIndex(({ weight_kg }) => weight_kg !== null) + 1,
    );
  };
}

/**
 * Every finished week, oldest first, from the first day after three weeks of logging.
 * Their own first guess isn't used, as it could be from what they've learned since.
 */
export function pastWeeks(
  model: Model,
  days: Days,
  stretches: readonly Stretch[],
  today: Day,
): PastWeek[] {
  const first = afterThreeWeeks(days, today);
  if (!first) return [];
  const found: PastWeek[] = [];
  const given: Week[] = [];
  const trendBy = trendsBy(model, days, today);

  function look(start: Day, last: Day, plan: Stretch["plan"]): PastWeek {
    const length = daysBetween(start, last) + 1;
    const food = Array.from(
      { length },
      (_, n) => days.get(addDays(start, n))?.kcal ?? null,
    ).filter((kcal) => kcal !== null);
    const week = {
      start,
      last,
      days: length,
      logged: food.length,
      ate_kcal: food.length
        ? food.reduce((sum, kcal) => sum + kcal, 0) / food.length
        : null,
      supervised: plan.kind === "supervised",
      by_then: null,
    };
    if (!hasEnough(days, start)) return week;
    const known = loggedBy(days, start);
    const trend = trendBy(start);
    const tdee = model.tdee(trend, known, null);
    if (!tdee) return week;
    if (plan.kind === "supervised") return { ...week, by_then: { tdee, target: null } };
    const target = model.weekFrom(trend, known, plan, given, start);
    given.push(target);
    return { ...week, by_then: { tdee, target } };
  }

  for (const [n, { from, plan }] of stretches.entries()) {
    const next = stretches[n + 1]?.from;
    let start = later(from ?? first, first);
    while (true) {
      const full = addDays(start, 6);
      const last = next && next <= full ? addDays(next, -1) : full;
      if (last < start || last >= today) break;
      found.push(look(start, last, plan));
      start = addDays(start, 7);
    }
  }
  return found;
}
