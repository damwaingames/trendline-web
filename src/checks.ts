/** What to ask before saving entries that look like typos. */
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import { type Changes, type Days, type Settings, withChanges } from "./records";

export function questions(
  model: Model,
  { unit, guess_kcal }: Settings,
  days: Days,
  changes: Changes,
): string[] {
  const after = withChanges(days, changes);
  const asked: string[] = [];
  for (const [day, { weight_kg, kcal }] of changes) {
    if (weight_kg != null) {
      const far = model.unlikelyWeight(after, guess_kcal, day, weight_kg);
      if (far) {
        const gap = showWeight(Math.abs(far.gap_kg), unit, 1);
        const way = far.gap_kg > 0 ? "above" : "below";
        const expected = showWeight(far.expected_kg, unit, 1);
        asked.push(
          `Save ${showWeight(weight_kg, unit)}? It's ${gap} ${way} the ${expected} your trend expected.${
            far.set_aside
              ? " The trend will leave it out unless your next weigh-in agrees with it."
              : ""
          }`,
        );
      }
    }
    if (kcal != null && model.unlikelyFood(kcal)) {
      asked.push(`Save ${showKcal(kcal)}? Check it doesn't have an extra digit.`);
    }
  }
  return asked;
}
