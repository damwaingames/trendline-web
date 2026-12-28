/** What kind of day each one is, and changing that. Nothing here changes a saved week. */
import { addDays, type Day, daysBetween } from "./days";
import type { Calendar } from "./records";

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
      return was === old ? "" : was;
    }),
    changed: calendar.changed.map((day) =>
      day.type === old ? { ...day, type: name } : day,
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
  if (!isThere) throw new Error(`There's no ${type}`);
  return {
    ...calendar,
    changed:
      type === null
        ? others
        : [...others, { date, type }].sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

export interface DayTypeChange {
  name: string;
  extra_kcal: number;
  /** From 0 for Monday. */
  weekdays: readonly number[];
}
