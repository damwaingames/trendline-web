import { addDays, type Day, MOST_AHEAD } from "./days";

export type Unit = "kg" | "lb";

/** rate is the % of body weight a week. */
export type Aim = { goal: "stay" } | { goal: "lose" | "gain"; rate: number };
export type Goal = Aim["goal"];
/** Only the goal and rate of something that has more. */
export const aimOf = (from: Aim): Aim =>
  from.goal === "stay" ? { goal: from.goal } : { goal: from.goal, rate: from.rate };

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

/** The rule that set a week's target, if it wasn't just their TDEE and goal. */
export type Limit = "cap" | "results" | "too fast" | "floor";

/** A week's target. It's only saved once they accept it. */
export type Week = Aim & {
  start: Day;
  /** The day it was given. That's after the start if it replaced another that week. */
  since: Day;
  kcal: number;
  /** Each day's calories. Any from before it was given are what they were then. */
  days: number[];
  floor_kcal: number;
  limit: Limit | null;
  /** What it would have been without that limit, but with the others. */
  without_kcal: number;
  /** What they'd gain in a week at that TDEE, or lose if it's negative. */
  change_kg: number;
};

/**
 * Whether a week could have been given by today. If their device's date was ahead when they
 * accepted one, it starts too late, or was given too late. Before that was noticed here,
 * the app could offer the same week again, so one can also start long after it was given.
 */
export const isPossible = ({ start, since }: Week, today: Day) =>
  since <= addDays(today, MOST_AHEAD) && start <= addDays(since, MOST_AHEAD);

/** Everything they'd lose without a backup. */
export interface Records {
  settings: Settings;
  days: Days;
  /** Each week they've accepted a target for, oldest first. */
  weeks: readonly Week[];
}

/** What's in the boxes for a day, if it isn't what's saved. */
export type Typed = Partial<Record<keyof Logged, string>>;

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
