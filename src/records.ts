import type { Day } from "./days";

export type Unit = "kg" | "lb";

/** rate is the % of body weight a week. */
export type Aim = { goal: "stay" } | { goal: "lose" | "gain"; rate: number };
export type Goal = Aim["goal"];

/** The app works out targets. */
export type OwnPlan = Aim & { kind: "own"; floor_kcal: number };

/** A care team gives the target, so there's nothing here to work one out from. */
export interface SupervisedPlan {
  kind: "supervised";
  kcal: number;
}

export interface Settings {
  unit: Unit;
  /** Roughly what they burn a day, if they said. */
  guess_kcal: number | null;
  plan: OwnPlan | SupervisedPlan;
}

/** Always in kg, whichever unit they use. null is anything that wasn't logged. */
export interface Logged {
  weight_kg: number | null;
  kcal: number | null;
}

export type Days = ReadonlyMap<Day, Logged>;
export type Changes = ReadonlyMap<Day, Partial<Logged>>;

export const NOTHING: Logged = { weight_kg: null, kcal: null };
export const isEmpty = ({ weight_kg, kcal }: Logged) =>
  weight_kg === null && kcal === null;

export function withChanges(days: Days, changes: Changes): Days {
  const all = new Map(days);
  for (const [day, change] of changes) {
    all.set(day, { ...(all.get(day) ?? NOTHING), ...change });
  }
  return all;
}
