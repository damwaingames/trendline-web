/**
 * What the app asks trendline-core, which does the calculations.
 *
 * This is the only module with its day numbers, its codes and NaN. Everything else has
 * dates, names and null.
 */
import {
  load,
  TL_ASK_KCAL,
  TL_ASK_SD,
  TL_LIMIT_CAP,
  TL_LIMIT_FLOOR,
  TL_LIMIT_NONE,
  TL_LIMIT_RESULTS,
  TL_LIMIT_TOO_FAST,
  TL_PHASE_BULKING,
  TL_PHASE_CUTTING,
  TL_PHASE_MAINTENANCE,
} from "trendline-core";
import url from "trendline-core/trendline_core.wasm?url";
import { addDays, type Day, daysBetween } from "./days";
import type { Days, Limit, OwnPlan, Week } from "./records";

const PHASES = {
  lose: TL_PHASE_CUTTING,
  stay: TL_PHASE_MAINTENANCE,
  gain: TL_PHASE_BULKING,
} as const;
const LIMITS: Record<number, Limit | null> = {
  [TL_LIMIT_NONE]: null,
  [TL_LIMIT_CAP]: "cap",
  [TL_LIMIT_RESULTS]: "results",
  [TL_LIMIT_TOO_FAST]: "too fast",
  [TL_LIMIT_FLOOR]: "floor",
};
const KCAL_PER_KG = 7700;
/** TDEE is still mostly a guess if it's less certain than this, in kcal. */
const MOSTLY_GUESS_SD = 250;
// There are no day types yet, so no day gets more than another.
const EXTRA = [0, 0, 0, 0, 0, 0, 0];

const toNumber = (day: Day) => daysBetween("1970-01-01", day);
const toDay = (number: number) => addDays("1970-01-01", number);
const orNaN = (value: number | null | undefined) => value ?? Number.NaN;

export interface FarOff {
  expected_kg: number;
  /** How far above that the weigh-in is, or below if it's negative. */
  gap_kg: number;
  /** Whether the trend would leave it out. */
  set_aside: boolean;
}

export interface TrendDay {
  date: Day;
  /** That day's weigh-in, if there was one. */
  weight_kg: number | null;
  /** The weigh-in wasn't used, as it was too far from the trend. */
  left_out: boolean;
  trend_kg: number;
  tdee: number;
  tdee_sd: number;
  food_water_kg: number;
  unlogged_kcal: number;
}

export interface Tdee {
  kcal: number;
  low: number;
  high: number;
  mostly_guess: boolean;
}

const hasTdee = (days: Days, guess: number | null) =>
  guess !== null || [...days.values()].some(({ kcal }) => kcal !== null);

/** What the library needs to know about a goal, or about a week given for one. */
const settingsOf = (plan: OwnPlan | Week) => ({
  phase: PHASES[plan.goal],
  rate: plan.goal === "stay" ? Number.NaN : plan.rate,
});

export type Model = Awaited<ReturnType<typeof loadModel>>;

const compile = () => WebAssembly.compileStreaming(fetch(url));

