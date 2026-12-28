/** What a week's macros and their goals are worked out from, as in the terminal app. */
import { addDays, type Day } from "./days";
import {
  type GoalWeight,
  KCAL_PER_KG,
  type LeanNow,
  type Model,
  type TrendDay,
} from "./model";
import { showKcal, showRange } from "./numbers";
import type { Macros, Now, Records, Settings, Week } from "./records";
import { scalesIn } from "./scales";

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
  { settings: { goals, height_cm, macros }, days, renamed_scales }: Records,
  trend: readonly TrendDay[],
  week: Week | null,
  today: Day,
): Basis {
  const known = new Map([...days].filter(([day]) => day <= today));
  const scale = scalesIn(known, renamed_scales)[0] ?? null;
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

type Row = { name: string; value: string };

/** The calories and type of each day a week's target is for, from the day it was given. */
function daysAhead({ start, since, days, types }: Week) {
  return days
    .map((kcal, n) => ({ kcal, type: types?.[n] ?? "" }))
    .filter((_, n) => addDays(start, n) >= since);
}
/** Whether any of those days get more or less than the week's average. */
export const isVaried = (week: Week) =>
  daysAhead(week).some(({ kcal }) => kcal !== week.kcal);
export const aDay = (week: Week) =>
  `${showKcal(week.kcal)} a day${isVaried(week) ? " on average" : ""}`;

/** How many ends of the range for carbs come to nothing, on the days with the least. */
export function endsWithoutCarbs(model: Model, week: Week): number {
  const { macros } = week;
  if (!macros) return 0;
  const least = Math.min(...daysAhead(week).map(({ kcal }) => kcal));
  return model.grams(least, macros).carbs.filter((grams) => grams === 0).length;
}

/** What each kind of day gets, from the most calories to the least, if they differ. */
function kindRows(model: Model, week: Week): Row[] {
  if (!isVaried(week)) return [];
  const { macros } = week;
  const kinds = new Map(daysAhead(week).map(({ kcal, type }) => [type, kcal]));
  return [...kinds]
    .sort(([, one], [, other]) => other - one)
    .map(([type, kcal]) => {
      const carbs = macros && showRange(model.grams(kcal, macros).carbs);
      return {
        name: type || "Plain days",
        value: `${showKcal(kcal)}${macros ? `, ${carbs} g of carbs` : ""}`,
      };
    });
}

/** What a week's calories come to in grams, and on each kind of day, as it's shown. */
export function macroRows(model: Model, week: Week): Row[] {
  const { kcal, macros, fibre_g } = week;
  const rows: Row[] = [];
  if (macros) {
    const { protein, fat, carbs } = model.grams(kcal, macros);
    rows.push(
      { name: "Protein", value: `${showRange(protein)} g` },
      { name: "Fat", value: `${showRange([fat])} g or more` },
    );
    if (!isVaried(week)) rows.push({ name: "Carbs", value: `${showRange(carbs)} g` });
  }
  if (fibre_g) rows.push(fibreRow(fibre_g));
  return [...rows, ...kindRows(model, week)];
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
  if (!next.macros && !next.fibre_g) return null;
  if (isDeepEqual(macroRows(model, next), macroRows(model, week))) return null;
  return onlyScaleMoved(week, next) ? null : next;
}

const isDeepEqual = (one: unknown, other: unknown) =>
  JSON.stringify(one) === JSON.stringify(other);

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
