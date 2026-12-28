/** What to call the things people log. */

import { showCount, showGrams, showLength, showSpan } from "./numbers";
import {
  type Amount,
  type Change,
  FOOD,
  LENGTHS,
  type Logged,
  NUTRIENTS,
  type Source,
  type Units,
} from "./records";

const NAMES: Partial<Record<Amount, string>> = {
  weight_kg: "weight",
  kcal: "calories",
};
/** "protein" or "left upper arm". */
export const labelOf = (name: Amount) =>
  NAMES[name] ?? name.replace(/_(g|cm)$/, "").replaceAll("_", " ");
export const inTitle = (text: string) => text[0].toUpperCase() + text.slice(1);

const SOURCES = { dexa: "DEXA", eye: "your estimate", scale: "scale" };
export const showSource = ({ method, device }: Source) =>
  device ? `${SOURCES[method]}, ${device}` : SOURCES[method];

const has = (names: readonly Amount[]) => (day: Change) =>
  names.some((name) => (day[name] ?? null) !== null);
const KINDS: [string, (day: Change) => boolean][] = [
  ["weights", has(["weight_kg"])],
  ["calories", has(["kcal"])],
  ["macros", has(["protein_g", "fat_g", "carbs_g"])],
  ["fibre", has(["fibre_g"])],
  ["body fat", ({ body_fat }) => Boolean(body_fat?.length)],
  ["measurements", has(LENGTHS)],
];
/** Everything that at least one of these has. */
export const kindsIn = (days: Iterable<Change>): string[] => {
  const all = [...days];
  return KINDS.filter(([, isIn]) => all.some(isIn)).map(([kind]) => kind);
};

const amountsIn = (
  day: Logged,
  names: readonly Amount[],
  show: (value: number) => string,
) =>
  names.flatMap((name) => {
    const value = day[name] ?? null;
    return value === null ? [] : [{ name: labelOf(name), value: show(value) }];
  });

const allNull = (names: readonly Amount[]): Change =>
  Object.fromEntries(names.map((name) => [name, null]));

/** What can be removed from a day by itself, as in the terminal app. */
export const partsOf = (day: Logged): { name: string; change: Change }[] => [
  ...(has(["weight_kg"])(day) ? [{ name: "weight", change: { weight_kg: null } }] : []),
  ...(has(FOOD)(day)
    ? [{ name: has(NUTRIENTS)(day) ? "food" : "calories", change: allNull(FOOD) }]
    : []),
  ...(day.body_fat ?? []).map((fat) => ({
    name: `body fat (${showSource(fat)})`,
    change: { without: [fat] },
  })),
  ...(has(LENGTHS)(day) ? [{ name: "measurements", change: allNull(LENGTHS) }] : []),
];

/** Everything on a day apart from its weight and calories. */
export const detailsOf = (
  day: Logged,
  { length_unit }: Units,
): { name: string; value: string }[] => [
  ...amountsIn(day, NUTRIENTS, (grams) => showGrams(grams, 1)),
  ...(day.body_fat ?? []).map((fat) => ({
    name: `body fat (${showSource(fat)})`,
    value: showSpan(fat),
  })),
  ...amountsIn(day, LENGTHS, (cm) => showLength(cm, length_unit)),
];

/** The same in a few words, for a list of days. */
export function summaryOf(day: Logged): string[] {
  const parts: string[] = [];
  const nutrients = amountsIn(day, NUTRIENTS, showGrams);
  if (nutrients.length) {
    parts.push(nutrients.map(({ name, value }) => `${value} ${name}`).join(", "));
  }
  if (day.body_fat?.length) {
    parts.push(`${day.body_fat.map(showSpan).join(", ")} body fat`);
  }
  const lengths = LENGTHS.filter((name) => day[name] !== undefined).length;
  if (lengths) parts.push(showCount(lengths, "measurement"));
  return parts;
}
