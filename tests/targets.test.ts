import { expect, type Page, test } from "@playwright/test";
import { setUp } from "./app";

/**
 * The app doesn't show targets yet, so these ask its own modules, in the browser, what
 * it worked out from what's saved.
 */
test.use({ baseURL: "http://localhost:5173" });

const FIRST = Date.UTC(2026, 0, 5);
const on = (day: number) => new Date(FIRST + day * 864e5 + 432e5);
const date = (day: number) => on(day).toISOString().slice(0, 10);

type Entry = [date: string, logged: { weight_kg?: number; kcal?: number }];

const log = (page: Page, entries: Entry[]) =>
  page.evaluate(`
    import("/src/storage.ts").then(({ saveDays }) =>
      saveDays(new Map(${JSON.stringify(entries)})))
  `);

const targets = (page: Page, today: string) =>
  page.evaluate(`
    Promise.all(["storage", "model", "targets"].map((name) => import("/src/" + name + ".ts")))
      .then(async ([{ readAll }, { loadModel }, { findTargets }]) => {
        const { settings, days } = await readAll();
        return findTargets(await loadModel(), settings, days, "${today}");
      })
  `) as Promise<{
    kind: string;
    days?: number;
    until?: string;
    week?: { kcal: number };
  }>;

/** Partway through an 800 kcal diet, losing 1.5 kg a week from 95 kg. */
const crashDiet = (days: number): Entry[] =>
  Array.from({ length: days }, (_, day) => [
    date(day),
    { weight_kg: 95 - (day * 1.5) / 7 + (day % 2 ? 0.2 : -0.2), kcal: 800 },
  ]);

test("gives no targets for three weeks partway through an 800 kcal diet", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(0));
  await setUp(page, { weight: "95" });
  await expect(page.getByText("They can start on Mon 26 January")).toBeVisible();
  await log(page, crashDiet(22));
  for (let day = 0; day < 21; day++) {
    expect(await targets(page, date(day))).toEqual({
      kind: "waiting",
      days: 21 - day,
      until: "2026-01-26",
    });
  }
  const after = await targets(page, date(21));
  expect(after.kind).toBe("ready");
  expect(after.week?.kcal).toBeGreaterThanOrEqual(1500);

  await page.clock.setFixedTime(on(20));
  await page.reload();
  await expect(page.getByText("That's 1 day from now.")).toBeVisible();
  await page.clock.setFixedTime(on(21));
  await page.reload();
  await expect(page.getByText("There's enough here to work them out.")).toBeVisible();
});

for (const [goal, way] of [
  ["Lose weight", -1],
  ["Gain weight", 1],
] as const) {
  test(`gives targets straight away with a first guess: ${goal}`, async ({ page }) => {
    await page.clock.setFixedTime(on(0));
    await setUp(page, { goal, weight: "95", burn: "2600" });
    const found = await targets(page, date(0));
    // 0.5% of 95 kg a week is about 520 kcal a day.
    expect(found.week?.kcal).toBeCloseTo(2600 + (way * 0.475 * 7700) / 7, -1);
  });
}

test("doesn't count time away towards the three weeks", async ({ page }) => {
  await page.clock.setFixedTime(on(0));
  await setUp(page, { weight: "95" });
  await log(page, crashDiet(2));
  // The two days, and the six after them when they could still be logging.
  expect(await targets(page, date(60))).toMatchObject({ kind: "waiting", days: 13 });
  // Skipping weekends doesn't add to the wait.
  await log(
    page,
    crashDiet(21).filter((_, day) => day % 7 < 5),
  );
  expect((await targets(page, date(21))).kind).toBe("ready");
});

test("sets no targets with the supervision box ticked", async ({ page }) => {
  await page.clock.setFixedTime(on(0));
  await setUp(page, { weight: "95", burn: "2600", careTeam: "800" });
  await log(page, crashDiet(60));
  for (const day of [0, 21, 59]) {
    expect(await targets(page, date(day))).toEqual({ kind: "supervised", kcal: 800 });
  }
});

test("never sets a target below 1,200", async ({ page }) => {
  await page.clock.setFixedTime(on(0));
  await setUp(page, { weight: "95", burn: "900", floor: "1200" });
  expect((await targets(page, date(0))).week?.kcal).toBe(1200);

  // Made-up people of all sizes, some with a floor that setup would have refused.
  const lowest = await page.evaluate(`
    Promise.all(["model", "targets"].map((name) => import("/src/" + name + ".ts")))
      .then(async ([{ loadModel }, { findTargets }]) => {
        const model = await loadModel();
        const all = [];
        for (const goal of ["lose", "stay", "gain"])
          for (const rate of [0.25, 0.75, 5])
            for (const floor_kcal of [1, 800, 1200, 1500])
              for (const guess_kcal of [null, 500, 1500, 3000])
                for (const kg of [40, 90, 200])
                  for (const kcal of [0, 800, 1600]) {
                    const days = new Map(${JSON.stringify(
                      Array.from({ length: 40 }, (_, day) => date(day)),
                    )}.map((day, n) => [day, { weight_kg: kg * (1 - n / 1000), kcal }]));
                    const plan = { kind: "own", goal, floor_kcal, ...(goal === "stay" ? {} : { rate }) };
                    const found = findTargets(model, { unit: "kg", guess_kcal, plan }, days, "${date(40)}");
                    all.push(found.week.kcal - Math.max(1200, floor_kcal));
                  }
        return [all.length, Math.min(...all)];
      })
  `);
  expect(lowest).toEqual([1296, 0]);
});
