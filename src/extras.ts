/** What's in the boxes for everything else in settings, before it's been checked. */
import {
  type Read,
  readAbove,
  readAmount,
  readPercent,
  SHARE_LIMIT,
  typedAmount,
  typedNumber,
} from "./numbers";
import {
  GARMENTS,
  type Garment,
  type Settings,
  type Sizes,
  type Span,
  UNTOUCHED,
  type Units,
} from "./records";

export type Extras = Pick<Settings, "height_cm" | "goals" | "macros" | "sizes">;

/** These have a unit. `is` is what `text` stands for, down to every decimal. */
type Measured = "goal_weight" | "height";
interface Exact {
  is: number | null;
  text: string;
}
type Range = "body_fat" | "protein" | "lean_loss";
export type ExtraBox =
  Measured | "bmi" | "fat_floor" | "fibre" | `${Range}_low` | `${Range}_high`;
export type TypedExtras = Record<ExtraBox, string> & {
  use_scale: boolean;
  /** "" for off. */
  sizes: Record<Garment, string>;
  exact: Record<Measured, Exact>;
};
export type ExtraProblems = Partial<Record<ExtraBox, string>>;

const MEASURED = { goal_weight: "weight_kg", height: "height_cm" } as const;
const exactly = (name: Measured, is: number | null, units: Units): Exact => ({
  is,
  text: is === null ? "" : typedAmount(MEASURED[name], is, units),
});

export function typedExtras(
  { height_cm, goals, macros, sizes }: Extras,
  units: Units,
): TypedExtras {
  const exact = {
    goal_weight: exactly("goal_weight", goals.weight_kg, units),
    height: exactly("height", height_cm, units),
  };
  const high = (span: Span | null) =>
    span && span.high !== span.low ? typedNumber(span.high) : "";
  return {
    exact,
    goal_weight: exact.goal_weight.text,
    height: exact.height.text,
    bmi: typedNumber(goals.bmi),
    body_fat_low: typedNumber(goals.body_fat?.low ?? null),
    body_fat_high: high(goals.body_fat),
    protein_low: typedNumber(macros.protein.low),
    protein_high: high(macros.protein),
    fat_floor: typedNumber(macros.fat_floor),
    fibre: typedNumber(macros.fibre_g),
    lean_loss_low: typedNumber(macros.lean_loss.low),
    lean_loss_high: high(macros.lean_loss),
    use_scale: macros.use_scale,
    sizes: Object.fromEntries(
      GARMENTS.map((garment) => [garment, sizes[garment] ?? ""]),
    ) as Record<Garment, string>,
  };
}

type Found<Value> = { value: Value } | { problem: string };

/** What a box with a unit stands for, or null if it's blank. */
function readMeasured(
  typed: TypedExtras,
  name: Measured,
  units: Units,
): Found<number | null> {
  const text = typed[name].trim();
  const { is, text: before } = typed.exact[name];
  if (text === before) return { value: is };
  return text ? readAmount(MEASURED[name], text, units) : { value: null };
}

const readShare = (text: string) => readPercent(text, SHARE_LIMIT);

/** So that a goal of 70 kg is still that weight in lb. */
export function changeExtraUnits(typed: TypedExtras, from: Units, to: Units) {
  for (const name of ["goal_weight", "height"] as const) {
    const read = readMeasured(typed, name, from);
    if ("problem" in read) continue;
    typed.exact[name] = exactly(name, read.value, to);
    typed[name] = typed.exact[name].text;
  }
}

/**
 * Everything in the boxes. A blank one is what it was before anyone touched it. `kept` has
 * the goals and macros to keep if those have no boxes.
 */
export function readExtras(
  typed: TypedExtras,
  units: Units,
  kept: Pick<Extras, "goals" | "macros"> | null,
): { extras: Extras } | { problems: ExtraProblems } {
  const problems: ExtraProblems = {};
  function found<Value>(box: ExtraBox, read: Found<Value>, otherwise: Value): Value {
    if ("value" in read) return read.value;
    problems[box] = read.problem;
    return otherwise;
  }
  function one<Value>(box: ExtraBox, read: (text: string) => Read, blank: Value) {
    const text = typed[box].trim();
    return text ? found<number | Value>(box, read(text), blank) : blank;
  }
  function range<Value>(name: Range, read: (text: string) => Read, blank: Value) {
    const [lowBox, highBox] = [`${name}_low`, `${name}_high`] as const;
    const low = one(lowBox, read, null);
    const high = one(highBox, read, null);
    if (low === null) {
      if (high !== null)
        problems[lowBox] ??= "Type the lower number of the range here.";
      return blank;
    }
    if (high !== null && high < low) {
      problems[highBox] = "This has to be the higher number of the range.";
    }
    return { low, high: high ?? low };
  }
  const body = {
    height_cm: found("height", readMeasured(typed, "height", units), null),
    // Every option in the boxes is one of these or "".
    sizes: Object.fromEntries(
      GARMENTS.map((garment) => [garment, typed.sizes[garment] || null]),
    ) as unknown as Sizes,
  };
  if (kept) {
    const { goals, macros } = kept;
    return problems.height ? { problems } : { extras: { ...body, goals, macros } };
  }
  const start = UNTOUCHED.macros;
  const extras: Extras = {
    ...body,
    goals: {
      weight_kg: found("goal_weight", readMeasured(typed, "goal_weight", units), null),
      bmi: one("bmi", readAbove, null),
      body_fat: range("body_fat", readShare, null),
    },
    macros: {
      protein: range("protein", readAbove, start.protein),
      fat_floor: one("fat_floor", (text) => readAbove(text, true), start.fat_floor),
      fibre_g: one("fibre", readAbove, start.fibre_g),
      lean_loss: range("lean_loss", readShare, start.lean_loss),
      use_scale: typed.use_scale,
    },
  };
  return Object.keys(problems).length ? { problems } : { extras };
}
