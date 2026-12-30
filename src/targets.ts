/** Whether there can be weekly targets yet, what they are, and how to explain one. */
import {
  type Basis,
  findBasis,
  isVaried,
  macroRows,
  macrosFrom,
  withNewMacros,
} from "./basis";
import { BREAK_DUE, breakBy, daysFrom, planOn } from "./calendar";
import { addDays, type Day, daysBetween } from "./days";
import { isGuessOver } from "./guess";
import type { Model, TrendDay } from "./model";
import { showKcal, showNumber, showWeight } from "./numbers";
import {
  type Calendar,
  type Days,
  isPossible,
  type Limit,
  type OwnPlan,
  type Records,
  type Settings,
  type Unit,
  type Week,
} from "./records";

/**
 * How long it takes without a first guess. Any sooner, someone partway through a crash
 * diet would have what they're eating taken for what they burn.
 */
const WAIT = 21;

export interface Wait {
  days: number;
  until: Day;
}

export type Targets =
  | { kind: "supervised"; kcal: number }
  | ({ kind: "waiting"; basis: Basis | null } & Wait)
  | { kind: "no weight" }
  | {
      kind: "ready";
      /** The one they're on, which carries on until they accept another. */
      accepted: Week | null;
      /** When there's a new one after that. */
      next_due: Day | null;
      /** A new one that's due, for them to accept. */
      offer: Week | null;
      /** The accepted one with different macros, if something newer would change them. */
      update: Week | null;
      eats_more_unlogged: boolean;
      basis: Basis;
    };

/**
 * How much longer it takes, or null if they've given a first guess or it's over. It's over
 * once a guess would be too, so nobody goes back to waiting when theirs stops.
 */
export function findWait(
  { guess_kcal }: Settings,
  days: Days,
  today: Day,
): Wait | null {
  if (guess_kcal !== null || isGuessOver(days)) return null;
  const left = WAIT - daysLogging(days, today).count;
  return left > 0 ? { days: left, until: addDays(today, left) } : null;
}

/** The first day after three weeks of logging both, if it's come by today. */
export function afterThreeWeeks(days: Days, today: Day): Day | null {
  const { count, day } = daysLogging(days, today);
  return count < WAIT ? null : day;
}

export function findTargets(
  model: Model,
  records: Records,
  trend: readonly TrendDay[],
  today: Day,
): Targets {
  const { settings, days, calendar } = records;
  const weeks = records.weeks.filter((week) => isPossible(week, today));
  const { plan, guess_kcal } = settings;
  if (plan.kind === "supervised") return { kind: "supervised", kcal: plan.kcal };
  const wait = findWait(settings, days, today);
  if (wait) {
    const basis = trend.length ? findBasis(model, records, trend, null, today) : null;
    return { kind: "waiting", ...wait, basis };
  }
  if (!trend.length) return { kind: "no weight" };
  const own = planOn(calendar, plan, today);
  const due = model.week(trend, days, guess_kcal, own, weeks, today, calendar);
  const accepted = weeks.findLast(({ start }) => start <= today) ?? null;
  const week = due ?? accepted;
  const basis = findBasis(model, records, trend, week, today);
  const offer = due && { ...due, ...macrosFrom(basis, settings) };
  return {
    kind: "ready",
    accepted,
    next_due: accepted && nextDue(calendar, plan, accepted, today),
    offer,
    update: !offer && accepted ? withNewMacros(model, accepted, basis, settings) : null,
    eats_more_unlogged:
      week !== null && model.eatsMoreUnlogged(trend, days, weeks, week),
    basis,
  };
}

/** The trend, or null if the calculations can't use all of these for the main screen. */
export function tryTrend(
  model: Model,
  records: Records,
  today: Day,
): TrendDay[] | null {
  try {
    const trend = model.trend(records.days, records.settings.guess_kcal);
    findTargets(model, records, trend, today);
    return trend;
  } catch {
    return null;
  }
}

/** The break they're on, the next one planned, or how long it's been if one's due. */
export type BreakNews =
  { is: "on" | "planned"; first: Day; last: Day } | { is: "due"; weeks: number };

export function breakNews(
  model: Model,
  { settings, days, weeks, calendar }: Records,
  trend: readonly TrendDay[],
  today: Day,
): BreakNews | null {
  const { plan } = settings;
  if (plan.kind === "supervised") return null;
  const rest = breakBy(calendar, today);
  if (rest) return { is: rest.first <= today ? "on" : "planned", ...rest };
  if (plan.goal !== "lose" || !trend.length) return null;
  // There's no TDEE to have a break at yet.
  if (findWait(settings, days, today)) return null;
  const given = weeks.filter((week) => isPossible(week, today));
  const losing = weeksIfDue(model, calendar, given, trend[0].date, today);
  return losing === null ? null : { is: "due", weeks: losing };
}

/** How long they've been losing weight, if it's time to suggest a break. */
function weeksIfDue(
  model: Model,
  calendar: Calendar,
  given: readonly Week[],
  first: Day,
  day: Day,
): number | null {
  const losing = model.weeksLosing(first, calendar, given, day);
  if (losing < BREAK_DUE) return null;
  // Once is enough, until they've had a break and it's time for another.
  const { turned_down } = calendar;
  return turned_down && turned_down >= addDays(day, -7 * losing) ? null : losing;
}

