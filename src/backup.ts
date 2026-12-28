/** Backup files: making them, and checking everything in one before it's restored. */
import { addDays, type Day, FIRST_DAY, isDay } from "./days";
import { named, Problem, quoted, readFile } from "./files";
import {
  amountLimit,
  isAmount,
  isKcal,
  isRate,
  isSpan,
  kcalLimit,
  LOWEST_FLOOR,
  RATE_LIMIT,
  SPAN_LIMIT,
} from "./numbers";
import {
  type Aim,
  AMOUNTS,
  type Amount,
  type BodyFat,
  isEmpty,
  isSameSource,
  type Limit,
  type Logged,
  METHODS,
  type Records,
  type Settings,
  type Week,
  withChange,
} from "./records";

/**
 * The version of the file, not of the app. If it has to change, add 1 and keep reading
 * the older ones, as people will still have them. In 2, a day can have part of a calorie.
 * In 3, it can also have macros, fibre, body fat and measurements, if they were logged.
 * In 4, settings have a unit for measurements. They were only shown in cm before that.
 */
const FORMAT = 4;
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

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Checks it has these fields, and no others apart from the optional ones, so nothing is
 * dropped without saying so.
 */
function fields(
  value: unknown,
  what: string,
  names: string[],
  optional: readonly string[] = [],
): Fields {
  if (!isObject(value)) throw new Problem(`${what} can't be read.`);
  const missing = names.find((name) => !Object.hasOwn(value, name));
  if (missing) throw new Problem(`${what} has no "${missing}".`);
  const extra = Object.keys(value).find(
    (name) => !names.includes(name) && !optional.includes(name),
  );
  if (extra !== undefined) {
    throw new Problem(`${what} has something this app doesn't know: ${quoted(extra)}.`);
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

function readSettings(value: unknown, format: number): Settings {
  const what = "Settings";
  const names = ["unit", "guess_kcal", "plan"];
  const found = fields(value, what, format < 4 ? names : ["length_unit", ...names]);
  const { unit, length_unit = "cm", guess_kcal, plan } = found;
  if (
    (unit !== "kg" && unit !== "lb") ||
    (length_unit !== "cm" && length_unit !== "in")
  ) {
    throw new Problem(`${what} has a unit this app doesn't know.`);
  }
  const guess =
    guess_kcal === null ? null : kcal(guess_kcal, `${what}: what you burn a day`, 1);
  const common = { unit, length_unit, guess_kcal: guess } as const;
  if (isObject(plan) && plan.kind === "supervised") {
    const target = kcal(
      fields(plan, what, ["kind", "kcal"]).kcal,
      `${what}: your care team's target`,
      1,
    );
    return { ...common, plan: { kind: "supervised", kcal: target } };
  }
  const aim = readAim(plan, what);
  const own = fields(plan, what, without(["kind", "goal", "floor_kcal"], aim));
  if (own.kind !== "own") {
    throw new Problem(`${what} has a plan this app doesn't know.`);
  }
  const floor_kcal = kcal(own.floor_kcal, `${what}: the calorie floor`, LOWEST_FLOOR);
  return { ...common, plan: { kind: "own", ...aim, floor_kcal } };
}

function readBodyFat(value: unknown, what: string): BodyFat {
  const found = fields(value, what, ["method", "device", "low", "high"]);
  const method = METHODS.find((method) => method === found.method);
  if (!method) {
    throw new Problem(`${what} has body fat from a method this app doesn't know.`);
  }
  const { device } = found;
  if (typeof device !== "string") {
    throw new Problem(`${what} has a scale's name that can't be read.`);
  }
  const end = (value: unknown) =>
    number(value, `${what}: body fat`, (end) => end > 0 && end < 100, SPAN_LIMIT);
  const fat = { method, device, low: end(found.low), high: end(found.high) };
  if (!isSpan(fat)) throw new Problem(`${what}: body fat can't be used. ${SPAN_LIMIT}`);
  return fat;
}

const ALWAYS = ["weight_kg", "kcal"] as const;
const SOMETIMES = AMOUNTS.filter((name) => name !== "weight_kg" && name !== "kcal");

function readDay(value: unknown, what: string): [Day, Logged] {
  const found = fields(value, what, ["date", ...ALWAYS], [...SOMETIMES, "body_fat"]);
  const day = date(found.date, what);
  const amount = (name: Amount) =>
    number(
      found[name],
      named(day),
      (value) => isAmount(name, value),
      amountLimit(name),
    );
  const logged: Partial<Logged> = {};
  for (const name of ALWAYS) logged[name] = found[name] === null ? null : amount(name);
  for (const name of SOMETIMES) {
    if (Object.hasOwn(found, name)) logged[name] = amount(name);
  }
  if (Object.hasOwn(found, "body_fat")) {
    const readings = list(found.body_fat, `${named(day)}: body fat`).map((fat) =>
      readBodyFat(fat, named(day)),
    );
    if (
      readings.some((fat, n) =>
        readings.slice(0, n).some((other) => isSameSource(fat, other)),
      )
    ) {
      throw new Problem(
        `${named(day)} has two body fat readings from the same source.`,
      );
    }
    logged.body_fat = readings;
  }
  if (isEmpty(logged)) throw new Problem(`${named(day)} has nothing logged.`);
  return [day, withChange(undefined, logged)];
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

function check(text: string): Backup {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Problem("It isn't a trendline backup, or it's damaged.");
  }
  if (!isObject(file) || file.app !== "trendline" || !Number.isInteger(file.format)) {
    throw new Problem("It isn't a trendline backup.");
  }
  // This goes first, as a newer one can have anything else in it.
  if (Number(file.format) > FORMAT) {
    throw new Problem(
      "It's from a newer version of the app. Close the app and open it again to update it, then try again.",
    );
  }
  if (Number(file.format) < 1) throw new Problem("It isn't a trendline backup.");
  const names = ["app", "format", "made", "settings", "days", "weeks"];
  const found = fields(file, "The file", names);
  const made = date(found.made, "The file");
  const settings = readSettings(found.settings, Number(file.format));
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

/** Everything in a file, or what's wrong with it. */
export const readBackup = (file: File) => readFile(file, "backup", check);
