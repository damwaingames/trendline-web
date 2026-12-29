/** What kind of day each one is, and changing that. Nothing here changes a saved week. */
import { addDays, type Day, daysBetween } from "./days";
import { type Break, type Calendar, type OwnPlan, safeFloor } from "./records";
import { Refused } from "./saving";

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const MONDAY: Day = "1950-01-02";
/** From 0 for Monday. */
const placeOf = (day: Day) => ((daysBetween(MONDAY, day) % 7) + 7) % 7;
export const mondayOf = (day: Day) => addDays(day, -placeOf(day));
export const weekdayOf = (day: Day) => WEEKDAYS[placeOf(day)];

export const usualType = ({ usual_week }: Calendar, day: Day) =>
  usual_week[placeOf(day)];
/** What a date was changed to, or null if it's as usual. */
export const typeOn = ({ changed }: Calendar, day: Day) =>
  changed.find(({ date }) => date === day)?.type ?? null;

/** The type of each day in a week, and what it adds. */
export function daysFrom(
  calendar: Calendar,
  start: Day,
): { date: Day; type: string; extra_kcal: number }[] {
  return Array.from({ length: 7 }, (_, n) => {
    const date = addDays(start, n);
    const type = typeOn(calendar, date) ?? usualType(calendar, date);
    const found = calendar.day_types.find(({ name }) => name === type);
    return { date, type, extra_kcal: found?.extra_kcal ?? 0 };
  });
}

/** Upper and lower case look too alike to be two different types. */
export const isSameName = (one: string, other: string) =>
  one.toLowerCase() === other.toLowerCase();

/** Adds a type, or changes what `old` is. A weekday it takes leaves its other type. */
export function withType(
  calendar: Calendar,
  old: string | null,
  { name, extra_kcal, weekdays }: DayTypeChange,
): Calendar {
  const type = { name, extra_kcal };
  const isIt = (was: string) => was === old || isSameName(was, name);
  const { day_types, usual_week } = calendar;
  // Another tab can have added one with this name, or removed the old one.
  const others = day_types.filter(
    (each) => each.name === old || !isSameName(each.name, name),
  );
  const isThere = others.some((each) => each.name === old);
  return {
    ...calendar,
    day_types: isThere
      ? others.map((each) => (each.name === old ? type : each))
      : [...others, type],
    usual_week: usual_week.map((was, n) => {
      if (weekdays.includes(n)) return name;
      return isIt(was) ? "" : was;
    }),
    changed: calendar.changed.map((day) =>
      isIt(day.type) ? { ...day, type: name } : day,
    ),
  };
}

/** Its weekdays and dates go back to plain days. */
export const withoutType = (calendar: Calendar, name: string): Calendar => ({
  ...calendar,
  day_types: calendar.day_types.filter((type) => type.name !== name),
  usual_week: calendar.usual_week.map((type) => (type === name ? "" : type)),
  changed: calendar.changed.filter(({ type }) => type !== name),
});

/** `type` is null to put it back to what it usually is. */
export function withDate(calendar: Calendar, date: Day, type: string | null): Calendar {
  const others = calendar.changed.filter((day) => day.date !== date);
  // Another tab can have removed the type since.
  const isThere = !type || calendar.day_types.some(({ name }) => name === type);
  if (!isThere) {
    throw new Refused(
      `${type} isn't one of your day types any more, so nothing was saved. Choose again.`,
    );
  }
  return {
    ...calendar,
    changed:
      type === null
        ? others
        : [...others, { date, type }].sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

/** The break that has a day in it, or the next one after that. */
export const breakBy = ({ breaks }: Calendar, day: Day) =>
  breaks.find(({ last }) => last >= day);

export const isBreak = ({ breaks }: Calendar, day: Day) =>
  breaks.some(({ first, last }) => first <= day && day <= last);

/** Full weeks since the last break that's over, or null if there hasn't been one. */
export function weeksSinceBreak({ breaks }: Calendar, day: Day): number | null {
  const rest = breaks.findLast(({ last }) => last < day);
  return rest ? Math.floor(daysBetween(rest.last, day) / 7) : null;
}

/**
 * What they're aiming for on a day, with a safe floor. A break is time at their TDEE,
 * whatever the goal.
 */
export function planOn(calendar: Calendar, plan: OwnPlan, day: Day): OwnPlan {
  const floor_kcal = safeFloor(plan);
  const rest = breakBy(calendar, day);
  return rest && rest.first <= day
    ? { kind: "own", goal: "stay", floor_kcal }
    : { ...plan, floor_kcal };
}

/** How many weeks of losing weight come before the app suggests a break. */
export const BREAK_DUE = 12;
/** It suggests having one before this many. */
export const BREAK_BY = 16;

/** Any other break that this one shares a day with. `old` is the one it replaces. */
export const overlapping = ({ breaks }: Calendar, next: Break, old: Break | null) =>
  breaks.find((other) => other.first !== old?.first && isShared(other, next));

/** Adds a break, or changes `old`. Core refuses any that overlap, so this does too. */
export function withBreak(
  calendar: Calendar,
  next: Break,
  old: Break | null,
  today: Day,
): Calendar {
  if (next.last < next.first) throw new Error("It ends before it starts");
  if (overlapping(calendar, next, old)) {
    throw new Refused(
      "This overlaps another break, so nothing was saved. Change the dates, then save again.",
    );
  }
  const others = calendar.breaks.filter(({ first }) => first !== old?.first);
  // It wasn't one then if they've moved it, so there's no need to ask about that time.
  if (old && !isShared(next, old)) calendar = withoutAsking(calendar, [old]);
  const breaks = [...others, next].sort((a, b) => (a.first < b.first ? -1 : 1));
  // They've had or planned the one that was suggested, so the next can be too. After one
  // from long before, another would be due by now, and it's the one they turned down.
  const is_old = daysBetween(next.last, today) >= 7 * BREAK_DUE;
  return {
    ...calendar,
    breaks,
    turned_down: old || is_old ? calendar.turned_down : null,
  };
}

export const withoutBreak = (calendar: Calendar, rest: Break): Calendar => ({
  ...withoutAsking(calendar, [rest]),
  breaks: calendar.breaks.filter(({ first }) => first !== rest.first),
});

/** Whether they have a day in common. */
export const isShared = (one: Break, other: Break) =>
  one.first <= other.last && other.first <= one.last;
export const isSame = (one: Break, other: Break) =>
  one.first === other.first && one.last === other.last;

/** Adds times that weren't breaks, so that it never asks about them. */
export function withoutAsking(calendar: Calendar, times: readonly Break[]): Calendar {
  const old = calendar.not_breaks;
  const added = times.filter((time) => !old.some((each) => isSame(each, time)));
  const not_breaks = [...old, ...added].sort((a, b) => (a.first < b.first ? -1 : 1));
  return { ...calendar, not_breaks };
}

/**
 * Adds breaks they've said yes to, and the times that weren't. A time that they gave other
 * dates for is in both, as it may not share any days with the break.
 */
export const withAnswers = (
  calendar: Calendar,
  yes: readonly Break[],
  no: readonly Break[],
  today: Day,
): Calendar =>
  withoutAsking(
    yes.reduce((all, rest) => withBreak(all, rest, null, today), calendar),
    no,
  );

/** Whether it can ask if a time was a break: it's not one already, and they've not said no. */
export const canAsk = ({ breaks, not_breaks }: Calendar, time: Break) =>
  ![...breaks, ...not_breaks].some((each) => isShared(each, time));

export interface DayTypeChange {
  name: string;
  extra_kcal: number;
  /** From 0 for Monday. */
  weekdays: readonly number[];
}