/** When it next suggests a break if they keep losing weight, or null if it won't. */
export function nextSuggestion(
  model: Model,
  { weeks, calendar }: Records,
  trend: readonly TrendDay[],
  today: Day,
): Day | null {
  // The one they're on or have planned comes first.
  if (!trend.length || breakBy(calendar, today)) return null;
  const given = weeks.filter((week) => isPossible(week, today));
  const days = Array.from({ length: 7 * BREAK_DUE + 1 }, (_, n) => addDays(today, n));
  const isDue = (day: Day) =>
    weeksIfDue(model, calendar, given, trend[0].date, day) !== null;
  return days.find(isDue) ?? null;
}

/** When an accepted week's target is next replaced: early if a break starts or ends. */
function nextDue(calendar: Calendar, plan: OwnPlan, { start, goal }: Week, today: Day) {
  for (let n = 1; n < 7; n++) {
    const day = addDays(start, n);
    if (day > today && planOn(calendar, plan, day).goal !== goal) return day;
  }
  return addDays(start, 7);
}

export interface PlannedDay {
  date: Day;
  type: string;
  /** null without a target. */
  kcal: number | null;
  /** The type its calories are for. If they've changed it, that needs a new target. */
  given_as: string;
}

/**
 * The seven days of the week they're on. Once an accepted week is over it carries on, but
 * with whatever types its days have now.
 */
export function thisWeek(
  model: Model,
  calendar: Calendar,
  accepted: Week | null,
  today: Day,
): PlannedDay[] {
  const { start: first = today } = accepted ?? {};
  const over = Math.floor(daysBetween(first, today) / 7);
  const start = addDays(first, over * 7);
  let kcal: number[] | undefined;
  if (accepted) {
    kcal = over ? model.split(accepted.kcal, start, calendar) : accepted.days;
  }
  const given = accepted && !over ? (accepted.types ?? []) : null;
  return daysFrom(calendar, start).map(({ date, type }, n) => ({
    date,
    type,
    kcal: kcal?.[n] ?? null,
    given_as: given ? (given[n] ?? "") : type,
  }));
}

/**
 * Days before today, up to the wait, when both weight and food had been logged in the
 * last week. Skipping weekends doesn't hold anyone up, but a month away doesn't count.
 * `day` is the one after the last it looked at.
 */
function daysLogging(days: Days, today: Day): { count: number; day: Day } {
  const logged = [...days.keys()].sort();
  let count = 0;
  let day = logged[0] ?? today;
  let [weighed, ate] = ["", ""];
  for (; day < today && count < WAIT; day = addDays(day, 1)) {
    const entry = days.get(day);
    if (entry && entry.weight_kg !== null) weighed = day;
    if (entry && entry.kcal !== null) ate = day;
    const weekAgo = addDays(day, -7);
    if (weighed > weekAgo && ate > weekAgo) count += 1;
  }
  return { count, day };
}

type Reason = Limit | "floor on some days" | "stay" | "pace";

const NOW = (without: string): Record<Reason, string> => ({
  results: `Over the last 4 weeks you lost weight close to the rate you chose, or faster, on this much, so it stays. Without that, this would be ${without}.`,
  "too fast": `Over the last 4 weeks you lost weight much faster than the rate you chose, so this is higher. Without that, this would be ${without}. It goes up by at most 150 kcal a week.`,
  floor: `This is your calorie floor. Without it, this would be ${without}.`,
  "floor on some days": `This is the least that keeps every day at your calorie floor or above. Without that, this would be ${without}.`,
  cap: `Targets change by at most 150 kcal a week. Without that, this would be ${without}.`,
  stay: "This is your TDEE, to stay about the same.",
  pace: "This comes from your TDEE and the rate you chose.",
});
/** The same, for a week that's over. */
const THEN = (without: string): Record<Reason, string> => ({
  results: `Over the 4 weeks before, you lost weight close to the rate you chose, or faster, on this much, so it stayed. Without that, it would have been ${without}.`,
  "too fast": `Over the 4 weeks before, you lost weight much faster than the rate you chose, so this was higher. Without that, it would have been ${without}. It went up by at most 150 kcal a week.`,
  floor: `This was your calorie floor. Without it, it would have been ${without}.`,
  "floor on some days": `This was the least that kept every day at your calorie floor or above. Without that, it would have been ${without}.`,
  cap: `Targets changed by at most 150 kcal a week. Without that, it would have been ${without}.`,
  stay: "This was your TDEE, to stay about the same.",
  pace: "This came from your TDEE and the rate you chose.",
});

/** Whether two weeks are the same on screen. What isn't shown can move with each weigh-in. */
export function looksSame(model: Model, one: Week, other: Week, unit: Unit): boolean {
  const shown = (week: Week) =>
    JSON.stringify([
      week.start,
      week.since,
      week.kcal,
      week.days,
      explain(week, unit),
      macroRows(model, week),
    ]);
  return shown(one) === shown(other);
}

/** Which rule set a week's target, and what to expect from it. */
export function explain(week: Week, unit: Unit, isOver = false): string[] {
  let reason: Reason = week.limit ?? (week.goal === "stay" ? "stay" : "pace");
  if (reason === "floor" && isVaried(week)) reason = "floor on some days";
  const why = (isOver ? THEN : NOW)(showKcal(week.without_kcal))[reason];
  // Their own results set these two, and TDEE hasn't caught up with those yet.
  if (week.limit === "results" || week.limit === "too fast") return [why];
  const amount = Math.abs(week.change_kg);
  // Weeks from before 0.9.0 don't say what they weighed.
  const share = week.now
    ? ` (${showNumber((100 * amount) / week.now.trend_kg, 0, 2)}%)`
    : "";
  const change =
    amount < 0.005
      ? "about the same weight"
      : `${week.change_kg < 0 ? "lose" : "gain"} about ${showWeight(amount, unit)} a week${share}`;
  return [why, `Expected: ${change}.`];
}
