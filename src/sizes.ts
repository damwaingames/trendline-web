/**
 * Clothing sizes, worked out from measurements. The charts are the terminal app's, and its
 * sizes.py says where each one was published.
 */
import { round } from "./numbers";
import type { Garment, Logged, SYSTEMS } from "./records";

const INCH = 2.54;
const CM = 1;

/** A measurement is past either end of the chart. */
export const NO_SIZE = "no size";

type Edges = readonly number[];
/** null if something it needs wasn't measured. */
type Size = (taken: Logged) => string | null;
type Length = "chest_cm" | "waist_cm" | "hip_cm" | "neck_cm" | "underbust_cm";

/** What each garment's size is from. They all have to be from one day. */
export const MEASURED_FOR: Readonly<Record<Garment, readonly Length[]>> = {
  dress: ["chest_cm", "waist_cm", "hip_cm"],
  bra: ["underbust_cm", "chest_cm"],
  trousers: ["waist_cm"],
  shirt: ["neck_cm"],
  jacket: ["chest_cm"],
};

/**
 * Which size a length is, from -1 below the first edge. A length on an edge is the size
 * above it, or the one below it if `on_top`.
 */
const placeOf = (length: number, edges: Edges, on_top: boolean) =>
  edges.filter((edge) => (on_top ? edge < length : edge <= length)).length - 1;

/** Rounded, so that a size's own limit in inches is still that size once it's in cm. */
function inUnits(taken: Logged, names: readonly Length[], cm: number): number[] | null {
  const found = names.map((name) => taken[name]);
  return found.every((length) => length !== undefined)
    ? found.map((length) => round(length / cm, 3))
    : null;
}

/** How the numbers printed for each size become the edges between them. */
interface Rule {
  edges: (printed: Edges) => number[];
  on_top?: boolean;
}
const before = (all: Edges) => 2 * all[0] - all[1];
const after = (all: Edges) => 2 * all[all.length - 1] - all[all.length - 2];
/** Each is the least for its size, and the last size has no top. */
const LEAST: Rule = { edges: (printed) => [...printed, Number.POSITIVE_INFINITY] };
/** Each is the least for its size, and the last size goes one step on. */
const ROUNDED_DOWN: Rule = { edges: (printed) => [...printed, after(printed)] };
/** Each is the most for its size, and the first size goes one step back. */
const ROUNDED_UP: Rule = {
  edges: (printed) => [before(printed), ...printed],
  on_top: true,
};
/** Edges are halfway between them, and half a step past the first and last. */
const HALFWAY: Rule = {
  edges(printed) {
    const all = [before(printed), ...printed, after(printed)];
    return all.slice(1).map((next, n) => (all[n] + next) / 2);
  },
};

/** The size for the largest of some lengths, with what's printed for each of them. */
function chart(
  cm: number,
  { edges, on_top = false }: Rule,
  sizes: readonly string[],
  printed: Partial<Record<Length, Edges>>,
): Size {
  const names = Object.keys(printed) as Length[];
  const each = Object.values(printed).map(edges);
  return (taken) => {
    const found = inUnits(taken, names, cm);
    if (!found) return null;
    const places = found.map((length, n) => placeOf(length, each[n], on_top));
    return sizes[Math.max(...places)] ?? NO_SIZE;
  };
}

type Row = [size: string, chest: number, waist: number, hip: number];
const dresses = (cm: number, rule: Rule, rows: Row[]) =>
  chart(
    cm,
    rule,
    rows.map(([size]) => size),
    {
      chest_cm: rows.map(([, chest]) => chest),
      waist_cm: rows.map(([, , waist]) => waist),
      hip_cm: rows.map(([, , , hip]) => hip),
    },
  );

/** From one number to another, both included. */
const range = (first: number, last: number, by: number) =>
  Array.from({ length: Math.floor((last - first) / by) + 1 }, (_, n) => first + n * by);
const names = (sizes: Edges) => sizes.map(String);

const UK_DRESSES = dresses(INCH, LEAST, [
  ["6", 0, 0, 0],
  ["8", 31.5, 24.5, 34.5],
  ["10", 33.5, 26.5, 36.5],
  ["12", 35.5, 28.5, 38.5],
  ["14", 37.5, 30.5, 40.5],
  ["16", 39.5, 32.5, 42.5],
  ["18", 41.75, 34.75, 44.75],
  ["20", 44.25, 37.25, 47.25],
  ["22", 46.75, 39.75, 49.75],
  ["24", 49.25, 42.25, 52.25],
  ["26", 51.75, 44.75, 54.75],
  ["28", 54.25, 47.25, 57.25],
  ["30", 56.75, 49.75, 59.75],
  ["32", 59.25, 52.25, 62.25],
]);
// 00 is printed with two rows.
const US_DRESSES = dresses(INCH, HALFWAY, [
  ["00", 31, 24, 34],
  ["00", 32, 25, 35],
  ["0", 33, 26, 36],
  ["2", 34, 27, 37],
  ["4", 35, 28, 38],
  ["6", 36, 29, 39],
  ["8", 37, 30, 40],
  ["10", 38, 31, 41],
  ["12", 39.5, 32.5, 42.5],
  ["14", 41, 34, 44],
  ["16", 42.5, 35.5, 45.5],
  ["18", 44, 37, 47],
  ["20", 46, 39, 49],
  ["22", 48, 41, 51],
  ["24", 50, 43, 53],
  ["26", 52, 45, 55],
]);
const DE_DRESSES = dresses(CM, HALFWAY, [
  ["32", 76, 62, 86],
  ["34", 80, 65, 90],
  ["36", 84, 68, 94],
  ["38", 88, 72, 97],
  ["40", 92, 76, 100],
  ["42", 96, 80, 103],
  ["44", 100, 84, 106],
  ["46", 104, 88, 109],
  ["48", 110, 94.5, 114],
  ["50", 116, 101, 119],
  ["52", 122, 107.5, 124],
  ["54", 128, 114, 129],
  ["56", 134, 120.5, 134],
  ["58", 140, 127, 139],
  ["60", 146, 133.5, 144],
]);

