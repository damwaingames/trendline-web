/** How much of a day's carbs to leave for fibre, the same as in the terminal app. */
import type { Day } from "./days";
import { mean } from "./numbers";
import type { CarbRule, Days, MacroSettings } from "./records";

/** How many days of it have to be logged to go by them, and the most it goes by. */
export const LEAST_DAYS = 7;
const MOST_DAYS = 28;

/** The average before a day, in grams, or null if too few days have any logged. */
function averageFibre(days: Days, before: Day): number | null {
  const logged = [...days.keys()]
    .filter((day) => day < before)
    .sort()
    .flatMap((day) => days.get(day)?.fibre_g ?? []);
  return logged.length < LEAST_DAYS ? null : mean(logged.slice(-MOST_DAYS));
}

/** What carbs allow for in a week that's given on `since`. */
export function carbRule(
  days: Days,
  since: Day,
  { fibre_g: least_g, carb_style: style }: MacroSettings,
): CarbRule {
  const average_g = averageFibre(days, since);
  return {
    style,
    fibre_g: average_g === null ? null : Math.max(average_g, least_g ?? 0),
  };
}

/**
 * What's left for carbs. Fibre has about 2 kcal a gram, half of what carbs have. Until
 * they've logged enough of it, this is for 1 g with every 10 g of carbs, which is roughly
 * what people in the UK eat.
 */
export function withoutFibre(carbs_g: number, rule: CarbRule | undefined): number {
  if (!rule || rule.style === "US") return carbs_g;
  const { fibre_g } = rule;
  return fibre_g === null ? carbs_g / 1.05 : Math.max(0, carbs_g - fibre_g / 2);
}
