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
  TL_PHASE_BULKING,
  TL_PHASE_CUTTING,
  TL_PHASE_MAINTENANCE,
} from "trendline-core";
import url from "trendline-core/trendline_core.wasm?url";
import { addDays, type Day, daysBetween } from "./days";
import type { Days, OwnPlan } from "./records";

const PHASES = {
  lose: TL_PHASE_CUTTING,
  stay: TL_PHASE_MAINTENANCE,
  gain: TL_PHASE_BULKING,
} as const;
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

export interface Week {
  start: Day;
  kcal: number;
}

export type Model = Awaited<ReturnType<typeof loadModel>>;

export async function loadModel() {
  const core = await load(await WebAssembly.compileStreaming(fetch(url)));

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
    const { offset, trend_kg } = found;
    return {
      ...found,
      first_day: toNumber(first) + offset,
      kcal: kcal.slice(offset, offset + trend_kg.length),
      last: trend_kg.length - 1,
    };
  }

  return {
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
      const gap_kg = found.miss_kg[found.last];
      const sds = Math.abs(gap_kg) / Math.sqrt(found.miss_variance[found.last]);
      if (sds <= TL_ASK_SD) return null;
      const set_aside = found.set_aside[found.last];
      return { expected_kg: kg - gap_kg, gap_kg, set_aside } satisfies FarOff;
    },

    /** The targets for the week from today, or null if there isn't enough logged. */
    week(days: Days, guess: number | null, plan: OwnPlan, today: Day): Week | null {
      const found = follow(days, guess);
      if (!found) return null;
      const settings = {
        today: toNumber(today),
        phase: PHASES[plan.goal],
        rate: plan.goal === "stay" ? Number.NaN : plan.rate,
        calorie_floor: plan.floor_kcal,
        extra: EXTRA,
      };
      const start = core.tl_week_due({
        ...settings,
        has_tdee:
          guess !== null || [...days.values()].some(({ kcal }) => kcal !== null),
        saved: null,
      });
      if (start === null) return null;
      const { target } = core.tl_plan_week({
        ...settings,
        start,
        first_day: found.first_day,
        trend_kg: found.trend_kg,
        food_water_kg: found.food_water_kg,
        kcal: found.kcal,
        tdee: found.tdee[found.last],
        given_start: [],
        given_kcal: [],
        given_phase: [],
        replaces: [],
      });
      return { start: toDay(start), kcal: target };
    },
  };
}
