/** What a week's macros and their goals are worked out from, as in the terminal app. */
import { addDays, type Day } from "./days";
import { METHOD_NAMES } from "./describe";
import { carbRule } from "./fibre";
import {
  type GoalWeight,
  type LeanNow,
  type Model,
  type TrendDay,
  tdeeOf,
} from "./model";
import { showKcal, showRange, showSpan, showWeights } from "./numbers";
import type { CarbRule, Food, Macros, Now, Records, Settings, Week } from "./records";
import { scalesIn } from "./scales";

export interface Basis {
  now: Now;
  lean: LeanNow | null;
  goals: GoalWeight[];
  carbs: CarbRule;
}

/**
 * The day in the trend that a week was given with. There isn't one if something from before
 * then has changed since, as its TDEE is different now.
 */
export function dayGiven(week: Week, trend: readonly TrendDay[]): TrendDay | undefined {
  const last = week.now?.date;
  const tdee = tdeeOf(week);
  return trend.findLast(
    (day) =>
      (last ? day.date === last : day.date <= week.since) &&
      Math.abs(day.tdee - tdee) < 1e-6,
  );
}
/** The trend a week was given with, or as near as there is if it doesn't say. */
const trendFor = (week: Week, trend: readonly TrendDay[]): Now | undefined =>
  week.now ?? dayGiven(week, trend) ?? trend.findLast(({ date }) => date <= week.since);

/**
 * From the trend when a week was given. A scale's average is from then too, or from today
 * if it had no readings yet. Both come before an estimate, so that using another scale
 * can't change which kind it's from. `week` is null if there isn't one.
 */
export function findBasis(
  model: Model,
  { settings: { goals, height_cm, macros }, days, renamed_scales }: Records,
  trend: readonly TrendDay[],
  week: Week | null,
  today: Day,
): Basis {
  const known = new Map([...days].filter(([day]) => day <= today));
  const scale = scalesIn(known, renamed_scales)[0] ?? null;
  const now = (week && trendFor(week, trend)) ?? trend[trend.length - 1];
  const until = [...trend.filter(({ date }) => date < now.date), now];
  const since = week?.since ?? today;
  const lean = model.leanMass(until, known, macros, scale, since, today);
  return {
    now: { date: now.date, trend_kg: now.trend_kg },
    lean,
    goals: model.goals(goals, height_cm, lean, now.trend_kg),
    carbs: carbRule(days, since, macros),
  };
}

/** The body fat to log when there's none to work from. */
export const wantedFor = ({ macros }: Settings) =>
  macros.use_scale
    ? "a DEXA, a recent scale reading or an estimate"
    : "a DEXA or an estimate";

/** What to keep with a week. Nothing's there unless they've given something for it. */
export function macrosFrom(
  { lean, goals, carbs }: Basis,
  { macros: { protein, fat_floor, fibre_g } }: Settings,
): Pick<Week, "macros" | "fibre_g"> {
  const fibre = fibre_g === null ? {} : { fibre_g };
  const kg = lean?.kg ?? goals[0]?.low_kg;
  if (kg === undefined) return fibre;
  const macros: Macros = { kg, protein, fat_floor, lean: null, carbs };
  if (lean) {
    const { method, device, day, low_kg, high_kg } = lean;
    macros.lean = { method, device, day, low_kg, high_kg };
  }
  return { macros, ...fibre };
}

type Row = { name: string; value: string };

/** Each goal as a weight, or what it needs to be one. */
export function goalRows(settings: Settings, basis: Basis): Row[] {
  const { goals, macros, unit } = settings;
  const all = [
    { is: "weight_kg", name: "weight", needs: "" },
    { is: "bmi", name: `BMI of ${goals.bmi}`, needs: "Needs your height, in settings" },
    {
      is: "body_fat",
      name: `body fat of ${goals.body_fat && showSpan(goals.body_fat)}`,
      needs: basis.lean
        ? `Can't be worked out, as ${showSpan(macros.lean_loss)} of what you lose or gain isn't fat`
        : `Needs ${wantedFor(settings)}`,
    },
  ] as const;
  return all
    .filter(({ is }) => goals[is] !== null)
    .map(({ is, name, needs }) => {
      const found = basis.goals.find((goal) => goal.is === is);
      const isMilestone = is !== "body_fat" && goals.body_fat !== null;
      return {
        name: `${isMilestone ? "Milestone" : "Goal"} ${name}`,
        value: found ? showWeights([found.low_kg, found.high_kg], unit) : needs,
      };
    });
}

/** The calories and type of each day a week's target is for, from the day it was given. */
export function daysAhead({ start, since, days, types }: Week) {
  return days
    .map((kcal, n) => ({ date: addDays(start, n), kcal, type: types?.[n] ?? "" }))
    .filter(({ date }) => date >= since);
}
/** Whether any of those days get more or less than the week's average. */
export const isVaried = (week: Week) =>
  daysAhead(week).some(({ kcal }) => kcal !== week.kcal);
export const aDay = (week: Week) =>
  `${showKcal(week.kcal)} a day${isVaried(week) ? " on average" : ""}`;

