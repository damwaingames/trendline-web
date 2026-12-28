/**
 * A calendar date where the person is, such as "2026-01-31". It isn't a moment in time,
 * so it stays the same when the clocks change or they travel. They sort as text.
 */
export type Day = string;

export const FIRST_DAY: Day = "1950-01-01";
/**
 * People can plan ahead, and a day can be saved while a device has the wrong date. This
 * only stops there being millions of days.
 */
export const LAST_DAY: Day = "2099-12-31";
/** How far after today a saved day can be, as people can fly west over the date line. */
export const MOST_AHEAD = 2;
const MS = 24 * 60 * 60 * 1000;

export function dayOf(moment: Date): Day {
  const year = String(moment.getFullYear()).padStart(4, "0");
  const month = String(moment.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-${String(moment.getDate()).padStart(2, "0")}`;
}

export const today = () => dayOf(new Date());

/** Whether it's a date that exists, written the way they're saved. */
export function isDay(value: unknown): value is Day {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const moment = Date.parse(value);
  // Some browsers read 30 February as 2 March.
  return !Number.isNaN(moment) && new Date(moment).toISOString().startsWith(value);
}

// Every day in UTC is 24 hours long, so these can't be an hour out.
export const daysBetween = (first: Day, last: Day) =>
  (Date.parse(last) - Date.parse(first)) / MS;
export const addDays = (day: Day, count: number): Day =>
  new Date(Date.parse(day) + count * MS).toISOString().slice(0, 10);

/** The same day some months before, or that month's last day if it's shorter. */
export function monthsBefore(day: Day, count: number): Day {
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - count, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - count, Math.min(date, last)))
    .toISOString()
    .slice(0, 10);
}

const MOST_MISSED = 366;
/** These and the days between them, newest first. A gap of over a year stays a gap. */
export function withMissed(days: Iterable<Day>): Day[] {
  const all: Day[] = [];
  for (const day of [...days].sort().reverse()) {
    const later = all.at(-1);
    const gap = later ? daysBetween(day, later) : 1;
    if (later && gap <= MOST_MISSED) {
      for (let n = 1; n < gap; n++) all.push(addDays(later, -n));
    }
    if (gap > 0) all.push(day);
  }
  return all;
}

const formatFor = (year?: "numeric") =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year,
    timeZone: "UTC",
  });
// Making one is slow, and a table can have thousands of dates.
const [short, long] = [formatFor(), formatFor("numeric")];

/** "Tue 22 December", with the year if it isn't this one. */
export function showDay(day: Day, now: Day): string {
  const format = day.slice(0, 4) === now.slice(0, 4) ? short : long;
  // Some browsers put a comma after the weekday, but only with a year.
  return format.format(Date.parse(day)).replace(",", "");
}
