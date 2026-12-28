/** The boxes for logging a day: what each one shows, and reading what's typed in them. */
import type { Day } from "./days";
import {
  isSpan,
  type Read,
  readAmount,
  readPercent,
  SPAN_LIMIT,
  sizeOf,
  typedAmount,
  typedDecimal,
} from "./numbers";
import {
  AMOUNTS,
  type Amount,
  type BodyFat,
  type Change,
  type Changes,
  type Days,
  FOOD,
  isSameSource,
  type Source,
  type Units,
} from "./records";

/** One end of a body fat reading. They're the same unless it's a range. */
type End = "low" | "high";
type FatBox = `${End} ${Source["method"]} ${string}`;
/** A scale that hasn't got a box of its own yet, and what it said. */
export const NEW_SCALE = "new scale";
export const NEW_READING = "new reading";
export type Box = Amount | FatBox | typeof NEW_SCALE | typeof NEW_READING;

export const fatBox = (end: End, { method, device }: Source): FatBox =>
  `${end} ${method} ${device}`;
export const isAmountBox = (box: Box): box is Amount =>
  (AMOUNTS as readonly string[]).includes(box);
/** Whether it's for the day they ate, not the day they weighed themselves. */
const isFoodBox = (box: Box) => (FOOD as readonly string[]).includes(box);

/** Every box for what this takes out. */
export const boxesFor = ({ without = [], ...amounts }: Change): Box[] => [
  ...(Object.keys(amounts) as Box[]),
  ...without.flatMap((source) => [fatBox("low", source), fatBox("high", source)]),
];

/** What's typed in a box. */
export interface Draft {
  text: string;
  /** What it stands for, if the app wrote it because they changed units. */
  exact?: number;
  /** Where a body fat reading came from. */
  source?: Source;
}
export type Typed = Partial<Record<Box, Draft>>;
export const boxesIn = (typed: Typed) => Object.keys(typed) as Box[];

/** So that what they've typed is still the same weight or length, down to every decimal. */
export function changeUnits(typed: Typed, from: Units, to: Units) {
  for (const box of boxesIn(typed)) {
    if (!isAmountBox(box) || sizeOf(box, from) === sizeOf(box, to)) continue;
    const { text = "", exact } = typed[box] ?? {};
    const read =
      exact === undefined ? readAmount(box, text.trim(), from) : { value: exact };
    if ("problem" in read) continue;
    typed[box] = { text: typedAmount(box, read.value, to), exact: read.value };
  }
}

/** What the boxes are about. */
export interface Sheet {
  weightOn: Day;
  kcalOn: Day;
  days: Days;
  units: Units;
}

const amountIn = ({ weightOn, kcalOn, days }: Sheet, name: Amount): number | null =>
  days.get(isFoodBox(name) ? kcalOn : weightOn)?.[name] ?? null;
const readingsIn = ({ weightOn, days }: Sheet) => days.get(weightOn)?.body_fat ?? [];

/** What a box shows if nothing's typed in it. */
export function savedIn(sheet: Sheet, box: Box): string {
  if (isAmountBox(box)) {
    const value = amountIn(sheet, box);
    return value === null ? "" : typedAmount(box, value, sheet.units);
  }
  for (const fat of readingsIn(sheet)) {
    if (box === fatBox("low", fat)) return typedDecimal(fat.low);
    if (box === fatBox("high", fat) && fat.low !== fat.high) {
      return typedDecimal(fat.high);
    }
  }
  return "";
}
export const textIn = (sheet: Sheet, typed: Typed, box: Box) =>
  typed[box]?.text ?? savedIn(sheet, box);
export function isChanged(sheet: Sheet, typed: Typed, box: Box): boolean {
  const text = typed[box]?.text.trim();
  return text !== undefined && text !== savedIn(sheet, box);
}

