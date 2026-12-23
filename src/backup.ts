/** Backup files: making them, and checking everything in one before it's restored. */
import { addDays, type Day, FIRST_DAY, isDay, showDay } from "./days";
import {
  isKcal,
  isRate,
  isWeight,
  kcalLimit,
  LOWEST_FLOOR,
  RATE_LIMIT,
  weightLimit,
} from "./numbers";
import {
  type Aim,
  isEmpty,
  type Limit,
  type Logged,
  type Records,
  type Settings,
  type Week,
} from "./records";

/**
 * The version of the file, not of the app. If it has to change, add 1 and keep reading
 * the older ones, as people will still have them.
 */
const FORMAT = 1;
/** Logging every day since 1950 takes about a third of this. */
const MOST_MB = 10;
/** The most trendline-core takes for a target. */
const MOST_TARGET = 1_000_000_000;
/**
 * They can be after today, as what's logged while a device has the wrong date is saved
 * with it. This only stops a file from asking for millions of days.
 */
const LAST_DAY: Day = "2099-12-31";

export interface Backup {
  made: Day;
  records: Records;
}

export function makeBackup({ settings, days, weeks }: Records, made: Day): File {
  const file = {
    app: "trendline",
    format: FORMAT,
    made,
    settings,
    days: [...days].map(([date, logged]) => ({ date, ...logged })),
    weeks,
  };
  // Nothing about them is in the name, as it can be seen in places the file can't.
  return new File([JSON.stringify(file)], `trendline-backup-${made}.json`, {
    type: "application/json",
  });
}

class Problem extends Error {}
type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** With the year, as it can be any. */
const named = (day: Day) => showDay(day, "");

/** Checks it has these fields and no others, so nothing is dropped without saying so. */
function fields(value: unknown, what: string, names: string[]): Fields {
  if (!isObject(value)) throw new Problem(`${what} can't be read.`);
  const missing = names.find((name) => !Object.hasOwn(value, name));
  if (missing) throw new Problem(`${what} has no "${missing}".`);
  const extra = Object.keys(value).find((name) => !names.includes(name));
  if (extra !== undefined) {
    const short = extra.length > 40 ? `${extra.slice(0, 40)}…` : extra;
    throw new Problem(`${what} has something this app doesn't know: "${short}".`);
  }
  return value;
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Problem(`${what} can't be read.`);
  return value;
}

function date(value: unknown, what: string): Day {
  if (!isDay(value)) throw new Problem(`${what} has a date that doesn't exist.`);
  if (value < FIRST_DAY || value > LAST_DAY) {
    throw new Problem(
      `${what} has the date ${named(value)}. Dates have to be from 1950 to 2099.`,
    );
  }
  return value;
}

function number(
  value: unknown,
  what: string,
  fits: (value: number) => boolean,
  limit: string,
): number {
  if (typeof value !== "number") throw new Problem(`${what} isn't a number.`);
  if (!fits(value)) throw new Problem(`${what} can't be used. ${limit}`);
  return value;
}
function kcal(value: unknown, what: string, least: number, most?: number): number {
  if (typeof value === "number" && !Number.isInteger(value)) {
    throw new Problem(`${what} isn't a whole number.`);
  }
  return number(
    value,
    what,
    (kcal) => isKcal(kcal, least, most),
    kcalLimit(least, most),
  );
}

const without = (names: string[], aim: Aim) =>
  aim.goal === "stay" ? names : ["rate", ...names];

function readAim(value: unknown, what: string): Aim {
  const { goal, rate } = isObject(value) ? value : {};
  if (goal === "stay") return { goal };
  if (goal !== "lose" && goal !== "gain") {
    throw new Problem(`${what} has a goal this app doesn't know.`);
  }
  return { goal, rate: number(rate, `${what}: the rate`, isRate, RATE_LIMIT) };
}

function readSettings(value: unknown): Settings {
  const what = "Settings";
  const { unit, guess_kcal, plan } = fields(value, what, [
    "unit",
    "guess_kcal",
    "plan",
  ]);
  if (unit !== "kg" && unit !== "lb") {
    throw new Problem(`${what} has a unit this app doesn't know.`);
  }
  const guess =
    guess_kcal === null ? null : kcal(guess_kcal, `${what}: what you burn a day`, 1);
  const common = { unit, guess_kcal: guess } as const;
  if (isObject(plan) && plan.kind === "supervised") {
    const found = fields(plan, what, ["kind", "kcal"]);
    const target = kcal(found.kcal, `${what}: your care team's target`, 1);
    return { ...common, plan: { kind: "supervised", kcal: target } };
  }
  const aim = readAim(plan, what);
  const found = fields(plan, what, without(["kind", "goal", "floor_kcal"], aim));
  if (found.kind !== "own") {
    throw new Problem(`${what} has a plan this app doesn't know.`);
  }
  const floor_kcal = kcal(found.floor_kcal, `${what}: the calorie floor`, LOWEST_FLOOR);
  return { ...common, plan: { kind: "own", ...aim, floor_kcal } };
}

