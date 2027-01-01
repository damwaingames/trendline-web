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
  type CarbStyle,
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
  carb_style: CarbStyle;
  use_scale: boolean;
  sizes: Sizes;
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
    carb_style: macros.carb_style,
    lean_loss_low: typedNumber(macros.lean_loss.low),
    lean_loss_high: high(macros.lean_loss),
    use_scale: macros.use_scale,
    sizes: { ...sizes },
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

/** Height and sizes, which are for everyone. */
export function readBody(
  typed: TypedExtras,
  units: Units,
): { body: Pick<Extras, "height_cm" | "sizes"> } | { problems: ExtraProblems } {
  const height = readMeasured(typed, "height", units);
  if ("problem" in height) return { problems: { height: height.problem } };
  return { body: { height_cm: height.value, sizes: { ...typed.sizes } } };
}

/** Goals and macros. A blank box is what it was before anyone touched it. */
export function readAims(
  typed: TypedExtras,
  units: Units,
): { aims: Pick<Extras, "goals" | "macros"> } | { problems: ExtraProblems } {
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
  const start = UNTOUCHED.macros;
  const aims = {
    goals: {
      weight_kg: found("goal_weight", readMeasured(typed, "goal_weight", units), null),
      bmi: one("bmi", readAbove, null),
      body_fat: range("body_fat", readShare, null),
    },
    macros: {
      protein: range("protein", readAbove, start.protein),
      fat_floor: one("fat_floor", (text) => readAbove(text, true), start.fat_floor),
      fibre_g: one("fibre", readAbove, start.fibre_g),
      carb_style: typed.carb_style,
      lean_loss: range("lean_loss", readShare, start.lean_loss),
      use_scale: typed.use_scale,
    },
  };
  return Object.keys(problems).length ? { problems } : { aims };
}
