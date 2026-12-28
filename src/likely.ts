/**
 * Working out when someone probably had a break, from what they ate and weighed. It only
 * finds times to ask about. Nothing here counts as a break until they say it was.
 */
import { canAsk, isShared, withAnswers } from "./calendar";
import { addDays, type Day, daysBetween, showDay } from "./days";
import type { Model, TrendDay } from "./model";
import { showCount } from "./numbers";
import type { Break, Calendar, Days, Records } from "./records";
import { breakNews, findWait, nextSuggestion } from "./targets";

/** scripts/breaks.ts measures how well these do on made-up people. */
const RULES = {
  /** How many days it can be. After six weeks, it's more likely that they'd stopped. */
  least_days: 6,
  most_days: 42,
  /** The same, if what they've logged ends before they go back to eating less. */
  most_unfinished: 21,
  /** What they usually eat is from this many days on each side, if enough are logged. */
  beside: 28,
  least_logged: { before: 10, after: 7 },
  /** How far up from that to their TDEE they have to eat, on average. */
  share: 0.6,
  /** How far it has to stand out from how much their food varies anyway. */
  stands_out: 4.5,
  /** How far up to their TDEE they can be in the week before it, and the week after. */
  most_beside: 0.3,
};
export type Rules = typeof RULES;

const WEEK = 7;
/** Makes the middle distance from the middle the same as one standard deviation. */
const TO_SD = 1.48;

type Food = readonly (number | null)[];

function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** What someone usually eats, and how much that varies from day to day. */
function usualIn(food: Food, least: number): { kcal: number; sd: number } | null {
  const logged = food.filter((kcal) => kcal !== null);
  if (logged.length < least) return null;
  const kcal = middle(logged);
  return { kcal, sd: TO_SD * middle(logged.map((each) => Math.abs(each - kcal))) };
}

/**
 * Stretches before today when they ate more than in the weeks on each side, and most of
 * the way up to their TDEE or over it. They're in order, and never overlap.
 */
export function likelyBreaks(
  days: Days,
  trend: readonly TrendDay[],
  today: Day,
  rules: Rules = RULES,
): Break[] {
  if (!trend.length) return [];
  const start = trend[0].date;
  const food: (number | null)[] = [];
  for (const [day, { kcal }] of days) {
    if (kcal !== null && start <= day && day < today)
      food[daysBetween(start, day)] = kcal;
  }
  for (let n = 0; n < food.length; n++) food[n] ??= null;

  const { beside, least_logged } = rules;
  const before = food.map((_, n) =>
    usualIn(food.slice(Math.max(0, n - beside), n), least_logged.before),
  );
  const after = food.map((_, n) =>
    usualIn(food.slice(n, n + beside), least_logged.after),
  );
  const tdeeOn = (n: number) => trend[Math.min(n, trend.length - 1)].tdee;

  /** How sure it is that they had one between two days, or null if it isn't likely. */
  function scoreOf(first: number, last: number): number | null {
    const [was, next] = [before[first], after[last + 1]];
    const length = last - first + 1;
    // Otherwise, it's only over once there's enough after it to tell.
    const is_unfinished = last === food.length - 1;
    if (!was || !(next || is_unfinished)) return null;
    if (is_unfinished && length > rules.most_unfinished) return null;

    const usual = Math.max(was.kcal, next?.kcal ?? 0);
    // What's logged during it makes this more certain.
    const gap = (tdeeOn(first - 1) + tdeeOn(last + 2 * WEEK)) / 2 - usual;
    if (gap <= 0) return null;
    /** 0 is what they usually eat and 1 is their TDEE, so one feast can't be a break. */
    const placeOf = (kcal: number) => Math.max(0, Math.min(1, (kcal - usual) / gap));
    const isMore = (n: number) => placeOf(food[n] ?? 0) > 0.5;
    if (!isMore(first) || !isMore(last)) return null;

    const placesIn = (from: number, to: number) =>
      food
        .slice(Math.max(0, from), to + 1)
        .flatMap((kcal) => kcal ?? [])
        .map(placeOf);
    const mean = (places: number[]) =>
      places.reduce((sum, place) => sum + place, 0) / places.length;
    const during = placesIn(first, last);
    const not_more = during.filter((place) => place <= 0.5).length;
    if (length - not_more < rules.least_days) return null;
    const share = mean(during);
    if (share < rules.share) return null;
    const sd = Math.max(was.sd, next?.sd ?? 0);
    if (share * gap * Math.sqrt(during.length) < rules.stands_out * sd) return null;
    for (const week of [
      placesIn(first - WEEK, first - 1),
      placesIn(last + 1, last + WEEK),
    ]) {
      if (week.length && mean(week) > rules.most_beside) return null;
    }
    return (share - 0.5) * during.length;
  }

  const found: { first: number; last: number; score: number }[] = [];
  for (let first = 1; first < food.length; first++) {
    if (food[first] === null || !before[first]) continue;
    const end = Math.min(food.length, first + rules.most_days);
    for (let last = first + rules.least_days - 1; last < end; last++) {
      const score = food[last] === null ? null : scoreOf(first, last);
      if (score !== null) found.push({ first, last, score });
    }
  }
  // The most likely first, and then only what doesn't overlap it.
  const best: typeof found = [];
  for (const one of found.sort((a, b) => b.score - a.score)) {
    if (best.every(({ first, last }) => last < one.first || one.last < first)) {
      best.push(one);
    }
  }
  return best
    .sort((a, b) => a.first - b.first)
    .map(({ first, last }) => ({
      first: addDays(start, first),
      last: addDays(start, last),
    }));
}