function readDay(value: unknown, what: string): [Day, Logged] {
  const found = fields(value, what, ["date", "weight_kg", "kcal"]);
  const day = date(found.date, what);
  const logged = {
    weight_kg:
      found.weight_kg === null
        ? null
        : number(found.weight_kg, named(day), isWeight, weightLimit("kg")),
    kcal: found.kcal === null ? null : kcal(found.kcal, named(day), 0),
  };
  if (isEmpty(logged)) throw new Problem(`${named(day)} has nothing logged.`);
  return [day, logged];
}

const LIMITS: readonly unknown[] = [null, "cap", "results", "too fast", "floor"];
const isLimit = (value: unknown): value is Limit | null => LIMITS.includes(value);

function readWeek(value: unknown, position: string): Week {
  const aim = readAim(value, position);
  const names = [
    "goal",
    "start",
    "since",
    "kcal",
    "days",
    "floor_kcal",
    "limit",
    "without_kcal",
    "change_kg",
  ];
  const found = fields(value, position, without(names, aim));
  const start = date(found.start, position);
  const what = `The week from ${named(start)}`;
  const since = date(found.since, what);
  // It can be long before, if their device's date was ahead and they've corrected it.
  if (since > addDays(start, 6)) {
    throw new Problem(`${what} was given after it ended.`);
  }
  const target = (value: unknown) => kcal(value, what, LOWEST_FLOOR, MOST_TARGET);
  const days = list(found.days, what).map(target);
  if (days.length !== 7) throw new Problem(`${what} doesn't have seven days.`);
  if (!isLimit(found.limit)) {
    throw new Problem(`${what} was set by a rule this app doesn't know.`);
  }
  return {
    ...aim,
    start,
    since,
    kcal: target(found.kcal),
    days,
    floor_kcal: kcal(found.floor_kcal, `${what}: the calorie floor`, LOWEST_FLOOR),
    limit: found.limit,
    // This one can be below any floor, as it's what the floor replaced.
    without_kcal: kcal(found.without_kcal, what, -MOST_TARGET, MOST_TARGET),
    // It's only ever shown, so it can be any size.
    change_kg: number(
      found.change_kg,
      `${what}: the change expected`,
      Number.isFinite,
      "It's too big.",
    ),
  };
}

/** A map in date order, refusing any date that's there twice. */
function byDate<Item>(items: [Day, Item][], twice: (day: Day) => string) {
  const found = new Map<Day, Item>();
  for (const [day, item] of items.sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (found.has(day)) throw new Problem(twice(day));
    found.set(day, item);
  }
  return found;
}

function check(file: unknown): Backup {
  if (!isObject(file) || file.app !== "trendline" || !Number.isInteger(file.format)) {
    throw new Problem("It isn't a trendline backup.");
  }
  // This goes first, as a newer one can have anything else in it.
  if (Number(file.format) > FORMAT) {
    throw new Problem(
      "It's from a newer version of the app. Close the app and open it again to update it, then try again.",
    );
  }
  if (file.format !== FORMAT) throw new Problem("It isn't a trendline backup.");
  const names = ["app", "format", "made", "settings", "days", "weeks"];
  const found = fields(file, "The file", names);
  const made = date(found.made, "The file");
  const settings = readSettings(found.settings);
  const days = byDate(
    list(found.days, "The list of days").map((day, n) =>
      readDay(day, `Day ${n + 1} in the file`),
    ),
    (day) => `${named(day)} is there twice.`,
  );
  const weeks = byDate(
    list(found.weeks, "The list of weekly targets").map((value, n) => {
      const week = readWeek(value, `Weekly target ${n + 1} in the file`);
      return [week.start, week];
    }),
    (day) => `The week from ${named(day)} is there twice.`,
  );
  return { made, records: { settings, days, weeks: [...weeks.values()] } };
}

/** Everything in a file, or what's wrong with it. The file could be from anyone. */
export async function readBackup(
  file: File,
): Promise<{ backup: Backup } | { problem: string }> {
  if (file.size > MOST_MB * 1_000_000) {
    return {
      problem: `It's over ${MOST_MB} MB, which is too big to be a trendline backup.`,
    };
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { problem: "This device couldn't open it." };
  }
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch {
    return { problem: "It isn't a trendline backup, or it's damaged." };
  }
  try {
    return { backup: check(found) };
  } catch (error) {
    if (error instanceof Problem) return { problem: error.message };
    throw error;
  }
}