/** One for each inch between the underbust and the chest, from 0. */
const UK_CUPS = "AA A B C D DD E F FF G GG H HH J".split(" ");
/** A band to the nearest 2 inches, and a cup for each inch over. It has no ends. */
const ukBras: Size = (taken) => {
  const found = inUnits(taken, MEASURED_FOR.bra, INCH);
  if (!found) return null;
  const [under, bust] = found;
  const over = Math.floor(round(bust - under, 3) + 0.5);
  const cup = UK_CUPS[Math.min(Math.max(0, over), UK_CUPS.length - 1)];
  return `${2 * Math.floor(under / 2 + 0.5)}${cup}`;
};

/** A band by underbust, then a cup by how much more the chest is. */
function bras(
  cm: number,
  bands: { edges: Edges; sizes: readonly string[] },
  cups: { edges: Edges; sizes: readonly string[]; on_top: boolean },
): Size {
  return (taken) => {
    const found = inUnits(taken, MEASURED_FOR.bra, cm);
    if (!found) return null;
    const [under, bust] = found;
    const band = bands.sizes[placeOf(under, bands.edges, false)];
    const over = round(bust - under, 3);
    const cup = cups.sizes[placeOf(over, cups.edges, cups.on_top)];
    return band && cup ? band + cup : NO_SIZE;
  };
}
// Bands go to the nearest 5 cm. A cup is more than its low end, and up to its high one.
const EU_BRAS = bras(
  CM,
  { edges: range(57.5, 127.5, 5), sizes: names(range(60, 125, 5)) },
  { edges: range(10, 28, 2), sizes: "AA A B C D E F G H".split(" "), on_top: true },
);
// Bands go to the nearest inch, then up to an even one. Cups go to the nearest inch.
const US_BRAS = bras(
  INCH,
  { edges: range(26.5, 58.5, 2), sizes: names(range(28, 58, 2)) },
  {
    edges: [Number.NEGATIVE_INFINITY, ...range(0.5, 15.5, 1)],
    sizes: "AA A B C D DD/E DDD/F DDDD/G H I J K L M N O".split(" "),
    on_top: false,
  },
);
const AU_BRAS = bras(
  CM,
  { edges: [61.5, ...range(67.5, 107.5, 5)], sizes: names(range(8, 24, 2)) },
  { edges: range(10, 30, 2), sizes: "AA A B C D DD E F G H".split(" "), on_top: true },
);

const INCH_COLLARS = [...range(14.5, 18, 0.5), 19, 20];
const CM_COLLARS = [...range(36, 50, 1), 52, 54];
const INCH_JACKETS = range(36, 50, 2);
const EU_JACKETS = range(40, 78, 2);

export const CHARTS: {
  readonly [Each in Garment]: Readonly<Record<(typeof SYSTEMS)[Each][number], Size>>;
} = {
  dress: { UK: UK_DRESSES, US: US_DRESSES, "DE/NL": DE_DRESSES },
  bra: { UK: ukBras, EU: EU_BRAS, US: US_BRAS, "AU/NZ": AU_BRAS },
  trousers: {
    in: chart(CM, ROUNDED_DOWN, names(range(28, 42, 2)), {
      waist_cm: range(71, 106, 5),
    }),
    EU: chart(CM, ROUNDED_DOWN, names(range(40, 74, 2)), {
      waist_cm: [...range(66, 86, 4), ...range(90, 145, 5)],
    }),
  },
  shirt: {
    in: chart(INCH, ROUNDED_UP, names(INCH_COLLARS), { neck_cm: INCH_COLLARS }),
    cm: chart(CM, ROUNDED_UP, names(CM_COLLARS), { neck_cm: CM_COLLARS }),
  },
  jacket: {
    "UK/US": chart(INCH, ROUNDED_UP, names(INCH_JACKETS), { chest_cm: INCH_JACKETS }),
    // Each size is half the chest.
    EU: chart(2 * CM, HALFWAY, names(EU_JACKETS), { chest_cm: EU_JACKETS }),
  },
};

/** The size in the system they've chosen for a garment, or null if there isn't one. */
export function sizeOn(taken: Logged, garment: Garment, system: string): string | null {
  const charts: Readonly<Record<string, Size>> = CHARTS[garment];
  return charts[system](taken);
}