/** What uses up the calories, if that leaves no carbs on the days with the least. */
export function whyNoCarbs(model: Model, week: Week): string {
  const { macros } = week;
  if (!macros) return "";
  const least = Math.min(...daysAhead(week).map(({ kcal }) => kcal));
  const { carbs, carbs_and_fibre } = model.grams(least, macros);
  const none = carbs_and_fibre.filter((_, n) => carbs[n] === 0);
  if (!none.length) return "";
  const when =
    none.length < carbs.length
      ? "At the top of your protein range, protein"
      : isVaried(week)
        ? "On some days, protein"
        : "Protein";
  const what = none.some((grams) => grams > 0) ? ", fat and fibre" : " and fat";
  return `${when}${what} alone use up these calories.`;
}

/** Which targets are only the most or the least that someone can have. */
export const BOUNDS: Partial<Record<Food, "most" | "least">> = {
  fat_g: "least",
  carbs_g: "most",
  fibre_g: "least",
};
/** A target for any food, such as "at most 250 g". `amount` can be a range. */
export function asTarget(name: Food, amount: string): string {
  if (BOUNDS[name] === "most") return `at most ${amount}`;
  return BOUNDS[name] === "least" ? `${amount} or more` : amount;
}

/** What each kind of day gets, from the most calories to the least, if they differ. */
function kindRows(model: Model, week: Week): Row[] {
  if (!isVaried(week)) return [];
  const { macros } = week;
  const kinds = new Map(daysAhead(week).map(({ kcal, type }) => [type, kcal]));
  return [...kinds]
    .sort(([, one], [, other]) => other - one)
    .map(([type, kcal]) => ({
      name: type || "Plain days",
      // Short, so that it stays on one line beside the graph.
      value: macros
        ? `${showKcal(kcal)}, max carbs ${showRange(model.grams(kcal, macros).carbs)} g`
        : showKcal(kcal),
    }));
}

/** What a week's calories come to in grams, and on each kind of day, as it's shown. */
export function macroRows(model: Model, week: Week): Row[] {
  const { kcal, macros, fibre_g } = week;
  const rows: Row[] = [];
  if (macros) {
    const { protein, fat, carbs } = model.grams(kcal, macros);
    rows.push(
      { name: "Protein", value: `${showRange(protein)} g` },
      { name: "Fat", value: asTarget("fat_g", `${showRange([fat])} g`) },
    );
    if (!isVaried(week)) {
      rows.push({ name: "Carbs", value: asTarget("carbs_g", `${showRange(carbs)} g`) });
    }
  }
  if (fibre_g) rows.push(fibreRow(fibre_g));
  return [...rows, ...kindRows(model, week)];
}
export const fibreRow = (grams: number) => ({
  name: "Fibre",
  value: asTarget("fibre_g", `${showRange([grams])} g`),
});

/** `next` with the fibre that `week` has, unless they count carbs another way now. */
function withFibreOf(week: Week, next: Week): Week {
  const carbs = week.macros?.carbs;
  return next.macros && carbs?.style === next.macros.carbs?.style
    ? { ...next, macros: { ...next.macros, carbs } }
    : next;
}

/**
 * A week they've accepted, with the macros it would get now. It's null if they'd look the
 * same, or if only what scales say or the fibre they've logged has moved, as those always
 * do.
 */
export function withNewMacros(
  model: Model,
  week: Week,
  basis: Basis,
  settings: Settings,
): Week | null {
  const { macros: _, fibre_g: __, ...rest } = week;
  const next: Week = { ...rest, now: basis.now, ...macrosFrom(basis, settings) };
  if (!next.macros && !next.fibre_g) return null;
  const looksTheSame = (other: Week) =>
    isDeepEqual(macroRows(model, other), macroRows(model, week));
  if (looksTheSame(next) || looksTheSame(withFibreOf(week, next))) return null;
  return onlyScaleMoved(week, next) ? null : next;
}

/** What to say over `update`, which is from withNewMacros. */
export function whyOffered(accepted: Week | null, update: Week): string {
  const { macros, fibre_g } = accepted ?? {};
  if (!macros && !fibre_g) return "You can have these with this week's target too:";
  const since = "what you've set or logged since, these would be:";
  const reasons: string[] = [];
  // It was accepted before 1.2.0.
  if (macros && !macros.carbs && update.macros?.carbs?.style === "UK/EU") {
    reasons.push("Carbs now allow for fibre.");
  }
  // Before 1.3.0, a newer estimate came before a DEXA, and any came before a scale.
  const method = update.macros?.lean?.method;
  if (macros?.lean?.method === "eye" && method && method !== "eye") {
    const name = METHOD_NAMES[method];
    reasons.push(`Body fat now comes from your ${name}, not your estimate.`);
  }
  const start = reasons.length ? "With that, and" : "With";
  return [...reasons, `${start} ${since}`].join(" ");
}

const isDeepEqual = (one: unknown, other: unknown) =>
  JSON.stringify(one) === JSON.stringify(other);

/** Whether both are from a scale, with the same settings. */
function onlyScaleMoved(one: Week, other: Week): boolean {
  const settings = ({ macros, fibre_g }: Week) => [
    macros?.protein,
    macros?.fat_floor,
    // Without one, carbs are the same as in the US.
    macros?.carbs?.style ?? "US",
    fibre_g,
  ];
  return (
    [one, other].every(({ macros }) => macros?.lean?.method === "scale") &&
    isDeepEqual(settings(one), settings(other))
  );
}
