/**
 * How well the model predicts someone's weight, for them to share if they choose to. It's
 * the same file as `trendline feedback` writes in the terminal app.
 *
 * Nobody knows their true TDEE, so these are scores for what can be checked: the next
 * weigh-in, and the change in weight over 4 weeks. Both are in kg. If either was a share
 * of their weight, comparing the two would give a rough idea of what they weigh.
 */
import { KCAL_PER_KG, type Model, type Tried, type TriedSettings } from "./model";
import { mean, round } from "./numbers";
import { type Days, everyDay, type Logged } from "./records";

const AHEAD = 28;
const NEAR = 3;
/** Someone's first weeks say more about their first guess than about the settings. */
const WARM_UP = 28;
/** Water that comes or goes with a bigger change than this would hide a miss in TDEE. */
const STEADY_KCAL = 200;
const FEWEST_FORECASTS = 8;
/** Out of the 4 weeks before a prediction, and the 4 after. */
const FEWEST_FOOD_DAYS = 14;
const FEWEST_NEAR = 2;

/** The model's usual settings, as the file has them. */
const NOW: Record<keyof TriedSettings, string> = {
  water_fade: "0.93",
  water_sd: "1.0",
  unguessed_water_sd: "1.5",
  noise_sd: "0.5",
  drift_sd: "10",
  first_climb_sd: "1.5",
  climb_fade: "0.995",
  climb_sd: "0.35",
  food_water: "1.5",
  food_water_sd: "1.5",
  unlogged_sd: "800",
};
/** Each is tried a bit lower and higher than now, with the others left alone. */
const TRIED = {
  water_fade: [0.9, 0.955],
  water_sd: [0.7, 1.4],
  noise_sd: [0.35, 0.7],
  drift_sd: [4, 25],
  climb_sd: [0.1, 0.9],
  food_water: [0.75, 2.25],
  food_water_sd: [0.75, 3],
  unlogged_sd: [400, 1600],
};

/**
 * The fewest weeks for each, most first. Someone who has logged for years would stand out
 * otherwise.
 */
const WEEKS = [
  [104, "104 or more"],
  [52, "52 to 103"],
  [26, "26 to 51"],
  [0, "25 or fewer"],
] as const;

const NEEDS =
  "This needs about four months of weighing in at least twice a week and logging food on at least half of days.";

const INTRO = `\
# How well trendline predicted your weight, for improving how it works out TDEE.
# trendline doesn't send this anywhere. It has none of your weights, calories, TDEE,
# dates, body fat or measurements. From the scores, someone who knows how trendline
# works could make a rough guess at whether you eat more on days you don't log, and
# maybe at your weight, if it varies more from day to day than most people's.
`;
const ABOUT_SCORES = `\
# With the settings above, then with one of them changed:
#   how well it predicted your next weigh-in (higher is better)
#   how far out its 4-week predictions were, in kg (lower is better)
#   which way they were out on average: + if you weighed less than it predicted
`;

/** What they logged, by how many days it was after the first. */
type Amounts = readonly (number | null)[];
const isThere = (value: number | null): value is number => value !== null;
const between = (amounts: Amounts, start: number, end: number) =>
  amounts.slice(Math.max(0, start), Math.max(0, end)).filter(isThere);
/** The weigh-ins within three days, to average out daily noise. */
const near = (weights: Amounts, day: number) =>
  between(weights, day - NEAR, day + NEAR + 1);
const firstOf = (amounts: Amounts) => amounts.findIndex(isThere);
const lastOf = (amounts: Amounts) => amounts.findLastIndex(isThere);

type History = readonly (Tried | undefined)[];

/** Average log likelihood of each weigh-in from `ready` on, given everything before it. */
function likelihood(
  found: History,
  ready: number,
  skipped: ReadonlySet<number>,
): number {
  const misses = found.flatMap((day, n) =>
    n >= ready && !skipped.has(n) ? (day?.miss ?? []) : [],
  );
  return mean(
    misses.map(({ kg, variance }) => -(Math.log(variance) + kg ** 2 / variance) / 2),
  );
}

/** How many kg out it is to predict 4 weeks from what they ate and their TDEE. */
function forecastMiss(weights: Amounts, day: number, kcal: number, tdee: number) {
  const expected = ((kcal - tdee) * AHEAD) / KCAL_PER_KG;
  return expected - (mean(near(weights, day + AHEAD)) - mean(near(weights, day)));
}

/** A day a week from which 4 weeks can be predicted and then checked. */
function forecastStarts(
  weights: Amounts,
  calories: Amounts,
  left_out: readonly number[],
): number[] {
  const first = Math.max(firstOf(weights), firstOf(calories)) + WARM_UP;
  const last = lastOf(weights) - AHEAD;
  const starts: number[] = [];
  for (let day = first; day <= last; day += 7) {
    const before = between(calories, day - AHEAD, day);
    const after = between(calories, day, day + AHEAD);
    if (
      Math.min(before.length, after.length) >= FEWEST_FOOD_DAYS &&
      [day, day + AHEAD].every((on) => near(weights, on).length >= FEWEST_NEAR) &&
      Math.abs(mean(after) - mean(before)) <= STEADY_KCAL &&
      !left_out.some((on) => on >= day - NEAR && on <= day + AHEAD + NEAR)
    ) {
      starts.push(day);
    }
  }
  return starts;
}

