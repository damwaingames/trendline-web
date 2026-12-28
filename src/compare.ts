/** How the body fat each scale gives compares with the app's own estimate. */
import { type Day, daysBetween } from "./days";
import type { LeanNow, Model, TrendDay } from "./model";
import { mean, round } from "./numbers";
import type { Days, MacroSettings } from "./records";

/** A move, or a difference between two, that's smaller than this doesn't count. */
const ENOUGH = 0.5;
const DAYS_TO_COMPARE = 14;

/** Body fat % as it's shown, averaged over the first week and the last. */
export interface Moved {
  start: number;
  now: number;
  change: number;
}
export type Verdict = "opposite" | "same" | "barely" | "less" | "more";

/** One scale next to the estimate, from its first reading to its last. */
export interface Compared {
  device: string;
  first: Day;
  last: Day;
  /** null if it's too soon. */
  moved: { scale: Moved; estimate: Moved; verdict: Verdict } | null;
  /** How far over each DEXA the nearest reading was, if there was one that week. */
  dexas: { day: Day; gap: number }[];
}

function movedOver(days: readonly Day[], percent: (day: Day) => number): Moved {
  const [first, last] = [days[0], days[days.length - 1]];
  const average = (some: Day[]) => round(mean(some.map(percent)), 1);
  const start = average(days.filter((day) => daysBetween(first, day) < 7));
  const now = average(days.filter((day) => daysBetween(day, last) < 7));
  return { start, now, change: round(now - start, 1) };
}

/** How the scale moved, next to the estimate. */
function judge(scale: number, estimate: number): Verdict {
  const [small, large] = [Math.abs(scale), Math.abs(estimate)].sort((a, b) => a - b);
  if (scale * estimate < 0 && small >= ENOUGH) return "opposite";
  if (round(Math.abs(scale - estimate), 1) < ENOUGH || large < ENOUGH) return "same";
  if (Math.abs(scale) < ENOUGH) return "barely";
  return Math.abs(scale) < Math.abs(estimate) ? "less" : "more";
}

/** Each reading's middle, oldest first. */
const readingsBy = (days: Days, method: "dexa" | "scale") =>
  [...days]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([day, { body_fat = [] }]) =>
      body_fat
        .filter((fat) => fat.method === method)
        .map(({ device, low, high }) => ({ day, device, percent: mean([low, high]) })),
    );

/**
 * The newest DEXA or estimate, which the app's own estimate follows their weight from.
 * It's null without one, or without a weigh-in.
 */
export function findStart(
  model: Model,
  days: Days,
  macros: MacroSettings,
  trend: readonly TrendDay[],
): LeanNow | null {
  const last = trend.at(-1);
  // No name means none of the scales.
  return last ? model.leanMass(trend, days, macros, null, last.date) : null;
}

/**
 * Each scale, with the one used last first, then the one used first. `names` is in an order
 * that a new name doesn't change.
 */
export function compareScales(
  model: Model,
  names: readonly string[],
  days: Days,
  macros: MacroSettings,
  trend: readonly TrendDay[],
  start: LeanNow,
): Compared[] {
  const weightOn = (day: Day) => {
    const place = daysBetween(trend[0].date, day);
    return trend[Math.min(Math.max(place, 0), trend.length - 1)].trend_kg;
  };
  const then_kg = weightOn(start.day);
  const estimate = (day: Day) => {
    const kg = weightOn(day);
    return 100 * (1 - model.leanAt(start, macros, then_kg, kg) / kg);
  };
  const scales = new Map<string, Map<Day, number>>();
  for (const { device, day, percent } of readingsBy(days, "scale")) {
    const readings = scales.get(device) ?? new Map<Day, number>();
    scales.set(device, readings.set(day, percent));
  }
  const scans = new Map(readingsBy(days, "dexa").map((scan) => [scan.day, scan]));
  return [...scales]
    .map(([device, readings]) => {
      const dates = [...readings.keys()];
      const [first, last] = [dates[0], dates[dates.length - 1]];
      const percentOn = (day: Day) => readings.get(day) ?? Number.NaN;
      const scale = movedOver(dates, percentOn);
      const ours = movedOver(dates, estimate);
      const isLong = daysBetween(first, last) >= DAYS_TO_COMPARE;
      return {
        device,
        first,
        last,
        moved: isLong
          ? { scale, estimate: ours, verdict: judge(scale.change, ours.change) }
          : null,
        dexas: [...scans.values()].flatMap(({ day, percent }) => {
          const apart = (other: Day) => Math.abs(daysBetween(other, day));
          const near = dates.reduce((a, b) => (apart(b) < apart(a) ? b : a));
          return apart(near) < 7 ? [{ day, gap: percentOn(near) - percent }] : [];
        }),
      };
    })
    .sort(
      (a, b) =>
        daysBetween(a.last, b.last) ||
        daysBetween(b.first, a.first) ||
        names.indexOf(a.device) - names.indexOf(b.device),
    );
}
