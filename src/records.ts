import { addDays, type Day, MOST_AHEAD } from "./days";

export type Unit = "kg" | "lb";
export type LengthUnit = "cm" | "in";
/** What they see and type. Everything is saved in kg and cm. */
export interface Units {
  unit: Unit;
  length_unit: LengthUnit;
}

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

export interface Settings extends Units {
  /** Roughly what they burn a day, if they said. */
  guess_kcal: number | null;
  plan: OwnPlan | SupervisedPlan;
}

export const FOOD = ["kcal", "protein_g", "fat_g", "carbs_g", "fibre_g"] as const;
/** Everything in food apart from its calories. */
export const NUTRIENTS = FOOD.filter((name) => name !== "kcal");
export const LENGTHS = [
  "waist_cm",
  "hip_cm",
  "abdomen_cm",
  "neck_cm",
  "shoulders_cm",
  "chest_cm",
  "underbust_cm",
  "left_upper_arm_cm",
  "right_upper_arm_cm",
  "left_forearm_cm",
  "right_forearm_cm",
  "left_wrist_cm",
  "right_wrist_cm",
  "left_thigh_cm",
  "right_thigh_cm",
  "left_calf_cm",
  "right_calf_cm",
  "left_ankle_cm",
  "right_ankle_cm",
] as const;
/** The terminal app has the same names, in the same order. */
export const AMOUNTS = ["weight_kg", ...FOOD, ...LENGTHS] as const;
export type Amount = (typeof AMOUNTS)[number];

/** Each of these has a left and a right. */
export const PARTS = [
  "upper_arm",
  "forearm",
  "wrist",
  "thigh",
  "calf",
  "ankle",
] as const;
export type Part = (typeof PARTS)[number];
export type Side = "left" | "right";

export const METHODS = ["dexa", "eye", "scale"] as const;
/** Where a body fat reading came from. A day can have one from each. */
export interface Source {
  /** "eye" is their own estimate. */
  method: (typeof METHODS)[number];
  /** Which scale, and its mode. It can be empty. */
  device: string;
}
/** A percentage. They're the same unless it's a range. */
export interface Span {
  low: number;
  high: number;
}
export interface BodyFat extends Source, Span {}

/**
 * Always metric, whichever units they use. Weight and calories are null if they weren't
 * logged. Anything else that wasn't isn't there, which keeps backups small.
 */
export interface Logged
  extends Partial<Record<Exclude<Amount, "weight_kg" | "kcal">, number>> {
  weight_kg: number | null;
  kcal: number | null;
  /** In order of source, so that the same readings are always the same text. */
  body_fat?: readonly BodyFat[];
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

export type Days = ReadonlyMap<Day, Logged>;
/** What to change on a day. An amount that's null is taken out. */
export interface Change extends Partial<Record<Amount, number | null>> {
  /** Each is added, or replaces what's there from the same source. */
  body_fat?: readonly BodyFat[];
  /** Where the readings to take out came from. */
  without?: readonly Source[];
}
export type Changes = ReadonlyMap<Day, Change>;

export const NOTHING: Logged = { weight_kg: null, kcal: null };
export const isEmpty = (day: Change) =>
  !day.body_fat?.length && AMOUNTS.every((name) => (day[name] ?? null) === null);

export const isSameSource = (one: Source, other: Source) =>
  one.method === other.method && one.device === other.device;
export const isSameSpan = (one: Span, other: Span) =>
  one.low === other.low && one.high === other.high;
const inOrder = (one: Source, other: Source) =>
  one.method < other.method ||
  (one.method === other.method && one.device < other.device)
    ? -1
    : 1;

export function withChange(
  day: Logged | undefined,
  { body_fat = [], without = [], ...amounts }: Change,
): Logged {
  const { body_fat: old = [], ...before } = day ?? NOTHING;
  const { weight_kg = null, kcal = null, ...rest } = { ...before, ...amounts };
  const found = Object.entries(rest).filter(([, value]) => value !== null);
  const all: Logged = { weight_kg, kcal, ...Object.fromEntries(found) };
  const kept = old.filter(
    (fat) => ![...body_fat, ...without].some((other) => isSameSource(fat, other)),
  );
  const readings = [...kept, ...body_fat].sort(inOrder);
  if (readings.length) all.body_fat = readings;
  return all;
}

export function withChanges(days: Days, changes: Changes): Days {
  const all = new Map(days);
  for (const [day, change] of changes) all.set(day, withChange(all.get(day), change));
  return all;
}