export async function loadModel() {
  // Safari can cut the file short while another tab's service worker is saving it, so this
  // tries once more.
  const core = await load(await compile().catch(compile));

  /** Up to the last weigh-in, or null without one. */
  function follow(days: Days, guess: number | null) {
    const logged = [...days].filter(
      ([, { weight_kg, kcal }]) => weight_kg !== null || kcal !== null,
    );
    if (!logged.some(([, { weight_kg }]) => weight_kg !== null)) return null;
    const dates = logged.map(([day]) => day).sort();
    const first = dates[0];
    const count = daysBetween(first, dates[dates.length - 1]) + 1;
    const all = Array.from({ length: count }, (_, n) => days.get(addDays(first, n)));
    const kcal = all.map((day) => orNaN(day?.kcal));
    const found = core.tl_follow({
      weight_kg: all.map((day) => orNaN(day?.weight_kg)),
      kcal,
      guess: orNaN(guess),
    });
    return { ...found, first: addDays(first, found.offset) };
  }

  /** The target for the week from a day, as it would be given on `today`. */
  function weekFrom(
    trend: readonly TrendDay[],
    days: Days,
    plan: OwnPlan,
    weeks: readonly Week[],
    start: Day,
    today = start,
  ): Week {
    const now = trend[trend.length - 1];
    const planned = core.tl_plan_week({
      today: toNumber(today),
      ...settingsOf(plan),
      calorie_floor: plan.floor_kcal,
      extra: EXTRA,
      start: toNumber(start),
      first_day: toNumber(trend[0].date),
      trend_kg: trend.map(({ trend_kg }) => trend_kg),
      food_water_kg: trend.map(({ food_water_kg }) => food_water_kg),
      kcal: trend.map(({ date }) => orNaN(days.get(date)?.kcal)),
      tdee: now.tdee,
      given_start: weeks.map((week) => toNumber(week.start)),
      given_kcal: weeks.map(({ kcal }) => kcal),
      given_phase: weeks.map((week) => PHASES[week.goal]),
      replaces: weeks.find((week) => week.start === start)?.days ?? [],
    });
    const { goal, floor_kcal } = plan;
    return {
      ...(goal === "stay" ? { goal } : { goal, rate: plan.rate }),
      start,
      since: today,
      kcal: planned.target,
      days: planned.days,
      floor_kcal,
      limit: LIMITS[planned.limit],
      without_kcal: planned.without,
      change_kg: ((planned.target - now.tdee) * 7) / KCAL_PER_KG,
    };
  }

  return {
    weekFrom,

    unlikelyFood: (kcal: number) => kcal > TL_ASK_KCAL,

    /** How far a weigh-in is from what the days before it suggest, if it's a lot. */
    unlikelyWeight(days: Days, guess: number | null, on: Day, kg: number) {
      const until = new Map(
        [...days].map(([day, { weight_kg, kcal }]) => [
          day,
          { weight_kg: day < on ? weight_kg : null, kcal },
        ]),
      );
      until.set(on, { weight_kg: kg, kcal: days.get(on)?.kcal ?? null });
      const found = follow(until, guess);
      if (!found) return null;
      const last = found.trend_kg.length - 1;
      const gap_kg = found.miss_kg[last];
      const sds = Math.abs(gap_kg) / Math.sqrt(found.miss_variance[last]);
      if (sds <= TL_ASK_SD) return null;
      const set_aside = found.set_aside[last];
      return { expected_kg: kg - gap_kg, gap_kg, set_aside } satisfies FarOff;
    },

    /** Every day from the first weigh-in to the last. */
    trend(days: Days, guess: number | null): TrendDay[] {
      const found = follow(days, guess);
      if (!found) return [];
      return found.trend_kg.map((trend_kg, n) => {
        const date = addDays(found.first, n);
        return {
          date,
          weight_kg: days.get(date)?.weight_kg ?? null,
          left_out: found.set_aside[n],
          trend_kg,
          tdee: found.tdee[n],
          tdee_sd: found.tdee_sd[n],
          food_water_kg: found.food_water_kg[n],
          unlogged_kcal: found.unlogged_kcal[n],
        };
      });
    },

    /** The latest, or null if there's no food or first guess to work it out from. */
    tdee(trend: readonly TrendDay[], days: Days, guess: number | null): Tdee | null {
      const now = trend.at(-1);
      if (!now || !hasTdee(days, guess)) return null;
      const { tdee, tdee_sd } = now;
      return {
        kcal: tdee,
        low: Math.max(0, tdee - 2 * tdee_sd),
        high: tdee + 2 * tdee_sd,
        mostly_guess: tdee_sd > MOSTLY_GUESS_SD,
      };
    },

    /** The target for a new week, or null if it isn't time for one. */
    week(
      trend: readonly TrendDay[],
      days: Days,
      guess: number | null,
      plan: OwnPlan,
      weeks: readonly Week[],
      today: Day,
    ): Week | null {
      if (!trend.length) return null;
      const saved =
        weeks.findLast(({ start }) => start <= today && today < addDays(start, 7)) ??
        weeks.at(-1);
      const due = core.tl_week_due({
        today: toNumber(today),
        ...settingsOf(plan),
        calorie_floor: plan.floor_kcal,
        extra: EXTRA,
        has_tdee: hasTdee(days, guess),
        saved: saved
          ? {
              ...settingsOf(saved),
              start: toNumber(saved.start),
              since: toNumber(saved.since),
              kcal: saved.kcal,
              days: saved.days,
              floor: saved.floor_kcal,
            }
          : null,
      });
      return due === null
        ? null
        : weekFrom(trend, days, plan, weeks, toDay(due), today);
    },

    /** Whether to mention, with a week's target, that they seem to eat more then. */
    eatsMoreUnlogged(
      trend: readonly TrendDay[],
      days: Days,
      weeks: readonly Week[],
      { start, since }: Week,
    ): boolean {
      const first = trend[0].date;
      // Food still counts after the last weigh-in, which the trend stops at.
      const count = Math.max(trend.length, daysBetween(first, since) + 1);
      const all = Array.from({ length: count }, (_, n) => addDays(first, n));
      return core.tl_eats_more_unlogged({
        first_day: toNumber(first),
        unlogged_kcal: all.map((_, n) => orNaN(trend[n]?.unlogged_kcal)),
        kcal: all.map((day) => orNaN(days.get(day)?.kcal)),
        given_start: weeks.map((week) => toNumber(week.start)),
        given_since: weeks.map((week) => toNumber(week.since)),
        start: toNumber(start),
        since: toNumber(since),
      });
    },
  };
}