/** The names of the scales they've used, most recent first. */
export const scalesIn = (days: Days): string[] => {
  const readings = [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .flatMap(([, { body_fat = [] }]) => body_fat);
  const scales = readings.filter(({ method }) => method === "scale");
  return [...new Set(scales.map(({ device }) => device))];
};

const DEXA: Source = { method: "dexa", device: "" };
const EYE: Source = { method: "eye", device: "" };

/** Everything body fat has a box for: their scale, and any others that this day has. */
export function sourcesIn(sheet: Sheet, typed: Typed): Source[] {
  const usual: Source = { method: "scale", device: scalesIn(sheet.days)[0] ?? "" };
  const known = [usual, ...readingsIn(sheet), DEXA, EYE];
  // What's typed keeps its box, even if another tab has just used a newer scale.
  for (const box of boxesIn(typed)) {
    const source = typed[box]?.source;
    if (source) known.push(source);
  }
  const all = known.filter(
    (one, n) => !known.slice(0, n).some((other) => isSameSource(one, other)),
  );
  const order = ["scale", "dexa", "eye"];
  return all.sort((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
}

/** The name as it was first typed, as phones like to start one with a capital. */
const spelled = (name: string, known: string[]) =>
  known.find((other) => other === name) ??
  known.find((other) => other.toLowerCase() === name.toLowerCase()) ??
  name;

export type Problems = Partial<Record<Box, string>>;

/** Only what's changed, so that saving the rest again doesn't round it. */
export function readBoxes(
  sheet: Sheet,
  typed: Typed,
): { changes: Changes; problems: Problems } {
  const problems: Problems = {};
  const changes = new Map<Day, Change>();
  const change = (day: Day, more: Change) =>
    changes.set(day, { ...changes.get(day), ...more });
  /** What's typed, or null if it's blank or wrong. */
  const readBox = (box: Box, read: (text: string) => Read): number | null => {
    const { text = "", exact } = typed[box] ?? {};
    if (exact !== undefined) return exact;
    if (!text.trim()) return null;
    const result = read(text.trim());
    if ("value" in result) return result.value;
    problems[box] = result.problem;
    return null;
  };
  const isTyped = (box: Box) => isChanged(sheet, typed, box);

  for (const box of boxesIn(typed)) {
    if (!isAmountBox(box) || !isTyped(box)) continue;
    const value = readBox(box, (text) => readAmount(box, text, sheet.units));
    change(isFoodBox(box) ? sheet.kcalOn : sheet.weightOn, { [box]: value });
  }

  const body_fat: BodyFat[] = [];
  const without: Source[] = [];
  const sources = sourcesIn(sheet, typed);
  for (const source of sources) {
    const [lowBox, highBox] = [fatBox("low", source), fatBox("high", source)];
    if (!isTyped(lowBox) && !isTyped(highBox)) continue;
    const old = readingsIn(sheet).find((fat) => isSameSource(fat, source));
    const oldTop = old && old.high !== old.low ? old.high : null;
    const low = isTyped(lowBox) ? readBox(lowBox, readPercent) : (old?.low ?? null);
    const top = isTyped(highBox) ? readBox(highBox, readPercent) : oldTop;
    if (problems[lowBox] || problems[highBox]) continue;
    if (low !== null) {
      const fat = { ...source, low, high: top ?? low };
      if (isSpan(fat)) body_fat.push(fat);
      else problems[highBox] = SPAN_LIMIT;
    } else if (top === null) without.push(source);
    else problems[lowBox] = "Type the lower number of the range here.";
  }
  if (isTyped(NEW_SCALE) || isTyped(NEW_READING)) {
    const name = typed[NEW_SCALE]?.text.trim() ?? "";
    const source: Source = {
      method: "scale",
      device: spelled(name, scalesIn(sheet.days)),
    };
    const low = readBox(NEW_READING, readPercent);
    if (sources.some((other) => isSameSource(source, other))) {
      problems[NEW_SCALE] = name
        ? "This scale has its own box above."
        : "Give it a name, so that it's kept apart.";
    }
    if (low !== null) body_fat.push({ ...source, low, high: low });
    else problems[NEW_READING] ??= "Type what it said, or clear its name.";
  }
  if (body_fat.length) change(sheet.weightOn, { body_fat });
  if (without.length) change(sheet.weightOn, { without });
  return { changes, problems };
}
