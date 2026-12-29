/** What to call the things people log. */

import {
  showCount,
  showGrams,
  showKcal,
  showLength,
  showSpan,
  showWeight,
} from "./numbers";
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

export const SOURCES = { dexa: "DEXA", eye: "your estimate", scale: "scale" };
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

/** Something logged on a day, and what takes it out. */
export interface Part {
  name: string;
  value: string;
  change: Change;
}

const amountsIn = (
  day: Logged,
  names: readonly Amount[],
  show: (value: number) => string,
): Part[] =>
  names.flatMap((name) => {
    const value = day[name] ?? null;
    if (value === null) return [];
    return [{ name: labelOf(name), value: show(value), change: { [name]: null } }];
  });

const readingsIn = ({ body_fat = [] }: Logged): Part[] =>
  body_fat.map((fat) => ({
    name: `body fat (${showSource(fat)})`,
    value: showSpan(fat),
    change: { without: [fat] },
  }));
const lengthsIn = (day: Logged, { length_unit }: Units) =>
  amountsIn(day, LENGTHS, (cm) => showLength(cm, length_unit));
const weightIn = (day: Logged, { unit }: Units) =>
  amountsIn(day, ["weight_kg"], (kg) => showWeight(kg, unit));
const nutrientsIn = (day: Logged) =>
  amountsIn(day, NUTRIENTS, (grams) => showGrams(grams, 1));
const foodIn = (day: Logged) => [
  ...amountsIn(day, ["kcal"], (kcal) => showKcal(kcal)),
  ...nutrientsIn(day),
];

/** Everything on a day apart from its weight and calories. */
export const detailsOf = (day: Logged, units: Units): Part[] => [
  ...nutrientsIn(day),
  ...readingsIn(day),
  ...lengthsIn(day, units),
];
export const everythingOn = (day: Logged, units: Units): Part[] => [
  ...weightIn(day, units),
  ...foodIn(day),
  ...readingsIn(day),
  ...lengthsIn(day, units),
];

const listed = (parts: Part[], show: (part: Part) => string) =>
  parts.map(show).join(", ");
const allNull = (names: readonly Amount[]): Change =>
  Object.fromEntries(names.map((name) => [name, null]));

/** What can be removed from a day by itself, as in the terminal app. */
export function partsOf(day: Logged, units: Units): Part[] {
  const [weight, food, lengths] = [
    weightIn(day, units),
    foodIn(day),
    lengthsIn(day, units),
  ];
  return [
    ...weight,
    ...(food.length
      ? [
          {
            name: has(NUTRIENTS)(day) ? "food" : "calories",
            value: listed(food, ({ name, value }) =>
              name === "calories" ? value : `${value} ${name}`,
            ),
            change: allNull(FOOD),
          },
        ]
      : []),
    ...readingsIn(day),
    ...(lengths.length
      ? [
          {
            name: "measurements",
            value: listed(lengths, ({ name, value }) => `${name} ${value}`),
            change: allNull(LENGTHS),
          },
        ]
      : []),
  ];
}

/** The same in a few words, for a list of days. */
export function summaryOf(day: Logged): string[] {
  const parts: string[] = [];
  const nutrients = amountsIn(day, NUTRIENTS, showGrams);
  if (nutrients.length) {
    parts.push(nutrients.map(({ name, value }) => `${value} ${name}`).join(", "));
  }
  if (day.body_fat?.length) {
    parts.push(
      day.body_fat
        .map((fat) => `${showSpan(fat)} body fat (${SOURCES[fat.method]})`)
        .join(", "),
    );
  }
  const lengths = LENGTHS.filter((name) => day[name] !== undefined).length;
  if (lengths) parts.push(showCount(lengths, "measurement"));
  return parts;
}
