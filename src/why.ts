/** What made a week's target different from the one before it. */
import { daysAhead } from "./basis";
import { weekdayOf } from "./calendar";
import type { Day } from "./days";
import { tdeeOf } from "./model";
import { round, showKcal } from "./numbers";
import { type Calendar, isPossible, type Week } from "./records";
import type { Targets } from "./targets";

export interface Change {
  week: Week;
  before: Week;
  /** It's a new one that they haven't accepted. */
  is_offer: boolean;
}

/** The target to talk about, and the one before it, or null without both. */
export function findChange(
  targets: Targets,
  weeks: readonly Week[],
  now: Day,
): Change | null {
  if (targets.kind !== "ready" || !targets.accepted) return null;
  const { offer, accepted } = targets;
  if (offer) return { week: offer, before: accepted, is_offer: true };
  const before = weeks.findLast(
    (week) => week.start < accepted.start && isPossible(week, now),
  );
  return before ? { week: accepted, before, is_offer: false } : null;
}

const GOALS = {
  lose: "lose weight",
  stay: "stay about the same",
  gain: "gain weight",
};
const LIMITS = {
  cap: "It can change by at most 150 kcal a week.",
  results: "You've been losing weight close to the rate you chose, or faster.",
  "too fast": "You've been losing weight much faster than the rate you chose.",
  floor: "Your calorie floor sets it.",
};
/** For when the last one had a limit and this one doesn't. */
const EASED = {
  cap: "It's the rest of an earlier change.",
  results: "It isn't set by how fast you've lost weight any more.",
  "too fast": "It isn't set by how fast you've lost weight any more.",
  floor: "Your calorie floor doesn't set it any more.",
};

/**
 * Whether some weekdays get more or less than they did, next to the others. A week doesn't
 * keep what each type adds, but rounding can only move two days this far apart.
 */
const MOST_ROUNDED = 1;
function isSharedDifferently(old: Week, week: Week): boolean {
  const before = new Map(
    daysAhead(old).map(({ date, kcal }) => [weekdayOf(date), kcal]),
  );
  const moved = daysAhead(week).flatMap(({ date, kcal }) => {
    const was = before.get(weekdayOf(date));
    return was === undefined ? [] : [kcal - was];
  });
  return Math.max(...moved) - Math.min(...moved) > MOST_ROUNDED;
}

/** Each thing that made it different. It's empty if nothing did. */
export function whyChanged({ week, before }: Change, { breaks }: Calendar): string[] {
  const isBreak = (day: Day) =>
    breaks.some(({ first, last }) => first <= day && day <= last);
  const found: string[] = [];
  const isSameGoal = before.goal === week.goal;
  if (!isSameGoal) {
    if (isBreak(week.since)) found.push("Your break started.");
    else if (isBreak(before.since)) found.push("Your break ended.");
    else found.push(`Your goal is now to ${GOALS[week.goal]}.`);
  }
  if (before.goal !== "stay" && week.goal !== "stay" && before.rate !== week.rate) {
    found.push(`Your rate is now ${week.rate}% a week.`);
  }
  if (before.floor_kcal !== week.floor_kcal) {
    found.push(`Your calorie floor is now ${showKcal(week.floor_kcal)}.`);
  }
  if (isSharedDifferently(before, week)) found.push("Your day types changed.");
  const tdee = round(tdeeOf(week) - tdeeOf(before), 0);
  const isMoved = week.kcal !== before.kcal;
  if (tdee && isSameGoal && isMoved) {
    const way = tdee > 0 ? "up" : "down";
    found.push(`Your TDEE estimate went ${way} by ${showKcal(Math.abs(tdee))}.`);
  }
  if (week.limit) found.push(LIMITS[week.limit]);
  else if (before.limit && isSameGoal) found.push(EASED[before.limit]);
  if (!found.length && isMoved) {
    found.push("It's from what you've logged since.");
  }
  return found;
}
