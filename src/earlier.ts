/**
 * Working out a week from a past date, as if they'd asked then, so they can save it. What
 * trendline would have said is separate, in past.ts, and never saved.
 */
import { type Basis, findBasis, macrosFrom } from "./basis";
import { planOn } from "./calendar";
import { addDays, type Day, showDay } from "./days";
import type { Model, TrendDay } from "./model";
import { showCount, showKcal } from "./numbers";
import { loggedBy } from "./past";
import { isPossible, isReplacedBy, type Records, type Week } from "./records";
import { type BreakNews, breakNews, findTargets, findWait, looksSame } from "./targets";

/** How many days before it need food. */
const DAYS_BEFORE = 28;

/** What has to be logged first. */
export interface Missing {
  food: Day[];
  /** There isn't one that day or the day before. */
  weight: boolean;
  /** They haven't logged for long enough to do without a first guess. */
  wait: boolean;
}

export function missingFor({ settings, days }: Records, start: Day): Missing | null {
  const before = Array.from({ length: DAYS_BEFORE }, (_, n) =>
    addDays(start, n - DAYS_BEFORE),
  );
  const food = before.filter((day) => (days.get(day)?.kcal ?? null) === null);
  const weight = ![start, addDays(start, -1)].some(
    (day) => (days.get(day)?.weight_kg ?? null) !== null,
  );
  const wait = findWait(settings, days, start) !== null;
  return food.length || weight || wait ? { food, weight, wait } : null;
}

/** A week, and what it was worked out from: only what was logged by its first day. */
export interface Then {
  week: Week;
  trend: TrendDay[];
  basis: Basis;
  /** The break they were on, had planned or were due. */
  rest: BreakNews | null;
  eats_more_unlogged: boolean;
}

/** null on a supervised diet, as their care team sets their targets. */
export function weekFor(
  model: Model,
  records: Records,
  start: Day,
  today: Day,
): Then | null {
  const { settings, days, weeks, calendar } = records;
  if (settings.plan.kind === "supervised") return null;
  const known = loggedBy(days, start);
  const trend = model.trend(known, settings.guess_kcal);
  const plan = planOn(calendar, settings.plan, start);
  const given = weeks.filter((week) => isPossible(week, today));
  const week = model.weekFrom(trend, known, plan, given, start, start, calendar);
  const basis = findBasis(model, records, trend, week, start);
  const by_then = {
    ...records,
    days: known,
    // They hadn't said no yet.
    calendar: { ...calendar, turned_down: null },
  };
  return {
    week: { ...week, ...macrosFrom(basis, settings) },
    trend,
    basis,
    rest: breakNews(model, by_then, trend, start),
    eats_more_unlogged: model.eatsMoreUnlogged(trend, known, given, week),
  };
}

/** Everything that saving it would change, to say before they do. */
export const changesFrom = (
  model: Model,
  records: Records,
  week: Week,
  today: Day,
): string[] => [
  ...savedChanges(records.weeks, week, today),
  ...homeChanges(model, records, week, today),
];

/** The saved weeks that it ends early or replaces. */
function savedChanges(weeks: readonly Week[], week: Week, today: Day): string[] {
  const show = (day: Day) => showDay(day, today);
  const possible = weeks.filter((old) => isPossible(old, today));
  const says: string[] = [];
  const cut = possible.findLast(({ start }) => start < week.start);
  if (cut && addDays(cut.start, 7) > week.start) {
    says.push(
      `Your week from ${show(cut.start)}, at ${showKcal(cut.kcal)} a day, ends early, on ${show(addDays(week.start, -1))}.`,
    );
  }
  for (const old of possible.filter((old) => isReplacedBy(old, week, today))) {
    says.push(
      `This replaces your week from ${show(old.start)}, at ${showKcal(old.kcal)} a day.`,
    );
  }
  return says;
}

/** What the main screen shows differently afterwards. */
function homeChanges(model: Model, records: Records, week: Week, today: Day): string[] {
  const { settings, days } = records;
  const trend = model.trend(days, settings.guess_kcal);
  const homeWith = (weeks: readonly Week[]) => {
    const each = { ...records, weeks };
    const news = breakNews(model, each, trend, today);
    return {
      targets: findTargets(model, each, trend, today),
      // A week can't change the breaks they've planned.
      weeks_losing: news?.is === "due" ? news.weeks : null,
    };
  };
  const others = records.weeks.filter((old) => !isReplacedBy(old, week, today));
  const before = homeWith(records.weeks);
  const after = homeWith(
    [...others, week].sort((a, b) => (a.start < b.start ? -1 : 1)),
  );
  if (before.targets.kind !== "ready" || after.targets.kind !== "ready") return [];

  const says: string[] = [];
  const looksTheSame = (one: Week, other: Week) =>
    looksSame(model, one, other, settings.unit);
  const was = before.targets.accepted;
  const isNow = after.targets.accepted === week;
  if (isNow && !(was && looksTheSame(was, week))) {
    says.push(
      `It becomes the target you're on now, at ${showKcal(week.kcal)} a day${was ? ` instead of ${showKcal(was.kcal)}` : ""}.`,
    );
  }
  const [offer, changed] = [before.targets.offer, after.targets.offer];
  if (offer && !changed) says.push("The new target on the main screen goes.");
  else if (changed && !offer) {
    says.push(
      `There's then a new target on the main screen, at ${showKcal(changed.kcal)} a day.`,
    );
  } else if (offer && changed && !looksTheSame(offer, changed)) {
    says.push(
      offer.kcal === changed.kcal
        ? `The new target on the main screen is still ${showKcal(offer.kcal)} a day, but for a different reason.`
        : `The new target on the main screen changes from ${showKcal(offer.kcal)} to ${showKcal(changed.kcal)} a day.`,
    );
  }
  if (before.targets.eats_more_unlogged !== after.targets.eats_more_unlogged) {
    says.push(
      `The main screen ${after.targets.eats_more_unlogged ? "then has a" : "loses its"} note about days you don't log.`,
    );
  }
  if (before.weeks_losing !== after.weeks_losing) {
    says.push(
      after.weeks_losing === null
        ? "The main screen stops suggesting a break."
        : `The main screen then suggests a break, after ${showCount(after.weeks_losing, "week")} of losing weight.`,
    );
  }
  return says;
}
