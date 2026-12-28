/** What's in a file that they have to say something about before it can be added. */
import type { Day } from "./days";
import { labelOf } from "./describe";
import { named } from "./files";
import { showCount, showList } from "./numbers";
import {
  type Amount,
  type BodyFat,
  type Days,
  isEmpty,
  isSameSource,
  isSameSpan,
  LENGTHS,
  type Source,
  type Span,
  withChange,
} from "./records";
import type { History } from "./rows";

/**
 * For apps that have both. Trendline's chest is the fullest part, so that's their bust. If
 * they never fill in a bust, their chest is the only one they have, so it stays as it is.
 */
export const BUST_NOTE = "Its Bust is saved as chest, and its Chest as underbust.";

/** What the terminal app saves for one of their own estimates. */
const EYE: Source = { method: "eye", device: "" };

const without = <Value>(all: ReadonlyMap<Day, Value>, gone: Iterable<Day>) => {
  const left = new Map(all);
  for (const day of gone) left.delete(day);
  return left;
};

/** Leaves out what they've answered before, as it's already here. */
export function leaveKnown(history: History, here: Days): History {
  const isHere = (
    [day, span]: [Day, Span],
    fits: (fat: BodyFat) => boolean = () => true,
  ) => here.get(day)?.body_fat?.some((fat) => fits(fat) && isSameSpan(fat, span));
  return {
    ...history,
    unsourced: new Map([...history.unsourced].filter((reading) => !isHere(reading))),
    estimates: new Map(
      [...history.estimates].filter(
        (reading) => !isHere(reading, (fat) => isSameSource(fat, EYE)),
      ),
    ),
    unsided: new Map(
      [...history.unsided].flatMap(([day, logged]) => {
        const left = { ...logged };
        for (const name of LEFT) {
          const sides = [name, onSide(name, "right")];
          if (sides.some((side) => here.get(day)?.[side] === left[name])) {
            delete left[name];
          }
        }
        return isEmpty(left) ? [] : [[day, left]];
      }),
    ),
  };
}

/**
 * Gives a source to the readings up to a day, or leaves them out if it's null. A day can
 * only have one from each source, so it can also be the first day that has one already.
 */
export function giveSource(
  history: History,
  source: Source | null,
  until: Day,
): { history: History } | { clash: Day } {
  const chosen = [...history.unsourced].filter(([day]) => day <= until);
  const days = new Map(history.days);
  const unsourced = without(
    history.unsourced,
    chosen.map(([day]) => day),
  );
  if (!source) {
    const notes = [
      ...history.notes,
      `${showCount(chosen.length, "body fat reading")} ${chosen.length === 1 ? "is" : "are"} left out, as you chose.`,
    ];
    return { history: { ...history, unsourced, notes } };
  }
  for (const [day, span] of chosen) {
    const old = days.get(day);
    const before = old?.body_fat?.find((fat) => isSameSource(fat, source));
    if (before && !isSameSpan(before, span)) return { clash: day };
    days.set(day, withChange(old, { body_fat: [{ ...source, ...span }] }));
  }
  return { history: { ...history, days, unsourced } };
}

/** Adds the estimates they made in MacroFactor, or leaves them out. */
export function giveEstimates(history: History, isWanted: boolean): History {
  const { estimates } = history;
  const left = { ...history, estimates: new Map<Day, Span>() };
  if (!isWanted) {
    const are = estimates.size === 1 ? "is" : "are";
    const what = showCount(estimates.size, "estimate");
    return {
      ...left,
      notes: [...history.notes, `${what} by eye ${are} left out, as you chose.`],
    };
  }
  const days = new Map(history.days);
  for (const [day, span] of estimates) {
    days.set(day, withChange(days.get(day), { body_fat: [{ ...EYE, ...span }] }));
  }
  return { ...left, days };
}

const LEFT = LENGTHS.filter((name) => name.startsWith("left_"));
const onSide = (name: Amount, side: Side) => name.replace("left", side) as Amount;
export type Side = "left" | "right";
/** Every size that needs a side. */
const sizesIn = (unsided: Days) =>
  [...unsided].flatMap(([day, logged]) =>
    LEFT.flatMap((name) => {
      const cm = logged[name] ?? null;
      return cm === null ? [] : [{ day, name, cm }];
    }),
  );

/** Puts every size on one side, or leaves them out if it's null. */
export function giveSide(history: History, side: Side | null): History {
  const days = new Map(history.days);
  const sizes = sizesIn(history.unsided);
  const notes = [...history.notes];
  const say = (many: number, why: string) => {
    if (!many) return;
    const are = many === 1 ? "is" : "are";
    notes.push(`${showCount(many, "size")} ${are} left out, as ${why}.`);
  };
  if (!side) say(sizes.length, "you chose");
  let taken = 0;
  for (const { day, name, cm } of side ? sizes : []) {
    const to = onSide(name, side as Side);
    const old = days.get(day);
    if ((old?.[to] ?? cm) !== cm) taken += 1;
    else days.set(day, withChange(old, { [to]: cm }));
  }
  say(taken, `the file has another for the same side and day`);
  return { ...history, days, unsided: new Map(), notes };
}

/** "2 sizes, from Mon 5 January 2026 to Tue 6 January 2026, for thigh and upper arm". */
export function showSizes(unsided: Days): string {
  const sizes = sizesIn(unsided);
  const parts = LEFT.filter((name) => sizes.some((size) => size.name === name));
  const names = parts.map((name) => labelOf(name).replace("left ", ""));
  return `${showCount(sizes.length, "size")}, ${showWhen(unsided.keys())}, for ${showList(names)}`;
}

/** "from Mon 5 January 2026 to Thu 8 January 2026", or "on" one day. */
export function showWhen(days: Iterable<Day>): string {
  const dates = [...days].sort();
  const [first, last] = [dates[0], dates[dates.length - 1]];
  return first === last
    ? `on ${named(first)}`
    : `from ${named(first)} to ${named(last)}`;
}
/** "3 readings, from Mon 5 January 2026 to Thu 8 January 2026". */
export const showReadings = (readings: ReadonlyMap<Day, Span>, what = "reading") =>
  `${showCount(readings.size, what)}, ${showWhen(readings.keys())}`;
