import { addDays, type Day, daysBetween, MOST_AHEAD } from "./days";
import { LOWEST_FLOOR } from "./numbers";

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
/** Setup refuses a lower one than this allows, but it could come from anywhere it's saved. */
export const safeFloor = ({ floor_kcal }: { floor_kcal: number }) =>
  Math.max(LOWEST_FLOOR, floor_kcal);

/** A care team gives the target, so there's nothing here to work one out from. */
export interface SupervisedPlan {
  kind: "supervised";
  kcal: number;
}

/** Where they'd like to end up, in as many ways as they like. */
export interface Goals {
  weight_kg: number | null;
  bmi: number | null;
  body_fat: Span | null;
}

/** How food labels and apps count carbs. The terminal app has the same names. */
export const CARB_STYLES = [
  /** Fibre is separate from carbs. */
  "UK/EU",
  /** Carbs include fibre. */
  "US",
] as const;
export type CarbStyle = (typeof CARB_STYLES)[number];

/** What protein, fat, carbs and fibre are worked out with. */
export interface MacroSettings {
  /** Grams a day for each kg of fat-free mass. */
  protein: Span;
  /** The least fat, in the same terms. */
  fat_floor: number;
  /** The least fibre, in grams a day. */
  fibre_g: number | null;
  carb_style: CarbStyle;
  /** The % of any weight lost or gained that's assumed not to be fat. */
  lean_loss: Span;
  /** Whether their scale's body fat counts when there's no DEXA. */
  use_scale: boolean;
}

/** The systems each garment's size can be in. A shirt in inches goes by its collar. */
export const SYSTEMS = {
  dress: ["UK", "US", "DE/NL"],
  bra: ["UK", "EU", "US", "AU/NZ"],
  trousers: ["in", "EU"],
  shirt: ["in", "cm"],
  jacket: ["UK/US", "EU"],
} as const;
export type Garment = keyof typeof SYSTEMS;
export const GARMENTS = Object.keys(SYSTEMS) as Garment[];
/** null for any that they haven't chosen a system for, which is all of them at first. */
export type Sizes = {
  [Each in Garment]: (typeof SYSTEMS)[Each][number] | null;
};

export interface Settings extends Units {
  /** Roughly what they burn a day, if they said. */
  guess_kcal: number | null;
  plan: OwnPlan | SupervisedPlan;
  /** For BMI, a goal BMI, and waist to height. */
  height_cm: number | null;
  goals: Goals;
  macros: MacroSettings;
  sizes: Sizes;
}

/** What these are until someone changes them, the same as in the terminal app. */
export const UNTOUCHED: Pick<Settings, "height_cm" | "goals" | "macros" | "sizes"> = {
  height_cm: null,
  goals: { weight_kg: null, bmi: null, body_fat: null },
  macros: {
    protein: { low: 1.8, high: 1.8 },
    fat_floor: 0.6,
    fibre_g: null,
    carb_style: "UK/EU",
    lean_loss: { low: 15, high: 25 },
    use_scale: true,
  },
  sizes: { dress: null, bra: null, trousers: null, shirt: null, jacket: null },
};

export const FOOD = ["kcal", "protein_g", "fat_g", "carbs_g", "fibre_g"] as const;
export type Food = (typeof FOOD)[number];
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

/** Everything that has a chart. The terminal app has the same names. */
export const CHARTS = [
  "weight",
  "tdee",
  ...FOOD,
  "body_fat",
  ...LENGTHS,
  "waist_to_hip",
  "waist_to_height",
  "bmi",
] as const;
export type ChartName = (typeof CHARTS)[number];

/** Everything that people can have on the main screen. The ones after the charts are only words. */
export const HOME = [...CHARTS, "rate", "changes", "breaks", "unlogged"] as const;
export type HomeItem = (typeof HOME)[number];
/** What they've chosen, from the top. There's always at least one. */
export type Chosen = readonly HomeItem[];
export const USUAL_HOME: Chosen = ["weight"];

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
export type Method = (typeof METHODS)[number];
/** Where a body fat reading came from. A day can have one from each. */
export interface Source {
  /** "eye" is their own estimate. */
  method: Method;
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

/** Every reading of one kind, oldest first. */
export const readingsBy = (days: Days, method: Method) =>
  [...days]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([day, { body_fat = [] }]) =>
      body_fat.filter((fat) => fat.method === method).map((fat) => ({ ...fat, day })),
    );

