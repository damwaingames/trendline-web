/**
 * What the app asks trendline-core, which does the calculations.
 *
 * This is the only module with its day numbers, its codes and NaN. Everything else has
 * dates, names and null.
 */
import {
  load,
  type Settings,
  TL_ASK_KCAL,
  TL_ASK_SD,
  TL_LIMIT_CAP,
  TL_LIMIT_FLOOR,
  TL_LIMIT_NONE,
  TL_LIMIT_RESULTS,
  TL_LIMIT_TOO_FAST,
  TL_METHOD_DEXA,
  TL_METHOD_EYE,
  TL_METHOD_SCALE,
  TL_PHASE_BULKING,
  TL_PHASE_CUTTING,
  TL_PHASE_MAINTENANCE,
} from "trendline-core";
import url from "trendline-core/trendline_core.wasm?url";
import { daysFrom } from "./calendar";
import { addDays, type Day, daysBetween } from "./days";
import { withoutFibre } from "./fibre";
import { isGuessOver } from "./guess";
import {
  aimOf,
  type Calendar,
  type Days,
  everyDay,
  type Goals,
  type Lean,
  type Limit,
  type Logged,
  type MacroSettings,
  type Macros,
  type Method,
  NO_CALENDAR,
  type Now,
  type OwnPlan,
  readingsBy,
  type Span,
  type Week,
} from "./records";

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
const METHODS = {
  dexa: TL_METHOD_DEXA,
  eye: TL_METHOD_EYE,
  scale: TL_METHOD_SCALE,
} as const;
/** Which kind of body fat reading to go by, if there's more than one. */
const MOST_RELIABLE_FIRST: readonly Method[] = ["dexa", "scale", "eye"];
export const KCAL_PER_KG = 7700;
/** TDEE is still mostly a guess if it's less certain than this, in kcal. */
const MOSTLY_GUESS_SD = 250;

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

/** A day's estimate with settings that are being tried. */
export interface Tried {
  tdee: number;
  unlogged_kcal: number;
  /** The weigh-in wasn't used, as it was too far from the trend. */
  left_out: boolean;
  /** How far above what it expected that day's weigh-in was. null without one. */
  miss: { kg: number; variance: number } | null;
}
export type TriedSettings = Settings;

export interface Tdee {
  kcal: number;
  low: number;
  high: number;
  mostly_guess: boolean;
}

/** Fat-free mass, with each way it could have changed since the reading. */
export interface LeanNow extends Lean {
  /** Halfway between the least and the most. */
  kg: number;
  each_kg: number[];
  each_share: number[];
  /** What the reading said. */
  percent: Span;
}

/** What a week's target was worked out from. */
export const tdeeOf = ({ kcal, change_kg }: Week) =>
  kcal - (change_kg * KCAL_PER_KG) / 7;

const GOALS = ["weight_kg", "bmi", "body_fat"] as const;
/** A goal as a weight. The ends are the same unless it's for body fat. */
export interface GoalWeight {
  is: keyof Goals;
  low_kg: number;
  high_kg: number;
  /** It's on the way to a goal for body fat. */
  milestone: boolean;
}

/** Grams a day. Protein and carbs go from the least to the most. */
export interface Grams {
  protein: number[];
  /** The least. */
  fat: number;
  /** The most, as more fat leaves less for them. */
  carbs: number[];
  /** What those would be without any fibre. */
  carbs_and_fibre: number[];
}

/** That day's estimate, and how far out it could be. */
export function tdeeOn({ tdee, tdee_sd }: TrendDay): Tdee {
  return {
    kcal: tdee,
    low: Math.max(0, tdee - 2 * tdee_sd),
    high: tdee + 2 * tdee_sd,
    mostly_guess: tdee_sd > MOSTLY_GUESS_SD,
  };
}

const extrasFrom = (calendar: Calendar, start: Day) =>
  daysFrom(calendar, start).map(({ extra_kcal }) => extra_kcal);

/** Days before a week was given keep the types they had, as they do their calories. */
function typesFor(calendar: Calendar, start: Day, today: Day, old?: Week) {
  const types = daysFrom(calendar, start).map(({ date, type }, n) =>
    date < today ? (old?.types?.[n] ?? "") : type,
  );
  return types.some(Boolean) ? { types } : {};
}

const hasTdee = (days: Days, guess: number | null) =>
  guess !== null || [...days.values()].some(({ kcal }) => kcal !== null);

/** What the library needs to know about a goal, or about a week given for one. */
const settingsOf = (plan: OwnPlan | Week) => ({
  phase: PHASES[plan.goal],
  rate: plan.goal === "stay" ? Number.NaN : plan.rate,
});

/** What they logged on each of some days in a row. */
const listed = (logged: readonly Logged[]) => ({
  weight_kg: logged.map(({ weight_kg }) => orNaN(weight_kg)),
  kcal: logged.map(({ kcal }) => orNaN(kcal)),
});

