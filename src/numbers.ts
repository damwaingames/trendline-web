/** Reading and showing numbers. The limits are trendline-core's, apart from the floor's. */
import type { Amount, LengthUnit, Span, Unit, Units } from "./records";

export const KG_PER: Record<Unit, number> = { kg: 1, lb: 0.45359237 };
const CM_PER: Record<LengthUnit, number> = { cm: 1, in: 2.54 };
const MAX_KG = 700;
const MAX_CM = 500;
const MAX_KCAL = 1_000_000;
export const LOWEST_FLOOR = 1200;
export const USUAL_FLOOR = 1500;

/** Anything with a unit. Height is only in settings. */
export type Measure = Amount | "height_cm";
export type Read = { value: number } | { problem: string };

export const isWeight = (kg: number) => kg > 0 && kg < MAX_KG;
/** For a day's food, which can have part of a calorie. */
export const isFood = (kcal: number) => kcal >= 0 && kcal <= MAX_KCAL;
/** For anything else in calories, such as a target. They're all whole numbers. */
export const isKcal = (value: number, least: number, most = MAX_KCAL) =>
  Number.isInteger(value) && value >= least && value <= most;
/** Grams have no upper limit, but a file can have a number that's too big to read. */
export function isAmount(name: Measure, value: number): boolean {
  if (name === "weight_kg") return isWeight(value);
  if (name === "kcal") return isFood(value);
  if (name.endsWith("_cm")) return value > 0 && value < MAX_CM;
  return value >= 0 && Number.isFinite(value);
}
export const isSpan = ({ low, high }: Span) => low > 0 && low <= high && high < 100;
export const IMPERIAL: Units = { unit: "lb", length_unit: "in" };
/** How many kg, cm, g or kcal are in one of the unit that they see. */
export function sizeOf(name: Measure, { unit, length_unit }: Units): number {
  if (name === "weight_kg") return KG_PER[unit];
  return name.endsWith("_cm") ? CM_PER[length_unit] : 1;
}
export const isRate = (percent: number) => percent > 0 && percent <= 100;

/** Exact halves go to the even number, as they do in the terminal app. */
export function round(value: number, places: number): number {
  const size = 10 ** places;
  // Only these are exactly halfway. 1.15 is saved as slightly less than that.
  const isHalf =
    Math.abs((value * size) % 1) === 0.5 && Number.isInteger(value * 2 ** (places + 1));
  if (!isHalf) return Number(value.toFixed(places));
  const below = Math.floor(value * size);
  return (below % 2 === 0 ? below : below + 1) / size;
}

/** Keeps what a plain sum loses to rounding, which can tip an average either way. */
export function mean(values: readonly number[]): number {
  let [sum, lost] = [0, 0];
  for (const value of values) {
    const next = sum + value;
    lost += Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
    sum = next;
  }
  return (sum + lost) / values.length;
}

// Making one is slow, and a table can have thousands of numbers.
const formats = new Map<string, Intl.NumberFormat>();
function format(value: number, least: number, most: number): string {
  const key = `${least} ${most}`;
  let found = formats.get(key);
  if (!found) {
    found = new Intl.NumberFormat("en-GB", {
      minimumFractionDigits: least,
      maximumFractionDigits: most,
    });
    formats.set(key, found);
  }
  return found.format(value);
}

export const showNumber = (value: number, places = 0, most = places) =>
  format(value, places, most);
/** "78 to 112", or one number if both ends look the same. */
export const showRange = (ends: number[], places = 0) =>
  [...new Set(ends.map((end) => showNumber(round(end, places), places)))].join(" to ");
export const showWeights = (kg: number[], unit: Unit) =>
  `${showRange(
    kg.map((end) => end / KG_PER[unit]),
    1,
  )} ${unit}`;
/** "1 day" or "2 days". */
export const showCount = (many: number, what: string) =>
  `${format(many, 0, 0)} ${what}${many === 1 ? "" : "s"}`;
export const showList = (items: string[]) => new Intl.ListFormat("en-GB").format(items);
export const showKcal = (kcal: number) => `${format(kcal, 0, 0)} kcal`;
export const showGrams = (grams: number, most = 0) => `${format(grams, 0, most)} g`;
export const showLength = (cm: number, unit: LengthUnit) =>
  `${format(cm / CM_PER[unit], 0, 2)} ${unit}`;
export const showSpan = ({ low, high }: Span) =>
  low === high
    ? `${format(low, 0, 2)}%`
    : `${format(low, 0, 2)} to ${format(high, 0, 2)}%`;
export const showWeight = (kg: number, unit: Unit, most = 2) =>
  `${format(kg / KG_PER[unit], 1, most)} ${unit}`;

export const weightLimit = (unit: Unit) =>
  `Weight has to be above 0 and under ${format(MAX_KG / KG_PER[unit], 0, 0)} ${unit}.`;