/** Fat-free mass, and the body fat reading it's from. */
export interface Lean extends Source {
  low_kg: number;
  high_kg: number;
  /** The day of the reading, or the last of the 7 days that a scale's are averaged over. */
  day: Day;
}

/** Their trend weight on the day of their last weigh-in. */
export interface Now {
  date: Day;
  trend_kg: number;
}

/** What a week's macros are worked out from. */
export interface Macros {
  /** What protein and fat are for: halfway along their fat-free mass, or a goal weight. */
  kg: number;
  protein: Span;
  fat_floor: number;
  /** null if it's a goal weight. */
  lean: Lean | null;
  /** Weeks accepted before 1.2.0 don't have it, and left nothing for fibre. */
  carbs?: CarbRule;
}

/** What a week's carbs allow for. With "US", they include fibre, so nothing comes off. */
export interface CarbRule {
  style: CarbStyle;
  /** Grams a day: the average, or their least if it's more. null if too few days have any. */
  fibre_g: number | null;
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
  /** What kind of day each was. Only there if any had a type. */
  types?: string[];
  floor_kcal: number;
  limit: Limit | null;
  /** What it would have been without that limit, but with the others. */
  without_kcal: number;
  /** What they'd gain in a week at that TDEE, or lose if it's negative. */
  change_kg: number;
  /** The trend when it was given. Weeks accepted before 0.9.0 don't have it. */
  now?: Now;
  /** Only there if there was something to work them out from. */
  macros?: Macros;
  /** Only there if they had a target for it. */
  fibre_g?: number;
};

/** A kind of day that gets more calories than a plain one, such as a training day. */
export interface DayType {
  name: string;
  extra_kcal: number;
}

/** Time at their TDEE. It counts both of these days. */
export interface Break {
  first: Day;
  last: Day;
}

/** Everything about which days are different. Types are by name, or "" for a plain day. */
export interface Calendar {
  day_types: readonly DayType[];
  /** Each weekday's type, from Monday. */
  usual_week: readonly string[];
  /** Dates that aren't what they usually would be, in order. */
  changed: readonly { date: Day; type: string }[];
  /** In order. None of them overlap. */
  breaks: readonly Break[];
  /** When they last turned down a suggestion to take one. */
  turned_down: Day | null;
  /** Times it's never to ask about, as they've said they weren't breaks. */
  not_breaks: readonly Break[];
}

export const NO_CALENDAR: Calendar = {
  day_types: [],
  usual_week: ["", "", "", "", "", "", ""],
  changed: [],
  breaks: [],
  turned_down: null,
  not_breaks: [],
};

/**
 * Whether a week could have been given by today. If their device's date was ahead when they
 * accepted one, it starts too late, or was given too late. Before that was noticed here,
 * the app could offer the same week again, so one can also start long after it was given.
 */
export const isPossible = ({ start, since }: Week, today: Day) =>
  since <= addDays(today, MOST_AHEAD) && start <= addDays(since, MOST_AHEAD);

/**
 * Whether saving a week removes another. Any that start during it go, so that it lasts
 * all seven days. So do any that can't have been given yet, or they'd count again once
 * their date comes. That goes by today, as the week can be a past one.
 */
export const isReplacedBy = (old: Week, { start }: Week, today: Day) =>
  (start <= old.start && old.start <= addDays(start, 6)) || !isPossible(old, today);

/** Everything they'd lose without a backup. */
export interface Records {
  settings: Settings;
  days: Days;
  /** Each week they've accepted a target for, oldest first. */
  weeks: readonly Week[];
  calendar: Calendar;
  /** Every time they've renamed a scale, in order. */
  renamed_scales: readonly Rename[];
  home: Chosen;
}

/** A scale's name, and what they changed it to. */
export interface Rename {
  from: string;
  to: string;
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

/** Every day from the first with a weight or calories to the last, logged or not. */
export function everyDay(days: Days): { first: Day; logged: Logged[] } {
  const dates = [...days]
    .filter(([, { weight_kg, kcal }]) => weight_kg !== null || kcal !== null)
    .map(([day]) => day)
    .sort();
  const first = dates[0];
  const count = dates.length && daysBetween(first, dates[dates.length - 1]) + 1;
  const logged = Array.from(
    { length: count },
    (_, n) => days.get(addDays(first, n)) ?? NOTHING,
  );
  return { first, logged };
}
