/** Backup files: making them, and checking everything in one before it's restored. */
import { isSameName } from "./calendar";
import { addDays, type Day, FIRST_DAY, isDay, LAST_DAY } from "./days";
import { named, Problem, quoted, readFile } from "./files";
import {
  amountLimit,
  isAmount,
  isKcal,
  isRate,
  isSpan,
  isWeight,
  kcalLimit,
  LOWEST_FLOOR,
  RATE_LIMIT,
  SPAN_LIMIT,
  weightLimit,
} from "./numbers";
import {
  type Aim,
  AMOUNTS,
  type Amount,
  type BodyFat,
  CARB_STYLES,
  type Calendar,
  type CarbRule,
  type CarbStyle,
  type Chosen,
  type DayType,
  GARMENTS,
  HOME,
  isEmpty,
  isSameSource,
  type Lean,
  type Limit,
  type Logged,
  type Macros,
  METHODS,
  NO_CALENDAR,
  type Now,
  type Records,
  type Rename,
  type Settings,
  type Sizes,
  type Source,
  type Span,
  SYSTEMS,
  UNTOUCHED,
  USUAL_HOME,
  type Week,
  withChange,
} from "./records";

/**
 * The version of the file, not of the app. If it has to change, add 1 and keep reading
 * the older ones, as people will still have them. In 2, a day can have part of a calorie.
 * In 3, it can also have macros, fibre, body fat and measurements, if they were logged.
 * In 4, settings have a unit for measurements. They were only shown in cm before that.
 * In 5, settings have goals and what macros are worked out with, and a week can have its
 * macros, fibre, and the trend it was given with.
 * In 6, there are day types, dates and breaks, and a week can have its days' types.
 * In 7, settings have a size system for each garment, and there are the scales they've
 * renamed.
 * In 8, there's what they've chosen for the main screen.
 * In 9, there are the times they've said weren't breaks.
 * In 10, settings have how their food labels count carbs, and a week's macros can have what
 * was taken off carbs for fibre.
 */
const FORMAT = 10;
/** The most trendline-core takes for a target. */
const MOST_TARGET = 1_000_000_000;

export interface Backup {
  made: Day;
  records: Records;
}

