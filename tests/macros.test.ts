import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  comeBack,
  database,
  type Entry,
  offer,
  on,
  type untouched,
} from "./app";

/** The numbers are what the terminal app shows them. See scripts/macros.py. */
interface Visit {
  day: number;
  settings: typeof untouched;
  accepts: boolean;
  days: Entry[];
  is_new: boolean;
  kcal: number;
  now: object;
  fibre: string | null;
  macros: {
    protein: string;
    fat: string;
    carbs: string;
    without_carbs: boolean[];
    fibre_takes_all: boolean;
  } | null;
  basis: {
    method: "dexa" | "eye" | "scale" | "goal weight";
    device: string;
    day: string | null;
    kg: string;
    range: string | null;
    /** It's from before their first weigh-in. */
    early: boolean;
  } | null;
  goals: { kind: "weight" | "bmi" | "body fat"; milestone: boolean; weight: string }[];
}
interface Person {
  name: string;
  unit: "kg" | "lb";
  plan: object;
  visits: Visit[];
}

const file = new URL("macros.json", import.meta.url);
const { people }: { people: Person[] } = JSON.parse(readFileSync(file, "utf8"));

/** "Mon 5 January", with the year if it isn't 2026. */
const showDay = (day: string) =>
  new Date(day)
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: day.startsWith("2026") ? undefined : "numeric",
    })
    .replace(",", "");

const NEEDS = {
  weight: "",
  bmi: "Needs your height, in settings",
  "body fat": "Needs a DEXA, a recent scale reading or an estimate",
};
/** What the card for goals has: each one that's set, even if it can't be worked out. */
function goalsIn({ settings: { goals }, goals: found, basis }: Visit, unit: string) {
  const { bmi, body_fat, weight_kg } = goals as {
    weight_kg: number | null;
    bmi: number | null;
    body_fat: { low: number; high: number } | null;
  };
  const range = body_fat && [...new Set([body_fat.low, body_fat.high])].join(" to ");
  const names = {
    weight: weight_kg && "weight",
    bmi: bmi && `BMI of ${bmi}`,
    "body fat": range && `body fat of ${range}%`,
  };
  const rows: Record<string, string> = {};
  for (const kind of ["weight", "bmi", "body fat"] as const) {
    if (!names[kind]) continue;
    const goal = found.find((goal) => goal.kind === kind);
    const isMilestone = kind !== "body fat" && body_fat !== null;
    if (goal) expect(goal.milestone).toBe(isMilestone);
    const unreached = basis && kind === "body fat";
    rows[`${isMilestone ? "Milestone" : "Goal"} ${names[kind]}`] = goal
      ? `${goal.weight} ${unit}`
      : unreached
        ? "Can't be worked out, as 15 to 25% of what you lose or gain isn't fat"
        : NEEDS[kind];
  }
  return rows;
}

/** Each name in a card's list of macros, and what it says beside it. */
const listed = (where: Locator) =>
  where
    .locator("dl > div")
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => [
          row.querySelector("dt")?.textContent,
          row.querySelector("dd")?.textContent,
        ]),
      ),
    );

/** What each of these comes to, as it's written beside its name. */
const rowsFor = ({ macros, fibre }: Pick<Visit, "macros" | "fibre">) => ({
  ...(macros && {
    Protein: `${macros.protein} g`,
    Fat: `${macros.fat} g or more`,
    Carbs: `at most ${macros.carbs} g`,
  }),
  ...(fibre && { Fibre: `${fibre} g or more` }),
});

async function checkBasis(where: Locator, { basis, macros }: Visit, unit: string) {
  if (!basis || !macros) return;
  const details = where.getByRole("group");
  const name = {
    dexa: "DEXA",
    eye: "estimate",
    scale: "scale",
    "goal weight": "goal weight",
  };
  await details.getByText(`Based on your TDEE and ${name[basis.method]}`).click();
  const ends = basis.range?.includes(" to ") ? ` (${basis.range} ${unit})` : "";
  await expect(details).toContainText(
    basis.method === "goal weight"
      ? `for your goal weight, ${basis.kg} ${unit}`
      : `about ${basis.kg} ${unit}${ends}. `,
  );
  if (basis.day) await expect(details).toContainText(showDay(basis.day));
  await expect(details.getByText("before your first weigh-in")).toHaveCount(
    basis.early ? 1 : 0,
  );
  const alone = macros.without_carbs.filter(Boolean).length;
  const all = macros.fibre_takes_all ? "protein, fat and fibre" : "protein and fat";
  await expect(where.getByText("alone use up")).toContainText(
    alone ? [new RegExp(`${all} alone use up`, "i")] : [],
  );
  await expect(where.getByText("At the top of your protein range")).toHaveCount(
    alone === 1 ? 1 : 0,
  );
}

