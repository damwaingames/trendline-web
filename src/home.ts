/** What people can have on the main screen, and changing it. */
import { titleOf } from "./charts";
import { addDays, type Day, daysBetween } from "./days";
import type { TrendDay } from "./model";
import { type Chosen, type Days, HOME, type HomeItem } from "./records";
import { Refused } from "./saving";

const NAMES = {
  rate: "Rate of change",
  changes: "Why your target changed",
  breaks: "Breaks",
  unlogged: "Days not logged",
};
/** The ones that are only words. */
export type Extra = keyof typeof NAMES;
export const isExtra = (item: HomeItem): item is Extra => Object.hasOwn(NAMES, item);
export const EXTRAS = HOME.filter(isExtra);
/** What a care team's target has nothing to say about. */
export const isOurs = (item: HomeItem) => item === "changes" || item === "breaks";
export const nameOf = (item: HomeItem) => (isExtra(item) ? NAMES[item] : titleOf(item));

// Each of these is given what's saved now, which another tab can have changed.
export const withItem = (home: Chosen, item: HomeItem): Chosen =>
  home.includes(item) ? home : [...home, item];

export function withoutItem(home: Chosen, item: HomeItem): Chosen {
  const rest = home.filter((each) => each !== item);
  if (rest.length) return rest;
  throw new Refused(
    "The main screen needs at least one thing, so this stays. Add another first.",
  );
}

/** Swaps it with the one above, or below. */
export function withMoved(home: Chosen, item: HomeItem, by: -1 | 1): Chosen {
  const from = home.indexOf(item);
  if (from === -1) {
    throw new Refused(
      `${nameOf(item)} isn't on the main screen any more, so nothing was moved.`,
    );
  }
  const to = from + by;
  if (to < 0 || to >= home.length) return home;
  return home.with(from, home[to]).with(to, item);
}

export interface Rate {
  /** The % of their weight a week. It's negative if they're losing. */
  percent: number;
  days: number;
  /** The last weigh-in. */
  last: Day;
}
/** How fast the trend has moved over the last 4 weeks, or for as long as there is. */
export function rateOf(trend: readonly TrendDay[]): Rate | null {
  const [then, now] = [trend.slice(-29)[0], trend[trend.length - 1]];
  if (!then || then === now) return null;
  const days = daysBetween(then.date, now.date);
  const change = (now.trend_kg - then.trend_kg) / days;
  return { percent: (change * 7 * 100) / now.trend_kg, days, last: now.date };
}

/**
 * How many of the last 7 days have no food or weight, not counting today, or null if they
 * haven't logged either yet.
 */
export function unloggedIn(
  days: Days,
  now: Day,
): { food: number; weight: number } | null {
  const [first] = [...days]
    .filter(([, day]) => day.kcal !== null || day.weight_kg !== null)
    .map(([day]) => day)
    .sort();
  if (!first) return null;
  // Nothing's missing from before they started.
  const week = Array.from({ length: 7 }, (_, n) => addDays(now, -1 - n))
    .filter((day) => day >= first)
    .map((day) => days.get(day));
  return {
    food: week.filter((day) => (day?.kcal ?? null) === null).length,
    weight: week.filter((day) => (day?.weight_kg ?? null) === null).length,
  };
}