/** Older ones than this only change what's on charts, so they aren't worth a question. */
const ASK_ABOUT_DAYS = 365;

/** The likely breaks to ask about. There are none unless they're losing weight. */
export function breaksToAsk(
  { settings, days, weeks, calendar }: Records,
  trend: readonly TrendDay[],
  today: Day,
): Break[] {
  if (settings.plan.kind !== "own" || settings.plan.goal !== "lose") return [];
  // There isn't a TDEE to compare with yet.
  if (findWait(settings, days, today)) return [];
  // They weren't losing weight in any week with another goal.
  const others = weeks
    .filter(({ goal }) => goal !== "lose")
    .map(({ start }) => ({ first: start, last: addDays(start, 6) }));
  return likelyBreaks(days, trend, today).filter(
    (rest) =>
      rest.last >= addDays(today, -ASK_ABOUT_DAYS) &&
      canAsk(calendar, rest) &&
      !others.some((week) => isShared(week, rest)),
  );
}

/** Everything that's needed to work out what an answer changes. */
interface Now {
  model: Model;
  records: Records;
  trend: readonly TrendDay[];
  today: Day;
}

/** What to save once they've said which were breaks and which weren't. */
export function answered(
  { model, records, trend, today }: Now,
  calendar: Calendar,
  yes: readonly Break[],
  no: readonly Break[],
): Calendar {
  const next = withAnswers(calendar, yes, no);
  const due = nextSuggestion(model, { ...records, calendar: next }, trend, today);
  // If one's due even so, it's the one they turned down before.
  return due === today ? { ...next, turned_down: calendar.turned_down } : next;
}

/**
 * What saving these as breaks does, to say before they do. `if_so` is how they'd do it. It
 * only changes suggestions, as nothing before today changes a target.
 */
export function whatChanges(
  { model, records, trend, today }: Now,
  yes: readonly Break[],
  if_so: string,
): string {
  const suggested = (calendar: Calendar) => {
    const all = { ...records, calendar };
    const news = breakNews(model, all, trend, today);
    return {
      weeks: news?.is === "due" ? showCount(news.weeks, "week") : null,
      day: nextSuggestion(model, all, trend, today),
    };
  };
  const before = suggested(records.calendar);
  let says = "";
  if (before.weeks) {
    says = `The main screen suggests a break now, after ${before.weeks} of losing weight.`;
  } else if (before.day) {
    says = `The main screen would next suggest a break on ${showDay(before.day, today)}.`;
  }
  if (!yes.length) return says;
  const now = { model, records, trend, today };
  const after = suggested(answered(now, records.calendar, yes, []));
  let then = "that doesn't change when it next suggests a break";
  if (after.weeks && after.weeks !== before.weeks) {
    then = `it still does, but after ${after.weeks}`;
  } else if (after.day && after.day !== before.day) {
    then = `the next one is on ${showDay(after.day, today)}, if you're still losing weight`;
  }
  return `${says} ${if_so}, ${then}. Your targets and TDEE stay the same.`.trim();
}
