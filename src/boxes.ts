/** The boxes for logging a day: what each one shows, and reading what's typed in them. */
import { isSameName } from "./calendar";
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
  type Rename,
  type Source,
  type Units,
} from "./records";
import { nameAfter, scalesIn } from "./scales";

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
/** A day they're changing, and what's typed for it that isn't saved. */
export interface Editing {
  on: Day;
  typed: Typed;
}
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

/** So that what they've typed for a scale stays with it when another tab renames it. */
export function renameBoxes(typed: Typed, renames: readonly Rename[]) {
  const moved: Typed = {};
  for (const box of boxesIn(typed)) {
    const draft = typed[box];
    if (draft?.source?.method !== "scale") continue;
    const device = nameAfter(renames, draft.source.device);
    if (device === null || device === draft.source.device) continue;
    const source: Source = { method: "scale", device };
    const end = box === fatBox("high", draft.source) ? "high" : "low";
    moved[fatBox(end, source)] = { ...draft, source };
    delete typed[box];
  }
  Object.assign(typed, moved);
  // They can also have typed its name, as another scale's.
  const name = typed[NEW_SCALE];
  for (const { from, to } of renames) {
    if (name && isSameName(name.text.trim(), from)) name.text = to;
  }
}

/** What the boxes are about. */
export interface Sheet {
  weightOn: Day;
  kcalOn: Day;
  days: Days;
  renamed_scales: readonly Rename[];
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

const DEXA: Source = { method: "dexa", device: "" };
const EYE: Source = { method: "eye", device: "" };

/** Everything body fat has a box for: their scale, and any others that this day has. */
export function sourcesIn(sheet: Sheet, typed: Typed): Source[] {
  const usual: Source = {
    method: "scale",
    device: scalesIn(sheet.days, sheet.renamed_scales)[0] ?? "",
  };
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

/** What's typed in a box, or null if it's blank. */
function readBox(
  typed: Typed,
  box: Box,
  read: (text: string) => Read,
): { value: number | null } | { problem: string } {
  const { text = "", exact } = typed[box] ?? {};
  if (exact !== undefined) return { value: exact };
  return text.trim() ? read(text.trim()) : { value: null };
}

type FatRead = { fat: BodyFat } | { without: Source } | { problems: Problems };

/** A reading that has a box. An end that isn't changed stays as it was. */
function readSource(sheet: Sheet, typed: Typed, source: Source): FatRead {
  const old = readingsIn(sheet).find((fat) => isSameSource(fat, source));
  const oldTop = old && old.high !== old.low ? old.high : null;
  const [lowBox, highBox] = [fatBox("low", source), fatBox("high", source)];
  const end = (box: Box, before: number | null) =>
    isChanged(sheet, typed, box) ? readBox(typed, box, readPercent) : { value: before };
  const low = end(lowBox, old?.low ?? null);
  const top = end(highBox, oldTop);
  if ("problem" in low || "problem" in top) {
    const problems: Problems = {};
    if ("problem" in low) problems[lowBox] = low.problem;
    if ("problem" in top) problems[highBox] = top.problem;
    return { problems };
  }
  if (low.value === null) {
    if (top.value === null) return { without: source };
    return { problems: { [lowBox]: "Type the lower number of the range here." } };
  }
  const fat = { ...source, low: low.value, high: top.value ?? low.value };
  return isSpan(fat) ? { fat } : { problems: { [highBox]: SPAN_LIMIT } };
}

/** A reading from a scale that has no box yet. */
function readNewScale(sheet: Sheet, typed: Typed, sources: Source[]): FatRead {
  const name = typed[NEW_SCALE]?.text.trim() ?? "";
  const source: Source = {
    method: "scale",
    device: spelled(name, scalesIn(sheet.days, sheet.renamed_scales)),
  };
  const problems: Problems = {};
  if (sources.some((other) => isSameSource(source, other))) {
    problems[NEW_SCALE] = name
      ? "This scale has its own box above."
      : "Give it a name, so that it's kept apart.";
  }
  const said = readBox(typed, NEW_READING, readPercent);
  if ("problem" in said) problems[NEW_READING] = said.problem;
  else if (said.value === null) {
    problems[NEW_READING] = "Type what it said, or clear its name.";
  } else if (!problems[NEW_SCALE]) {
    return { fat: { ...source, low: said.value, high: said.value } };
  }
  return { problems };
}

function readBodyFat(sheet: Sheet, typed: Typed) {
  const isTyped = (box: Box) => isChanged(sheet, typed, box);
  const sources = sourcesIn(sheet, typed);
  const read = sources
    .filter(
      (source) => isTyped(fatBox("low", source)) || isTyped(fatBox("high", source)),
    )
    .map((source) => readSource(sheet, typed, source));
  if (isTyped(NEW_SCALE) || isTyped(NEW_READING)) {
    read.push(readNewScale(sheet, typed, sources));
  }
  return {
    body_fat: read.flatMap((one) => ("fat" in one ? [one.fat] : [])),
    without: read.flatMap((one) => ("without" in one ? [one.without] : [])),
    problems: Object.assign(
      {},
      ...read.map((one) => ("problems" in one ? one.problems : {})),
    ) as Problems,
  };
}

/** Only what's changed, so that saving the rest again doesn't round it. */
export function readBoxes(
  sheet: Sheet,
  typed: Typed,
): { changes: Changes; problems: Problems } {
  const { problems, ...fat } = readBodyFat(sheet, typed);
  const changes = new Map<Day, Change>();
  const change = (day: Day, more: Change) =>
    changes.set(day, { ...changes.get(day), ...more });
  for (const box of boxesIn(typed)) {
    if (!isAmountBox(box) || !isChanged(sheet, typed, box)) continue;
    const read = readBox(typed, box, (text) => readAmount(box, text, sheet.units));
    if ("problem" in read) problems[box] = read.problem;
    else change(isFoodBox(box) ? sheet.kcalOn : sheet.weightOn, { [box]: read.value });
  }
  if (fat.body_fat.length || fat.without.length) change(sheet.weightOn, fat);
  return { changes, problems };
}