export const kcalLimit = (least: number, most = MAX_KCAL) =>
  `This has to be from ${format(least, 0, 0)} to ${showKcal(most)}.`;
/** What to say if `isAmount` is false. `imperial` is for lb and inches. */
export function amountLimit(name: Measure, imperial = false): string {
  if (name === "weight_kg") return weightLimit(imperial ? "lb" : "kg");
  if (name === "kcal") return kcalLimit(0);
  if (!name.endsWith("_cm")) return "This has to be 0 g or more.";
  const most = imperial ? `${format(MAX_CM / CM_PER.in, 0, 0)} in` : `${MAX_CM} cm`;
  const what = name === "height_cm" ? "Height has" : "Measurements have";
  return `${what} to be above 0 and under ${most}.`;
}
export const SPAN_LIMIT =
  "Body fat has to be above 0% and under 100%, with the lower number first in a range.";
export const SHARE_LIMIT = "This has to be above 0% and under 100%.";
export const RATE_LIMIT = "This has to be above 0% and up to 100% a week.";

/**
 * What goes in a box to be changed, so it has no unit or commas. What's saved can have more
 * decimals than this. Those are kept unless what's in the box is changed.
 */
export const typedDecimal = (value: number) => String(Number(value.toFixed(2)));
export const typedAmount = (name: Measure, value: number, units: Units) =>
  typedDecimal(value / sizeOf(name, units));
export const typedNumber = (value: number | null) =>
  value === null ? "" : String(value);

/** 2,100 is two thousand, but 80,5 is eighty and a half, as many keypads type it. */
function toNumber(text: string): number {
  let plain = text.replace(/\s/g, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(plain)) plain = plain.replaceAll(",", "");
  else if (/^-?\d+,\d+$/.test(plain)) plain = plain.replace(",", ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : Number.NaN;
}

export function readWeight(text: string, unit: Unit): Read {
  const typed = toNumber(text);
  if (Number.isNaN(typed))
    return { problem: "Type your weight as a number, like 80.4." };
  const value = typed * KG_PER[unit];
  return isWeight(value) ? { value } : { problem: weightLimit(unit) };
}

function readWhole(text: string, least: number): Read {
  const value = toNumber(text);
  // In much of Europe, 2.000 is two thousand.
  if (!Number.isInteger(value) || /\.\d{3}$/.test(text.trim())) {
    return { problem: "Type calories as a whole number, like 2100." };
  }
  return isKcal(value, least) ? { value } : { problem: kcalLimit(least) };
}

export function readFood(text: string): Read {
  const value = toNumber(text);
  // 2.000 could be two thousand here too, but 2018.125 couldn't.
  if (Number.isNaN(value) || /^-?\d{1,3}\.\d{3}$/.test(text.replace(/\s/g, ""))) {
    return { problem: "Type calories as a number, like 2100 or 2018.4." };
  }
  return isFood(value) ? { value } : { problem: kcalLimit(0) };
}

/** 31,425 could be thousands or have three decimals, and nobody types thousands of these. */
function toSmallNumber(text: string): number {
  return /,\d{3}/.test(text) ? Number.NaN : toNumber(text);
}

/** Anything they type with a unit, in kg, kcal, g or cm. */
export function readAmount(name: Measure, text: string, units: Units): Read {
  if (name === "weight_kg") return readWeight(text, units.unit);
  if (name === "kcal") return readFood(text);
  const typed = toSmallNumber(text);
  if (Number.isNaN(typed)) return { problem: "Type a number, like 31.5." };
  const value = typed * sizeOf(name, units);
  return isAmount(name, value)
    ? { value }
    : { problem: amountLimit(name, units.length_unit === "in") };
}

/** One end of a body fat reading, or another percentage with its own `limit`. */
export function readPercent(text: string, limit = SPAN_LIMIT): Read {
  const value = toSmallNumber(text.replace("%", ""));
  if (Number.isNaN(value)) return { problem: "Type a percentage, like 31.4." };
  return isSpan({ low: value, high: value }) ? { value } : { problem: limit };
}
/** Anything above 0, or from 0 if it can be that. */
export function readAbove(text: string, canBeZero = false): Read {
  const value = toSmallNumber(text);
  if (Number.isNaN(value)) return { problem: "Type a number, like 31.5." };
  if (value > 0 || (canBeZero && value === 0)) return { value };
  return {
    problem: canBeZero ? "This has to be 0 or more." : "This has to be above 0.",
  };
}
/** A day's burn, or a care team's target. */
export const readDaily = (text: string) => readWhole(text, 1);
/** What a day type adds. */
export const readExtra = (text: string) => readWhole(text, 0);
export const readFloor = (text: string) => readWhole(text, LOWEST_FLOOR);

export function readRate(text: string): Read {
  const value = toNumber(text.replace("%", ""));
  if (Number.isNaN(value)) return { problem: "Type a number, like 0.4." };
  return isRate(value) ? { value } : { problem: RATE_LIMIT };
}