const target = (page: Page) => card(page, "This week's target");
const update = (page: Page) =>
  page.getByRole("region", { name: /these would be:$|^You can have these/ });

for (const { name, unit, plan, visits } of people) {
  test(`matches the terminal app for someone who ${name}`, async ({ page }) => {
    await page.clock.setFixedTime(on(visits[0].day));
    await begin(page, visits[0].days, { unit, plan });
    let kept: Visit | null = null;
    for (const visit of visits) {
      await page.clock.setFixedTime(on(visit.day));
      await comeBack(page, visit.days, { unit, plan, ...visit.settings });
      const kcal = `${visit.kcal.toLocaleString("en-GB")} kcal a day`;
      expect(await listed(card(page, "Goals"))).toEqual(goalsIn(visit, unit));
      if (visit.is_new) {
        await expect(offer(page)).toContainText(kcal);
        expect(await listed(offer(page))).toEqual(rowsFor(visit));
        await checkBasis(offer(page), visit, unit);
      } else {
        await expect(offer(page)).toBeHidden();
        await expect(target(page)).toContainText(kcal);
      }
      // What they've accepted stays as it was.
      if (kept) {
        expect(await listed(target(page).locator("> div").first())).toEqual(
          rowsFor(kept),
        );
      }
      const isNews = !visit.is_new && kept !== null && hasNews(kept, visit);
      await expect(update(page)).toHaveCount(isNews ? 1 : 0);
      if (isNews) {
        expect(await listed(update(page))).toEqual(rowsFor(visit));
        // It only says that the source changed if something better than an estimate is used.
        const isBetter = /^(dexa|scale)$/.test(visit.basis?.method ?? "");
        await expect(update(page).getByText(/Body fat now comes/)).toHaveCount(
          kept?.basis?.method === "eye" && isBetter ? 1 : 0,
        );
        await checkBasis(update(page), visit, unit);
      }
      if (!visit.accepts || !(visit.is_new || isNews)) continue;
      const before = (await database(page)).weeks.at(-1);
      if (visit.is_new) await page.getByRole("button", { name: "Accept" }).click();
      else await update(page).getByRole("button").click();
      kept = visit;
      await expect(update(page)).toHaveCount(0);
      await expect(page.getByText(/^(Accepted|Updated): /)).toBeFocused();
      expect(await listed(target(page).locator("> div").first())).toEqual(
        rowsFor(visit),
      );
      const { now, macros, fibre_g, ...week } = (await database(page)).weeks.at(
        -1,
      ) as Record<string, unknown>;
      expect(now).toEqual(visit.now);
      if (!visit.is_new) {
        const { now, macros, fibre_g, ...old } = before as Record<string, unknown>;
        expect(week).toEqual(old);
      }
    }
  });
}

/** Whether there are different numbers to show, apart from what scales say, which moves most days. */
function hasNews(kept: Visit, now: Visit) {
  if (!now.macros && !now.fibre) return false;
  if (JSON.stringify(rowsFor(kept)) === JSON.stringify(rowsFor(now))) return false;
  const fromScale = [kept, now].map(({ basis, settings }) => {
    const { protein, fat_floor, fibre_g, carb_style } = settings.macros;
    return basis?.method === "scale"
      ? JSON.stringify([protein, fat_floor, fibre_g, carb_style])
      : null;
  });
  return fromScale[0] === null || fromScale[0] !== fromScale[1];
}

test("works out macros for a week accepted in 0.8.0 from the trend it was given with", async ({
  page,
}) => {
  const { unit, plan, visits } = people.filter(({ name }) =>
    name.includes("before weighing themselves"),
  )[0];
  const [first, given, weighed] = visits;
  await page.clock.setFixedTime(on(first.day));
  await begin(page, first.days, { unit, plan });
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  await page.clock.setFixedTime(on(given.day));
  await comeBack(page, given.days, { unit, plan, ...given.settings });
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  // What 0.8.0 saved for it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline");
        request.onsuccess = () => {
          const weeks = request.result
            .transaction("weeks", "readwrite")
            .objectStore("weeks");
          weeks.getAll().onsuccess = (event) => {
            for (const week of (event.target as IDBRequest).result) {
              const { now, macros, fibre_g, ...old } = week;
              weeks.put(old);
            }
          };
          weeks.transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
  );
  await comeBack(page, weighed.days);
  await expect(update(page)).toBeVisible();
  expect(await listed(update(page))).toEqual(rowsFor(weighed));
  await checkBasis(update(page), weighed, unit);
  await update(page).getByRole("button").click();
  await expect(page.getByText(/^Updated: /)).toBeFocused();
  const week = (await database(page)).weeks.at(-1);
  expect(week).toMatchObject({ kcal: weighed.kcal, now: weighed.now });
});
