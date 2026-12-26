/** What's in the boxes for a goal, rate and floor, before it's been checked. */
import { readFloor, readRate, typedNumber, USUAL_FLOOR } from "./numbers";
import type { Aim, Goal, OwnPlan } from "./records";

export const RATES = ["0.25", "0.5", "0.75"];

export interface TypedPlan {
  goal: Goal | null;
  /** One of RATES, or "other" for what's in otherRate. */
  rate: string | null;
  otherRate: string;
  floor: string;
}
export type PlanProblems = Partial<Record<keyof TypedPlan, string>>;

/** Fills them in from a plan, or leaves the goal and rate to choose. */
export function typedPlan(plan: OwnPlan | null, floor_kcal = USUAL_FLOOR): TypedPlan {
  const rate = plan && plan.goal !== "stay" ? typedNumber(plan.rate) : "";
  const isUsual = rate === "" || RATES.includes(rate);
  return {
    goal: plan?.goal ?? null,
    rate: isUsual ? rate || null : "other",
    otherRate: isUsual ? "" : rate,
    floor: typedNumber(plan?.floor_kcal ?? floor_kcal),
  };
}

export function readPlan({
  goal,
  rate,
  otherRate,
  floor,
}: TypedPlan): { plan: OwnPlan } | { problems: PlanProblems } {
  const problems: PlanProblems = {};
  let aim: Aim | null = null;
  if (!goal) problems.goal = "Choose one.";
  else if (goal === "stay") aim = { goal };
  else if (!rate) problems.rate = "Choose one.";
  else {
    const read = readRate(rate === "other" ? otherRate : rate);
    if ("value" in read) aim = { goal, rate: read.value };
    else problems.otherRate = read.problem;
  }
  const least = readFloor(floor);
  if ("problem" in least) problems.floor = least.problem;
  return aim && "value" in least
    ? { plan: { kind: "own", ...aim, floor_kcal: least.value } }
    : { problems };
}
