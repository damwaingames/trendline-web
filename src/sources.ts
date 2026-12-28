/** What's in a file that they have to say something about before it can be added. */
import type { Day } from "./days";
import { named } from "./files";
import { showCount, showList } from "./numbers";
import {
  type BodyFat,
  type Days,
  isSameSource,
  isSameSpan,
  PARTS,
  type Side,
  type Source,
  type Span,
  withChange,
} from "./records";
import type { History, LeftOut, Unsided } from "./rows";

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
    unsided: history.unsided.filter(({ day, part, cm }) => {
      const old = here.get(day);
      return old?.[`left_${part}_cm`] !== cm && old?.[`right_${part}_cm`] !== cm;
    }),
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
    const leftOut = countLeftOut(
      history.leftOut,
      "body fat reading",
      chosen.length,
      "you chose",
    );
    return { history: { ...history, unsourced, leftOut } };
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
    const what = "body fat estimate";
    return {
      ...left,
      leftOut: countLeftOut(history.leftOut, what, estimates.size, "you chose"),
    };
  }
  const days = new Map(history.days);
  for (const [day, span] of estimates) {
    days.set(day, withChange(days.get(day), { body_fat: [{ ...EYE, ...span }] }));
  }
  return { ...left, days };
}

/** Puts every size on one side, or leaves them out if it's null. */
export function giveSide(history: History, side: Side | null): History {
  const { unsided } = history;
  const left = { ...history, unsided: [] };
  if (!side) {
    const leftOut = countLeftOut(history.leftOut, "size", unsided.length, "you chose");
    return { ...left, leftOut };
  }
  const days = new Map(history.days);
  let { leftOut } = history;
  for (const { day, part, cm } of unsided) {
    const name = `${side}_${part}_cm` as const;
    const old = days.get(day);
    if ((old?.[name] ?? cm) === cm) days.set(day, withChange(old, { [name]: cm }));
    else {
      const why = "the file has another for the same side and day";
      leftOut = countLeftOut(leftOut, "size", 1, why);
    }
  }
  return { ...left, days, leftOut };
}

/** Adds to the count, if some have been left out for the same reason. */
export function countLeftOut(
  leftOut: readonly LeftOut[],
  what: string,
  many: number,
  why: string,
): LeftOut[] {
  const isSame = (one: LeftOut) => one.what === what && one.why === why;
  const before = leftOut.find(isSame)?.many ?? 0;
  return [...leftOut.filter((one) => !isSame(one)), { what, many: before + many, why }];
}

/** Everything in the file that isn't added, and why. */
export const leftOutOf = ({ foodLeftOut, leftOut }: History): string[] => [
  ...foodLeftOut,
  ...leftOut.map(
    ({ what, many, why }) =>
      `${showCount(many, what)} ${many === 1 ? "is" : "are"} left out, as ${why}.`,
  ),
];

/** What they might not expect. */
export const notesOn = (history: History): string[] => [
  ...leftOutOf(history),
  ...(history.hasBust
    ? ["Its Bust is saved as chest, and its Chest as underbust."]
    : []),
];

/** "2 sizes, from Mon 5 January 2026 to Tue 6 January 2026, for upper arm and thigh". */
export function showSizes(unsided: readonly Unsided[]): string {
  const parts = PARTS.filter((part) => unsided.some((size) => size.part === part));
  const names = parts.map((part) => part.replace("_", " "));
  return `${showCount(unsided.length, "size")}, ${showWhen(unsided.map(({ day }) => day))}, for ${showList(names)}`;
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
