import { load } from "trendline-core";
import url from "trendline-core/trendline_core.wasm?url";

/** Two weeks of made-up entries. */
const weight_kg = [
  80.4, 80.1, 80.5, 80, 80.2, 79.8, 80.1, 79.7, 79.9, 79.5, 79.8, 79.4, 79.6, 79.3,
];
const kcal = [
  2100, 2000, 2200, 2050, 2150, 2300, 2000, 2100, 2050, 2150, 2000, 2200, 2250, 2100,
];

/** The trend weight and TDEE on the last day. */
export async function example() {
  const core = await load(await WebAssembly.compileStreaming(fetch(url)));
  const { trend_kg, tdee } = core.tl_follow({ weight_kg, kcal, guess: Number.NaN });
  return { trend_kg: trend_kg[trend_kg.length - 1], tdee: tdee[tdee.length - 1] };
}
