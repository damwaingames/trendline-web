/** When their first guess at TDEE stops being used, as in the terminal app. */
import type { Days } from "./records";

/** By then, what they've logged says as much as a guess would. */
const ENOUGH = 56;

/**
 * Whether they've logged enough food to do without one. Only food from the first weigh-in
 * up to the day before the last one can change TDEE. For an earlier date, `days` has to
 * be what was logged by then.
 */
export function isGuessOver(days: Days): boolean {
  const weighed = [...days]
    .filter(([, { weight_kg }]) => weight_kg !== null)
    .map(([day]) => day)
    .sort();
  const [first, last] = [weighed[0], weighed[weighed.length - 1]];
  const counted = [...days].filter(
    ([day, { kcal }]) => kcal !== null && first <= day && day < last,
  );
  return counted.length >= ENOUGH;
}