export function makeBackup(
  { settings, days, weeks, calendar, renamed_scales, home }: Records,
  made: Day,
): File {
  const file = {
    app: "trendline",
    format: FORMAT,
    made,
    settings,
    days: [...days].map(([date, logged]) => ({ date, ...logged })),
    weeks,
    calendar,
    renamed_scales,
    home,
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

const above = (value: unknown, what: string) =>
  number(
    value,
    what,
    (value) => value > 0 && Number.isFinite(value),
    "It has to be above 0.",
  );
const orMore = (value: unknown, what: string) =>
  number(
    value,
    what,
    (value) => value >= 0 && Number.isFinite(value),
    "It has to be 0 or more.",
  );
const finite = (value: unknown, what: string) =>
  number(value, what, Number.isFinite, "It's too big.");
const orNull = <Value>(value: unknown, read: (value: unknown) => Value) =>
  value === null ? null : read(value);

/** Two numbers with the lower one first. */
function span(
  value: unknown,
  what: string,
  read: (value: unknown, what: string) => number,
): Span {
  const found = fields(value, what, ["low", "high"]);
  const { low, high } = { low: read(found.low, what), high: read(found.high, what) };
  if (low > high) throw new Problem(`${what} has its higher number first.`);
  return { low, high };
}
const share = (value: unknown, what: string) =>
  number(
    value,
    what,
    (end) => isSpan({ low: end, high: end }),
    "It has to be above 0% and under 100%.",
  );

function readCarbStyle(value: unknown, what: string): CarbStyle {
  const style = CARB_STYLES.find((style) => style === value);
  if (!style)
    throw new Problem(`${what} have a way to count carbs this app doesn't know.`);
  return style;
}

/** Goals, and what macros are worked out with. Nobody could change these before 5. */
function readExtras(
  { height_cm, goals, macros }: Fields,
  what: string,
  format: number,
): Pick<Settings, "height_cm" | "goals" | "macros"> {
  const goal = fields(goals, `${what}: goals`, ["weight_kg", "bmi", "body_fat"]);
  const names = ["protein", "fat_floor", "fibre_g", "lean_loss", "use_scale"];
  if (format >= 10) names.push("carb_style");
  const macro = fields(macros, `${what}: macros`, names);
  if (typeof macro.use_scale !== "boolean") {
    throw new Problem(`${what}: whether to use the scale can't be read.`);
  }
  return {
    height_cm: orNull(height_cm, (cm) =>
      number(
        cm,
        `${what}: height`,
        (cm) => isAmount("height_cm", cm),
        amountLimit("height_cm"),
      ),
    ),
    goals: {
      weight_kg: orNull(goal.weight_kg, (kg) =>
        number(kg, `${what}: the goal weight`, isWeight, weightLimit("kg")),
      ),
      bmi: orNull(goal.bmi, (bmi) => above(bmi, `${what}: the goal BMI`)),
      body_fat: orNull(goal.body_fat, (fat) =>
        span(fat, `${what}: the goal body fat`, share),
      ),
    },
    macros: {
      protein: span(macro.protein, `${what}: protein`, above),
      fat_floor: orMore(macro.fat_floor, `${what}: the least fat`),
      fibre_g: orNull(macro.fibre_g, (grams) => above(grams, `${what}: fibre`)),
      carb_style:
        format < 10
          ? UNTOUCHED.macros.carb_style
          : readCarbStyle(macro.carb_style, `${what}: macros`),
      lean_loss: span(macro.lean_loss, `${what}: the share that isn't fat`, share),
      use_scale: macro.use_scale,
    },
  };
}

/** A garment has one of its own systems, or null. */
function readSizes(value: unknown, what: string): Sizes {
  const found = fields(value, what, GARMENTS);
  for (const garment of GARMENTS) {
    const systems: readonly unknown[] = [null, ...SYSTEMS[garment]];
    if (!systems.includes(found[garment])) {
      throw new Problem(`${what} have a system this app doesn't know, for ${garment}.`);
    }
  }
  return found as Sizes;
}

function readSettings(value: unknown, format: number): Settings {
  const what = "Settings";
  const names = ["unit", "guess_kcal", "plan"];
  if (format >= 4) names.unshift("length_unit");
  if (format >= 5) names.push("height_cm", "goals", "macros");
  if (format >= 7) names.push("sizes");
  const found = fields(value, what, names);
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
  const extras = {
    ...(format < 5 ? UNTOUCHED : readExtras(found, what, format)),
    sizes: format < 7 ? UNTOUCHED.sizes : readSizes(found.sizes, `${what}: sizes`),
  };
  if (isObject(plan) && plan.kind === "supervised") {
    const target = kcal(
      fields(plan, what, ["kind", "kcal"]).kcal,
      `${what}: your care team's target`,
      1,
    );
    return { ...common, plan: { kind: "supervised", kcal: target }, ...extras };
  }
  const aim = readAim(plan, what);
  const own = fields(plan, what, without(["kind", "goal", "floor_kcal"], aim));
  if (own.kind !== "own") {
    throw new Problem(`${what} has a plan this app doesn't know.`);
  }
  const floor_kcal = kcal(own.floor_kcal, `${what}: the calorie floor`, LOWEST_FLOOR);
  return { ...common, plan: { kind: "own", ...aim, floor_kcal }, ...extras };
}

function readSource(found: Fields, what: string): Source {
  const method = METHODS.find((method) => method === found.method);
  if (!method) {
    throw new Problem(`${what} has body fat from a method this app doesn't know.`);
  }
  const { device } = found;
  if (typeof device !== "string") {
    throw new Problem(`${what} has a scale's name that can't be read.`);
  }
  return { method, device };
}

function readBodyFat(value: unknown, what: string): BodyFat {
  const found = fields(value, what, ["method", "device", "low", "high"]);
  const source = readSource(found, what);
  const end = (value: unknown) =>
    number(value, `${what}: body fat`, (end) => end > 0 && end < 100, SPAN_LIMIT);
  const fat = { ...source, low: end(found.low), high: end(found.high) };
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

function readNow(value: unknown, what: string): Now {
  const found = fields(value, what, ["date", "trend_kg"]);
  return {
    date: date(found.date, what),
    trend_kg: above(found.trend_kg, `${what}: the trend`),
  };
}

function readLean(value: unknown, what: string): Lean {
  const names = ["method", "device", "day", "low_kg", "high_kg"];
  const found = fields(value, what, names);
  return {
    ...readSource(found, what),
    day: date(found.day, what),
    low_kg: finite(found.low_kg, what),
    high_kg: finite(found.high_kg, what),
  };
}

function readCarbRule(value: unknown, what: string): CarbRule {
  const found = fields(value, what, ["style", "fibre_g"]);
  return {
    style: readCarbStyle(found.style, what),
    fibre_g: orNull(found.fibre_g, (grams) => orMore(grams, `${what}: fibre`)),
  };
}

function readMacros(value: unknown, week: string, format: number): Macros {
  const what = `${week}: macros`;
  const names = ["kg", "protein", "fat_floor", "lean"];
  const found = fields(value, what, names, format < 10 ? [] : ["carbs"]);
  const carbs = Object.hasOwn(found, "carbs") && {
    carbs: readCarbRule(found.carbs, what),
  };
  return {
    // Fat-free mass is only an estimate, so it can come out as anything.
    kg: finite(found.kg, what),
    protein: span(found.protein, what, above),
    fat_floor: orMore(found.fat_floor, what),
    lean: orNull(found.lean, (lean) => readLean(lean, what)),
    ...carbs,
  };
}

const IN_WEEKS_SINCE_5 = ["now", "macros", "fibre_g"];
const IN_WEEKS_SINCE_6 = [...IN_WEEKS_SINCE_5, "types"];

function text(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Problem(`${what} can't be read.`);
  return value;
}

/** A type can have been changed or removed since, so these can be any names. */
function readTypes(value: unknown, what: string): string[] {
  const types = list(value, what).map((type) => text(type, what));
  if (types.length !== 7) throw new Problem(`${what} aren't for seven days.`);
  return types;
}

function readWeek(value: unknown, position: string, format: number): Week {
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
  let sometimes = format < 5 ? [] : IN_WEEKS_SINCE_5;
  if (format >= 6) sometimes = IN_WEEKS_SINCE_6;
  const found = fields(value, position, without(names, aim), sometimes);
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
  const types = Object.hasOwn(found, "types") && {
    types: readTypes(found.types, `${what}: day types`),
  };
  const week: Week = {
    ...aim,
    start,
    since,
    kcal: target(found.kcal),
    days,
    ...types,
    floor_kcal: kcal(found.floor_kcal, `${what}: the calorie floor`, LOWEST_FLOOR),
    limit: found.limit,
    // This one can be below any floor, as it's what the floor replaced.
    without_kcal: kcal(found.without_kcal, what, -MOST_TARGET, MOST_TARGET),
    // It's only ever shown, so it can be any size.
    change_kg: finite(found.change_kg, `${what}: the change expected`),
  };
  if (Object.hasOwn(found, "now")) week.now = readNow(found.now, what);
  if (Object.hasOwn(found, "macros")) {
    week.macros = readMacros(found.macros, what, format);
  }
  if (Object.hasOwn(found, "fibre_g")) {
    week.fibre_g = above(found.fibre_g, `${what}: fibre`);
  }
  return week;
}

/** Nothing in it can be set anywhere before 6. The calculations refuse breaks that overlap. */
function readCalendar(value: unknown, format: number): Calendar {
  const what = "The calendar";
  const names = ["day_types", "usual_week", "changed", "breaks", "turned_down"];
  if (format >= 9) names.push("not_breaks");
  const found = fields(value, what, names);
  const day_types: DayType[] = [];
  for (const each of list(found.day_types, "The list of day types")) {
    const type = fields(each, "A day type", ["name", "extra_kcal"]);
    const name = text(type.name, "A day type's name");
    if (!name.trim()) throw new Problem("A day type has no name.");
    if (day_types.some((other) => isSameName(other.name, name))) {
      throw new Problem(`The day type ${quoted(name)} is there twice.`);
    }
    day_types.push({ name, extra_kcal: kcal(type.extra_kcal, quoted(name), 0) });
  }
  const known = (value: unknown) => {
    const type = text(value, "A day's type");
    if (type && !day_types.some(({ name }) => name === type)) {
      throw new Problem(`There's no day type called ${quoted(type)}.`);
    }
    return type;
  };
  const usual_week = list(found.usual_week, "The usual week").map(known);
  if (usual_week.length !== 7) {
    throw new Problem("The usual week doesn't have seven days.");
  }
  const changed = byDate(
    list(found.changed, "The list of changed dates").map((each) => {
      const day = fields(each, "A changed date", ["date", "type"]);
      return [date(day.date, "A changed date"), known(day.type)];
    }),
    (day) => `The changed date ${named(day)} is there twice.`,
  );
  const breaks = byDate(
    list(found.breaks, "The list of breaks").map((each) => {
      const rest = fields(each, "A break", ["first", "last"]);
      return [date(rest.first, "A break"), date(rest.last, "A break")];
    }),
    (day) => `The break from ${named(day)} is there twice.`,
  );
  let before: Day = "";
  for (const [first, last] of breaks) {
    const which = `The break from ${named(first)}`;
    if (last < first) throw new Problem(`${which} ends before it starts.`);
    if (first <= before) throw new Problem(`${which} overlaps another.`);
    before = last;
  }
  const not_breaks =
    format < 9 ? [] : list(found.not_breaks, "The list of times that weren't breaks");
  return {
    day_types,
    usual_week,
    changed: [...changed].map(([date, type]) => ({ date, type })),
    breaks: [...breaks].map(([first, last]) => ({ first, last })),
    turned_down: orNull(found.turned_down, (day) => date(day, what)),
    not_breaks: not_breaks.map((each) => {
      const time = fields(each, "A time that wasn't a break", ["first", "last"]);
      const first = date(time.first, "A time that wasn't a break");
      const last = date(time.last, "A time that wasn't a break");
      if (last < first) {
        throw new Problem(`The time from ${named(first)} ends before it starts.`);
      }
      return { first, last };
    }),
  };
}

function readRenamed(value: unknown): Rename[] {
  return list(value, "The list of renamed scales").map((each) => {
    const what = "A renamed scale";
    const { from, to } = fields(each, what, ["from", "to"]);
    return { from: text(from, what), to: text(to, what) };
  });
}

function readHome(value: unknown): Chosen {
  const what = "What's on the main screen";
  const home = list(value, what).map((name) => {
    const item = HOME.find((item) => item === name);
    if (!item) throw new Problem(`${what} has something this app doesn't know.`);
    return item;
  });
  if (!home.length) throw new Problem(`${what} is empty.`);
  if (new Set(home).size < home.length) {
    throw new Problem(`${what} has something twice.`);
  }
  return home;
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
  const format = Number(file.format);
  const names = ["app", "format", "made", "settings", "days", "weeks"];
  if (format >= 6) names.push("calendar");
  if (format >= 7) names.push("renamed_scales");
  if (format >= 8) names.push("home");
  const found = fields(file, "The file", names);
  const made = date(found.made, "The file");
  const settings = readSettings(found.settings, format);
  const days = byDate(
    list(found.days, "The list of days").map((day, n) =>
      readDay(day, `Day ${n + 1} in the file`),
    ),
    (day) => `${named(day)} is there twice.`,
  );
  const weeks = byDate(
    list(found.weeks, "The list of weekly targets").map((value, n) => {
      const week = readWeek(value, `Weekly target ${n + 1} in the file`, format);
      return [week.start, week];
    }),
    (day) => `The week from ${named(day)} is there twice.`,
  );
  const calendar = format < 6 ? NO_CALENDAR : readCalendar(found.calendar, format);
  const renamed_scales = format < 7 ? [] : readRenamed(found.renamed_scales);
  const home = format < 8 ? USUAL_HOME : readHome(found.home);
  return {
    made,
    records: {
      settings,
      days,
      weeks: [...weeks.values()],
      calendar,
      renamed_scales,
      home,
    },
  };
}

/** Everything in a file, or what's wrong with it. */
export const readBackup = (file: File) => readFile(file, "backup", check);
