import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { card, comeBack, database, date, type Entry, marks, on, setUp } from "./app";

/** The numbers are what the terminal app shows them. See scripts/people.py. */
interface Offer {
  start: string;
  since: string;
  kcal: number;
  days: number[];
  limit: "cap" | "results" | "too fast" | "floor" | null;
  without_kcal: number;
  change_kg: number;
}
interface Person {
  name: string;
  unit: "kg" | "lb";
  guess_kcal: number | null;
  settings: { day: number; goal: string; rate: number | null; floor_kcal: number }[];
  days: {
    weight_kg: number | null;
    kcal_yesterday: number | null;
    trend_kg: number;
    last_weighed: string;
    left_out: string[];
    tdee: number | null;
    low: number;
    high: number;
    mostly_guess: boolean;
    target: number | null;
    offer: Offer | null;
    mention: boolean;
    accepts: boolean;
  }[];
}

const file = new URL("people.json", import.meta.url);
const { people }: { people: Person[] } = JSON.parse(readFileSync(file, "utf8"));

const number = (value: number, places = 0, least = places) =>
  Number(value.toFixed(places)).toLocaleString("en-GB", {
    minimumFractionDigits: least,
  });
const kcal = (value: number) => `${number(value)} kcal`;
const day = (text: string) =>
  new Date(text)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" })
    .replace(",", "");
const later = (text: string, days: number) =>
  new Date(Date.parse(text) + days * 864e5).toISOString().slice(0, 10);

/**
 * What the closed part of a target says. Nobody here has anything for macros. The range
 * isn't there once their first guess has stopped being used since.
 */
function basedOn(
  { tdee, low, high, mostly_guess, last_weighed }: Person["days"][number],
  hasRange = true,
) {
  const range = hasRange ? `, likely between ${number(low)} and ${kcal(high)}` : "";
  const isGuess = hasRange && mostly_guess;
  return [
    `It's from a TDEE of ${kcal(tdee ?? 0)}${range}, as of your weigh-in on ${day(last_weighed)}.${isGuess ? " That was still mostly a guess." : ""}`,
    "For protein, fat and carbs, log a DEXA, a recent scale reading or an estimate, or add a goal weight or BMI in settings.",
  ];
}

/** `trend_kg` is what they weighed when it was given. */
function explained(
  { limit, without_kcal, change_kg }: Offer,
  trend_kg: number,
  goal: string,
  unit: string,
) {
  const without = `this would be ${kcal(without_kcal)}.`;
  const change = Math.abs(change_kg) / (unit === "lb" ? 0.45359237 : 1);
  const expected =
    Math.abs(change_kg) < 0.005
      ? "Expected: about the same weight."
      : `Expected: ${change_kg < 0 ? "lose" : "gain"} about ${number(change, 2, 1)} ${unit} a week (${number((100 * Math.abs(change_kg)) / trend_kg, 2, 0)}%).`;
  switch (limit) {
    case "results":
      return [
        `Over the last 4 weeks you lost weight close to the rate you chose, or faster, on this much, so it stays. Without that, ${without}`,
      ];
    case "too fast":
      return [
        `Over the last 4 weeks you lost weight much faster than the rate you chose, so this is higher. Without that, ${without} It goes up by at most 150 kcal a week.`,
      ];
    case "floor":
      return [`This is your calorie floor. Without it, ${without}`, expected];
    case "cap":
      return [
        `Targets change by at most 150 kcal a week. Without that, ${without}`,
        expected,
      ];
  }
  return [
    goal === "stay"
      ? "This is your TDEE, to stay about the same."
      : "This comes from your TDEE and the rate you chose.",
    expected,
  ];
}

/** Every card with a heading, and the text in it, apart from the graph. */
const cards = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      // How to install it isn't about them.
      [...document.querySelectorAll("main section:has(h2):not(:has(ol))")].map(
        (section) => [
          section.querySelector("h2")?.textContent,
          [
            ...section.querySelectorAll(
              ":scope > :is(p, button), :scope > div:not(.graph) p",
            ),
          ].map((line) => line.textContent?.replace(/\s+/g, " ").trim()),
        ],
      ),
    ),
  );