/**
 * What they ate a day over the next 4 weeks. Days they don't log count as the model would
 * have counted them by then.
 */
function eatenAfter(found: History, calories: Amounts, day: number): number {
  const logged = between(calories, day, day + AHEAD);
  const more = found
    .slice(day - AHEAD + 1, day + 1)
    .flatMap((then, n) =>
      then && calories[day - AHEAD + 1 + n] === null ? then.unlogged_kcal : [],
    );
  const missed = 1 - logged.length / AHEAD;
  return mean(logged) + (more.length ? mean(more) * missed : 0);
}

/** How many days they logged it in each week, without the weeks when they didn't. */
function daysLogged(amounts: Amounts, first: number, last: number): number[] {
  const weeks = Math.floor((last - first + 1) / 7);
  return Array.from({ length: weeks }, (_, n) => {
    const start = first + 7 * n;
    return between(amounts, start, start + 7).length;
  }).filter(Boolean);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1] + sorted[Math.floor(half)]) / 2;
}

/** So that the page can do anything else that's waiting. */
const pause = () => new Promise((resolve) => setTimeout(resolve));

const score = (value: number, places: number) => value.toFixed(places);

/** The file's text, or why there isn't one. It's TOML, so it's easy to read and to add up. */
export async function feedback(
  model: Model,
  days: Days,
  version: string,
): Promise<{ file: string } | { problem: string }> {
  const { logged } = everyDay(days);
  const weights = logged.map(({ weight_kg }: Logged) => weight_kg);
  const calories = logged.map(({ kcal }: Logged) => kcal);
  const missing = [
    ...(weights.some(isThere) ? [] : ["weight"]),
    ...(calories.some(isThere) ? [] : ["food"]),
  ];
  if (missing.length) {
    return { problem: `There's no ${missing.join(" or ")} logged yet. ${NEEDS}` };
  }
  const usual = Object.fromEntries(
    Object.entries(NOW).map(([name, value]) => [name, Number(value)]),
  ) as TriedSettings;
  // Without their first guess, as the terminal app's depends on their height and age.
  const left_out = model
    .trySettings(logged, usual)
    .flatMap((day, n) => (day?.left_out ? [n] : []));
  const starts = forecastStarts(weights, calories, left_out);
  if (starts.length < FEWEST_FORECASTS) {
    return {
      problem: `There isn't enough to go on yet. ${NEEDS} Times when what you eat changes a lot don't count, and neither do ones with a weigh-in that your trend leaves out, so it can take longer.`,
    };
  }
  const first = Math.max(firstOf(weights), firstOf(calories));
  const last = Math.min(lastOf(weights), lastOf(calories));
  const [weighed, ate] = [weights, calories].map((each) =>
    daysLogged(each, first, last),
  );
  const fewest = Math.min(weighed.length, ate.length);
  const [, weeks] = WEEKS.find(([least]) => fewest >= least) ?? WEEKS[3];
  // A typo, or a change of scale, would count for more than everything else together. The
  // weigh-in after one is a surprise too.
  const skipped = new Set(
    left_out.flatMap((day) => [
      day,
      weights.findIndex((kg, later) => later > day && kg !== null),
    ]),
  );

  async function row(name: string, settings: TriedSettings): Promise<string> {
    await pause();
    const found = model.trySettings(logged, settings);
    const misses = starts.map((day) =>
      forecastMiss(
        weights,
        day,
        eatenAfter(found, calories, day),
        found[day]?.tdee ?? Number.NaN,
      ),
    );
    const scores = [
      score(likelihood(found, starts[0], skipped), 3),
      score(mean(misses.map(Math.abs)), 2),
      score(mean(misses), 2),
    ];
    return `"${name}" = [${scores.join(", ")}]`;
  }

  const tried = [{ name: "now", settings: usual }];
  for (const [name, values] of Object.entries(TRIED)) {
    for (const value of values) {
      tried.push({ name: `${name} ${value}`, settings: { ...usual, [name]: value } });
    }
  }
  const rows: string[] = [];
  for (const { name, settings } of tried) rows.push(await row(name, settings));

  const file = [
    INTRO,
    `version = "trendline-web ${version}"`,
    `weeks = "${weeks}"`,
    "# In a usual week.",
    `weigh_ins = ${round(median(weighed), 0)}`,
    `days_of_food = ${round(median(ate), 0)}`,
    "",
    "# How trendline's model is set up. These aren't about you.",
    "[settings]",
    ...Object.entries(NOW).map(([name, value]) => `${name} = ${value}`),
    "",
    `${ABOUT_SCORES}[scores]`,
    ...rows,
    "",
  ].join("\n");
  return { file };
}
