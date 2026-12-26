/** What's in the boxes for a goal and rate, before it's been checked. */
import { readRate, typedNumber } from "./numbers";
import type { Aim, Goal } from "./records";

export const RATES = ["0.25", "0.5", "0.75"];

export interface TypedAim {
  goal: Goal | null;
  /** One of RATES, or "other" for what's in otherRate. */
  rate: string | null;
  otherRate: string;
}
export type AimProblems = Partial<Record<keyof TypedAim, string>>;

export function typedAim(aim: Aim | null): TypedAim {
  const rate = aim && aim.goal !== "stay" ? typedNumber(aim.rate) : "";
  const isUsual = rate === "" || RATES.includes(rate);
  return {
    goal: aim?.goal ?? null,
    rate: isUsual ? rate || null : "other",
    otherRate: isUsual ? "" : rate,
  };
}

export function readAim({
  goal,
  rate,
  otherRate,
}: TypedAim): { aim: Aim } | { problems: AimProblems } {
  if (!goal) return { problems: { goal: "Choose one." } };
  if (goal === "stay") return { aim: { goal } };
  if (!rate) return { problems: { rate: "Choose one." } };
  if (rate !== "other") return { aim: { goal, rate: Number(rate) } };
  const read = readRate(otherRate);
  return "value" in read
    ? { aim: { goal, rate: read.value } }
    : { problems: { otherRate: read.problem } };
}