for (const person of people) {
  test(`matches the terminal app for someone who ${person.name}`, async ({ page }) => {
    test.slow();
    const { unit, guess_kcal } = person;
    await page.clock.setFixedTime(on(0));
    await setUp(page);

    /** Whether they'd logged eight weeks of food before their last weigh-in by then. */
    const isGuessOver = ({ last_weighed }: (typeof person.days)[number]) =>
      person.days.filter(
        ({ kcal_yesterday }, n) =>
          kcal_yesterday !== null && date(n - 1) < last_weighed,
      ).length >= 56;

    let accepted: {
      offer: Offer;
      given: (typeof person.days)[number];
      goal: string;
    } | null = null;
    for (const [n, now] of person.days.entries()) {
      const { goal, rate, floor_kcal } = person.settings.findLast(
        ({ day }) => day <= n,
      ) ?? {
        ...person.settings[0],
      };
      const aim = rate === null ? { goal } : { goal, rate };
      const plan = { kind: "own", ...aim, floor_kcal };
      const today: Entry = { date: date(n), weight_kg: now.weight_kg, kcal: null };
      const entries = now.weight_kg === null ? [] : [today];
      if (now.kcal_yesterday !== null) {
        const weight_kg = person.days[n - 1].weight_kg;
        entries.push({ date: date(n - 1), weight_kg, kcal: now.kcal_yesterday });
      }
      await page.clock.setFixedTime(on(n));
      await comeBack(page, entries, { unit, guess_kcal, plan });

      const { offer } = now;
      // The one difference. Until the three-week wait is over, the terminal app still shows
      // the figure, though it mostly follows what they've been eating.
      const waiting = guess_kcal === null && n < 21;
      const range = `between ${number(now.low)} and ${kcal(now.high)}.`;
      const shown: Record<string, string[]> = {
        "Trend weight": [
          `${number(now.trend_kg / (unit === "lb" ? 0.45359237 : 1), 1)} ${unit}`,
          ...(now.last_weighed === date(n)
            ? []
            : [`Your last weigh-in was on ${day(now.last_weighed)}.`]),
        ],
        TDEE: waiting
          ? [
              "TDEE is the calories you burn in a day. It needs three weeks of weight and food, because until then it mostly follows what you've been eating.",
              ...(now.tdee === null ? [] : [`So far, it's likely ${range}`]),
            ]
          : now.tdee === null
            ? ["This is roughly what you burn in a day. It needs some food logged."]
            : [
                kcal(now.tdee),
                `That's roughly what you burn in a day. It's likely ${range}`,
                ...(now.mostly_guess
                  ? [
                      "This is still mostly a guess. Weighing in and logging your food on more days will help.",
                    ]
                  : []),
                ...(now.mention
                  ? [
                      "On days you don't log, you seem to eat more or move less. Logging them would make this more accurate. Rough figures are fine if they aren't usually too low.",
                    ]
                  : []),
              ],
      };
      if (offer) {
        const end = day(later(offer.start, 6));
        shown[accepted ? "New weekly target" : "Your first weekly target"] = [
          `${kcal(offer.kcal)} a day`,
          ...(accepted
            ? [
                accepted.offer.kcal === offer.kcal
                  ? "That's the same as now."
                  : `It's ${kcal(accepted.offer.kcal)} now, and stays that until you accept this.`,
              ]
            : []),
          ...explained(offer, now.trend_kg, goal, unit),
          offer.start < offer.since
            ? `This is for the rest of the week, up to ${end}. The days before today keep the target they had.`
            : `This is from ${day(offer.start)} to ${end}.`,
          ...basedOn(now),
          "Accept",
        ];
      }
      if (accepted) {
        shown["This week's target"] = [
          `${kcal(now.target ?? 0)} a day`,
          ...(offer
            ? ["There's a new one to accept above."]
            : [
                ...explained(
                  accepted.offer,
                  accepted.given.trend_kg,
                  accepted.goal,
                  unit,
                ),
                `The next one is due on ${day(later(accepted.offer.start, 7))}.`,
              ]),
          ...basedOn(
            accepted.given,
            guess_kcal === null || isGuessOver(accepted.given) === isGuessOver(now),
          ),
        ];
      } else if (!offer) {
        shown["This week's target"] = [
          `The first one can start on Mon 26 January if you keep logging weight and food. That's ${21 - n === 1 ? "1 day" : `${21 - n} days`} from now.`,
          "If you know roughly what you burn a day, add it in settings and there's no wait.",
        ];
      }
      expect(await cards(page), date(n)).toEqual(shown);
      // The graph starts on the last three months.
      const back = on(n);
      back.setUTCMonth(back.getUTCMonth() - 3);
      const from = later(back.toISOString().slice(0, 10), 1);
      await expect
        .poll(() => marks(page, "cross"))
        .toBe(now.left_out.filter((left) => left >= from).length);

      if (offer && now.accepts) {
        await page.getByRole("button", { name: "Accept" }).click();
        await expect(
          page.getByText(`Accepted: ${kcal(offer.kcal)} a day.`),
        ).toBeVisible();
        const { weeks } = await database(page);
        expect(weeks.at(-1), date(n)).toEqual({
          ...offer,
          ...aim,
          floor_kcal,
          now: { date: now.last_weighed, trend_kg: expect.closeTo(now.trend_kg, 9) },
        });
        accepted = { offer, given: now, goal };
      }
    }
    await expect(card(page, "Trend weight")).toBeVisible();
  });
}