export type Model = Awaited<ReturnType<typeof loadModel>>;

const compile = () => WebAssembly.compileStreaming(fetch(url));

export async function loadModel() {
  // Safari can cut the file short while another tab's service worker is saving it, so this
  // tries once more.
  const core = await load(await compile().catch(compile));

  /** Up to the last weigh-in, or null without one. */
  function follow(days: Days, guess: number | null) {
    const { first, logged } = everyDay(days);
    if (!logged.some(({ weight_kg }) => weight_kg !== null)) return null;
    const found = core.tl_follow({
      ...listed(logged),
      guess: isGuessOver(days) ? Number.NaN : orNaN(guess),
    });
    return { ...found, first: addDays(first, found.offset) };
  }

  /**
   * Fat-free mass at the end of the trend, from only one kind of reading. A DEXA or an
   * estimate is the newest one, and how much their weight has changed since. A scale's is
   * the average of `scale` over the 7 days up to `on`, if they use its body fat.
   */
  function leanFrom(
    method: Method,
    trend: readonly Now[],
    days: Days,
    { lean_loss, use_scale }: MacroSettings,
    scale: string | null,
    on: Day,
  ): LeanNow | null {
    const readings = readingsBy(days, method);
    const found = core.tl_lean_mass({
      first_day: toNumber(trend[0].date),
      trend_kg: trend.map(({ trend_kg }) => trend_kg),
      today: toNumber(on),
      lean_loss: [lean_loss.low, lean_loss.high],
      use_scale,
      // Only whether each one is theirs matters, and a name can be empty.
      scale: 0,
      reading_day: readings.map(({ day }) => toNumber(day)),
      reading_method: readings.map(() => METHODS[method]),
      reading_scale: readings.map(({ device }) => (device === scale ? 0 : 1)),
      reading_low: readings.map(({ low }) => low),
      reading_high: readings.map(({ high }) => high),
    });
    if (!found) return null;
    const used_day = toDay(found.used_day);
    // A scale's is an average, and another scale can have a reading on its last day.
    const used = readings.find(({ day, device }) =>
      method === "scale" ? device === scale : day === used_day,
    );
    if (!used) return null;
    const [low_kg, high_kg] = found.range_kg;
    const [low, high] = found.used_range;
    return {
      method,
      device: used.device,
      day: used_day,
      kg: found.middle_kg,
      low_kg,
      high_kg,
      each_kg: found.lean_kg,
      each_share: found.lean_share,
      percent: { low, high },
    };
  }

  /** The target for the week from a day, as it would be given on `today`. */
  function weekFrom(
    trend: readonly TrendDay[],
    days: Days,
    plan: OwnPlan,
    weeks: readonly Week[],
    start: Day,
    today = start,
    calendar = NO_CALENDAR,
  ): Week {
    const now = trend[trend.length - 1];
    const old = weeks.find((week) => week.start === start);
    const planned = core.tl_plan_week({
      today: toNumber(today),
      ...settingsOf(plan),
      calorie_floor: plan.floor_kcal,
      extra: extrasFrom(calendar, start),
      start: toNumber(start),
      first_day: toNumber(trend[0].date),
      trend_kg: trend.map(({ trend_kg }) => trend_kg),
      food_water_kg: trend.map(({ food_water_kg }) => food_water_kg),
      kcal: trend.map(({ date }) => orNaN(days.get(date)?.kcal)),
      tdee: now.tdee,
      given_start: weeks.map((week) => toNumber(week.start)),
      given_kcal: weeks.map(({ kcal }) => kcal),
      given_phase: weeks.map((week) => PHASES[week.goal]),
      replaces: old?.days ?? [],
    });
    return {
      ...aimOf(plan),
      start,
      since: today,
      kcal: planned.target,
      days: planned.days,
      ...typesFor(calendar, start, today, old),
      floor_kcal: plan.floor_kcal,
      limit: LIMITS[planned.limit],
      without_kcal: planned.without,
      change_kg: ((planned.target - now.tdee) * 7) / KCAL_PER_KG,
      now: { date: now.date, trend_kg: now.trend_kg },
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

    /**
     * What each day would be with other settings, without a first guess. Days before the
     * first weigh-in and after the last aren't there.
     */
    trySettings(
      logged: readonly Logged[],
      settings: TriedSettings,
    ): (Tried | undefined)[] {
      const found = core.tl_follow({
        ...listed(logged),
        guess: Number.NaN,
        ...settings,
      });
      return logged.map(({ weight_kg }, day) => {
        const n = day - found.offset;
        if (!(n in found.tdee)) return undefined;
        return {
          tdee: found.tdee[n],
          unlogged_kcal: found.unlogged_kcal[n],
          left_out: found.set_aside[n],
          miss:
            weight_kg === null
              ? null
              : { kg: found.miss_kg[n], variance: found.miss_variance[n] },
        };
      });
    },

    /** The latest, or null if there's no food or first guess to work it out from. */
    tdee(trend: readonly TrendDay[], days: Days, guess: number | null): Tdee | null {
      const now = trend.at(-1);
      return now && hasTdee(days, guess) ? tdeeOn(now) : null;
    },

    /** The target for a new week, or null if it isn't time for one. */
    week(
      trend: readonly TrendDay[],
      days: Days,
      guess: number | null,
      plan: OwnPlan,
      weeks: readonly Week[],
      today: Day,
      calendar: Calendar,
    ): Week | null {
      if (!trend.length) return null;
      const saved =
        weeks.findLast(({ start }) => start <= today && today < addDays(start, 7)) ??
        weeks.at(-1);
      // For a week that's over, it's due whatever its days were.
      const isOver = !saved || addDays(saved.start, 7) <= today;
      const due = core.tl_week_due({
        today: toNumber(today),
        ...settingsOf(plan),
        calorie_floor: plan.floor_kcal,
        extra: extrasFrom(calendar, isOver ? today : saved.start),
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
        : weekFrom(trend, days, plan, weeks, toDay(due), today, calendar);
    },

    /** Each day's calories in a week that averages this. */
    split: (kcal: number, start: Day, calendar: Calendar): number[] =>
      core.tl_split({ kcal, extra: extrasFrom(calendar, start) }),

    /** Full weeks of losing weight since the last break, or since the first weigh-in. */
    weeksLosing: (
      first: Day,
      { breaks }: Calendar,
      weeks: readonly Week[],
      today: Day,
    ): number =>
      core.tl_weeks_cutting({
        first_weigh_in: toNumber(first),
        break_first: breaks.map(({ first }) => toNumber(first)),
        break_last: breaks.map(({ last }) => toNumber(last)),
        given_start: weeks.map(({ start }) => toNumber(start)),
        given_phase: weeks.map(({ goal }) => PHASES[goal]),
        today: toNumber(today),
      }),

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

    leanFrom,

    /**
     * Fat-free mass at the end of the trend, from the most reliable kind of reading there
     * is. A scale's average is up to the first of `ons` that it has any for.
     */
    leanMass(
      trend: readonly Now[],
      days: Days,
      macros: MacroSettings,
      scale: string | null,
      ...ons: Day[]
    ): LeanNow | null {
      for (const method of MOST_RELIABLE_FIRST) {
        for (const on of ons) {
          const found = leanFrom(method, trend, days, macros, scale, on);
          if (found) return found;
        }
      }
      return null;
    },

    /** What it was or will be at another weight, in kg, going by a DEXA or an estimate. */
    leanAt(
      { method, day, percent }: Pick<LeanNow, "method" | "day" | "percent">,
      { lean_loss }: MacroSettings,
      then_kg: number,
      kg: number,
    ): number {
      const found = core.tl_lean_mass({
        first_day: toNumber(day),
        trend_kg: [then_kg, kg],
        today: toNumber(day),
        lean_loss: [lean_loss.low, lean_loss.high],
        use_scale: false,
        scale: 0,
        reading_day: [toNumber(day)],
        reading_method: [METHODS[method]],
        reading_scale: [0],
        reading_low: [percent.low],
        reading_high: [percent.high],
      });
      if (!found) throw new Error("This needs a DEXA or an estimate");
      return found.middle_kg;
    },

    /** Each goal that can be worked out, from what they weighed and how much was lean. */
    goals(
      { weight_kg, bmi, body_fat }: Goals,
      height_cm: number | null,
      lean: LeanNow | null,
      trend_kg: number,
    ): GoalWeight[] {
      const unknown = Array<number>(4).fill(Number.NaN);
      const found = core.tl_goals({
        weight_kg: trend_kg,
        goal_weight_kg: orNaN(weight_kg),
        goal_bmi: orNaN(bmi),
        height_cm: orNaN(height_cm),
        goal_body_fat: [orNaN(body_fat?.low), orNaN(body_fat?.high)],
        lean_kg: lean?.each_kg ?? unknown,
        lean_share: lean?.each_share ?? unknown,
      });
      if (!found) return [];
      return GOALS.map((is, n) => ({
        is,
        low_kg: found.low_kg[n],
        high_kg: found.high_kg[n],
        milestone: found.milestone[n],
      })).filter(({ low_kg }) => !Number.isNaN(low_kg));
    },

    /** What a day's calories come to. Carbs get what protein, fat and fibre leave. */
    grams(kcal: number, { kg, protein, fat_floor, carbs }: Macros): Grams {
      const found = core.tl_macros({
        kcal,
        per_kg: kg,
        protein: [protein.low, protein.high],
        fat_floor,
      });
      return {
        protein: found.protein_g,
        fat: found.fat_g,
        carbs_and_fibre: found.carbs_g,
        carbs: found.carbs_g.map((grams) => withoutFibre(grams, carbs)),
      };
    },
  };
}
