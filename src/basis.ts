/** What a week's macros and their goals are worked out from, as in the terminal app. */
import { scalesIn } from "./boxes";
import type { Day } from "./days";
import {
  type GoalWeight,
  KCAL_PER_KG,
  type LeanNow,
  type Model,
  type TrendDay,
} from "./model";
import { showRange } from "./numbers";
import type { Days, Macros, Now, Settings, Week } from "./records";

export interface Basis {
  now: Now;
  lean: LeanNow | null;
  goals: GoalWeight[];
}

/**
 * The trend a week was given with. If it doesn't say, the TDEE it was worked out from is
 * the same as on that day, unless something from before then has changed.
 */
function trendFor(
  { now, since, kcal, change_kg }: Week,
  trend: readonly TrendDay[],
): Now | undefined {
  if (now) return now;
  const by = trend.filter(({ date }) => date <= since);
  const tdee = kcal - (change_kg * KCAL_PER_KG) / 7;
  return by.findLast((day) => Math.abs(day.tdee - tdee) < 1e-6) ?? by.at(-1);
}

/**
 * From the trend when a week was given. A scale's average is from then too, or from today
 * if it had no readings yet. `week` is null if there isn't one.
 */
export function findBasis(
  model: Model,
  { goals, height_cm, macros }: Settings,
  days: Days,
  trend: readonly TrendDay[],
  week: Week | null,
  today: Day,
): Basis {
  const known = new Map([...days].filter(([day]) => day <= today));
  const scale = scalesIn(known)[0] ?? null;
  const now = (week && trendFor(week, trend)) ?? trend[trend.length - 1];
  const until = [...trend.filter(({ date }) => date < now.date), now];
  const leanOn = (on: Day) => model.leanMass(until, known, macros, scale, on);
  const lean = leanOn(week?.since ?? today) ?? leanOn(today);
  return {
    now: { date: now.date, trend_kg: now.trend_kg },
    lean,
    goals: model.goals(goals, height_cm, lean, now.trend_kg),
  };
}

/** What to keep with a week. Nothing's there unless they've given something for it. */
export function macrosFrom(
  { lean, goals }: Basis,
  { macros: { protein, fat_floor, fibre_g } }: Settings,
): Pick<Week, "macros" | "fibre_g"> {
  const fibre = fibre_g === null ? {} : { fibre_g };
  const kg = lean?.kg ?? goals[0]?.low_kg;
  if (kg === undefined) return fibre;
  const macros: Macros = { kg, protein, fat_floor, lean: null };
  if (lean) {
    const { method, device, day, low_kg, high_kg } = lean;
    macros.lean = { method, device, day, low_kg, high_kg };
  }
  return { macros, ...fibre };
}

/** What a week's calories come to in grams, as it's shown. */
export function macroRows(
  model: Model,
  { kcal, macros, fibre_g }: Week,
): { name: string; value: string }[] {
  const rows: { name: string; value: string }[] = [];
  if (macros) {
    const { protein, fat, carbs } = model.grams(kcal, macros);
    rows.push(
      { name: "Protein", value: `${showRange(protein)} g` },
      { name: "Fat", value: `${showRange([fat])} g or more` },
      { name: "Carbs", value: `${showRange(carbs)} g` },
    );
  }
  if (fibre_g) rows.push(fibreRow(fibre_g));
  return rows;
}
export const fibreRow = (grams: number) => ({
  name: "Fibre",
  value: `${showRange([grams])} g`,
});

/**
 * A week they've accepted, with the macros it would get now. It's null if they'd look the
 * same, or if only what scales say has moved, as that always does.
 */
export function withNewMacros(
  model: Model,
  week: Week,
  basis: Basis,
  settings: Settings,
): Week | null {
  const { macros: _, fibre_g: __, ...rest } = week;
  const next: Week = { ...rest, now: basis.now, ...macrosFrom(basis, settings) };
  const rows = macroRows(model, next);
  if (!rows.length || isDeepEqual(rows, macroRows(model, week))) return null;
  return onlyScaleMoved(week, next) ? null : next;
}

const isDeepEqual = (one: unknown, other: unknown) =>
  JSON.stringify(one) === JSON.stringify(other);

/** Whether two weeks look the same. The trend and what macros are from can move unseen. */
export function looksSame(model: Model, one: Week, other: Week): boolean {
  const seen = (week: Week) => {
    const { now, macros, ...rest } = week;
    return [rest, macroRows(model, week)];
  };
  return isDeepEqual(seen(one), seen(other));
}

/** Whether both are from a scale, with the same settings. */
function onlyScaleMoved(one: Week, other: Week): boolean {
  const settings = ({ macros, fibre_g }: Week) => [
    macros?.protein,
    macros?.fat_floor,
    fibre_g,
  ];
  return (
    [one, other].every(({ macros }) => macros?.lean?.method === "scale") &&
    isDeepEqual(settings(one), settings(other))
  );
}
