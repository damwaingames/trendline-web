import { expect, type Page, test } from "@playwright/test";
import {
  calories,
  card,
  comeBack,
  database,
  date,
  type Entry,
  offer,
  on,
  openDays,
  save,
  setUp,
  weight,
} from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

const target = (page: Page) => card(page, "This week's target");
const accept = (page: Page) => page.getByRole("button", { name: "Accept" });
const plan = (goal: string, floor_kcal = 1500, rate = 0.5) => ({
  unit: "kg",
  guess_kcal: 2600,
  plan: { kind: "own", goal, floor_kcal, ...(goal === "stay" ? {} : { rate }) },
});

/** Partway through an 800 kcal diet, losing 1.5 kg a week from 95 kg. */
const crashDiet = (days: number): Entry[] =>
  Array.from({ length: days }, (_, day) => ({
    date: date(day),
    weight_kg: 95 - (day * 1.5) / 7 + (day % 2 ? 0.2 : -0.2),
    kcal: 800,
  }));

test("gives no targets for three weeks partway through an 800 kcal diet", async ({
  page,
}) => {
  await setUp(page, { weight: "95" });
  await expect(target(page)).toContainText("The first one can start on Mon 26 January");
  const days = crashDiet(22);
  for (let day = 0; day < 21; day++) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page, days.slice(0, day + 1));
    await expect(target(page)).toContainText("Mon 26 January");
    await expect(target(page)).toContainText(
      day === 20 ? "That's 1 day from now." : `That's ${21 - day} days from now.`,
    );
    await expect(offer(page)).toBeHidden();
  }
  await page.clock.setFixedTime(on(21));
  await comeBack(page, days);
  await expect(offer(page)).toContainText("1,500 kcal a day");
  await expect(offer(page)).toContainText("This is your calorie floor.");
});

test("doesn't count time away towards the three weeks", async ({ page }) => {
  await setUp(page, { weight: "95" });
  await page.clock.setFixedTime(on(60));
  // The two days, and the six after them when they could still be logging.
  await comeBack(page, crashDiet(2));
  await expect(target(page)).toContainText("That's 13 days from now.");
  // Skipping weekends doesn't add to the wait.
  await page.clock.setFixedTime(on(21));
  await comeBack(
    page,
    crashDiet(21).filter((_, day) => day % 7 < 5),
  );
  await expect(offer(page)).toBeVisible();
});

test("sets no targets with the supervision box ticked, and hides any from before", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await accept(page).click();
  await expect(target(page)).toContainText("a day");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "medical supervision" }).check();
  await page.getByLabel("Daily target from your care team").fill("800");
  await save(page);

  const days = crashDiet(60);
  for (const day of [0, 21, 59]) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page, days.slice(0, day + 1));
    await expect(target(page).getByRole("paragraph")).toHaveText([
      "800 kcal a day",
      "This is from your care team. The app doesn't set any of its own.",
    ]);
    await expect(offer(page)).toBeHidden();
    await expect(card(page, "Trend weight")).toContainText(/\d kg/);
    await expect(card(page, "TDEE")).toContainText("It's likely between");
  }
  await expect(page.getByRole("slider")).toBeVisible();
});

test("never sets a target below 1,200", async ({ page }) => {
  test.slow();
  await setUp(page, { weight: "95", burn: "900", floor: "1200" });
  await expect(offer(page)).toContainText("1,200 kcal a day");
  await page.clock.setFixedTime(on(40));
  // Made-up people of all sizes, some with a floor that setup would have refused.
  for (const kg of [40, 200]) {
    for (const kcal of [0, 1600]) {
      const days = Array.from({ length: 41 }, (_, day) => ({
        date: date(day),
        weight_kg: kg * (1 - day / 1000),
        kcal,
      }));
      await comeBack(page, days);
      for (const goal of ["lose", "stay", "gain"]) {
        for (const floor of [1, 1200, 1500]) {
          for (const rate of [0.25, 5]) {
            for (const guess_kcal of [null, 500, 3000]) {
              await comeBack(page, [], { ...plan(goal, floor, rate), guess_kcal });
              const text = (await offer(page).textContent()) ?? "";
              const found = Number(
                /([\d,]+) kcal a day/.exec(text)?.[1].replace(",", ""),
              );
              expect(
                found,
                JSON.stringify({ kg, kcal, goal, floor, rate, guess_kcal }),
              ).toBeGreaterThanOrEqual(Math.max(1200, floor));
            }
          }
        }
      }
    }
  }
});

test("only saves a target once it's accepted, straight under the log until then", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  const names = () =>
    page
      .getByRole("region")
      .evaluateAll((all) =>
        all.map((one) => one.querySelector("h2")?.textContent ?? one.ariaLabel),
      );
  expect(await names()).toEqual([
    "Log",
    "Your first weekly target",
    "Trend weight",
    "TDEE",
  ]);
  await page.reload();
  await expect(offer(page)).toBeVisible();
  expect((await database(page)).weeks).toEqual([]);

  await accept(page).click();
  await expect(page.getByText("Accepted: 2,078 kcal a day.")).toBeFocused();
  await expect(offer(page)).toBeHidden();
  expect(await names()).toEqual(["Log", "Trend weight", "This week's target", "TDEE"]);
  await page.reload();
  await expect(target(page)).toContainText("2,078 kcal a day");
  await expect(offer(page)).toBeHidden();
});

test("offers a new target when settings change, and past days keep theirs", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await accept(page).click();
  await expect(offer(page)).toBeHidden();
  await page.clock.setFixedTime(on(3));
  await comeBack(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "0.25% a week" }).check();
  await save(page);
  await expect(offer(page)).toContainText("It's 2,078 kcal now");
  await expect(offer(page)).toContainText("2,339 kcal a day");
  await expect(offer(page)).toContainText(
    "This is for the rest of the week, up to Sun 11 January. The days before today keep the target they had.",
  );
  await accept(page).click();
  await expect(target(page)).toContainText("2,339 kcal a day");
  expect((await database(page)).weeks).toMatchObject([
    {
      start: date(0),
      since: date(3),
      rate: 0.25,
      days: [2078, 2078, 2078, 2339, 2339, 2339, 2339],
    },
  ]);
});

test("doesn't save a target that isn't the one they can see", async ({
  page,
  context,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  // Left open past midnight.
  await page.clock.setFixedTime(on(1));
  await accept(page).click();
  await expect(page.getByText("This has changed since you opened it.")).toBeFocused();
  await expect(offer(page)).toContainText("from Tue 6 January to Mon 12 January");
  expect((await database(page)).weeks).toEqual([]);

  const other = await context.newPage();
  await other.clock.setFixedTime(on(1));
  await other.goto("/");
  await accept(other).click();
  await expect(other.getByText("Accepted:")).toBeVisible();
  await accept(page).click();
  await expect(page.getByText("There's nothing to accept any more.")).toBeFocused();
  expect((await database(page)).weeks).toHaveLength(1);
});

test("doesn't move typed entries to the next day when a target is accepted", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await calories(page).fill("2100");
  await page.clock.setFixedTime(on(1));
  await accept(page).click();
  await expect(page.getByText("Save or clear what you've typed above")).toBeFocused();
  await expect(page.getByText("Calories yesterday, Sun 4 January")).toBeVisible();
  await calories(page).fill("");
  await accept(page).click();
  await expect(weight(page)).toHaveValue("");
  await expect(offer(page)).toBeVisible();
});

test("keeps showing the last target until the next one is accepted", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await accept(page).click();
  await expect(target(page)).toContainText("The next one is due on Mon 12 January.");
  await page.clock.setFixedTime(on(6));
  await comeBack(page);
  await expect(offer(page)).toBeHidden();
  await page.clock.setFixedTime(on(7));
  await comeBack(page);
  await expect(offer(page)).toBeVisible();
  await expect(target(page)).toContainText("2,078 kcal a day");
});

test("needs a weigh-in", async ({ page }) => {
  await setUp(page, { burn: "2600" });
  await openDays(page);
  await page.getByRole("button", { name: /Mon 5 January/ }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  for (const name of ["Trend weight", "This week's target"]) {
    await expect(card(page, name)).toContainText("This needs at least one weigh-in.");
  }
  await expect(card(page, "TDEE")).toContainText("It needs at least one weigh-in.");
});

test("replaces a week that starts after today, if they've flown west since", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(1));
  await setUp(page, { weight: "95", burn: "2600" });
  await accept(page).click();
  await expect(offer(page)).toBeHidden();
  await page.clock.setFixedTime(on(0));
  await comeBack(page, [], plan("gain"));
  await expect(offer(page)).toContainText("from Mon 5 January to Sun 11 January");
  await accept(page).click();
  await expect(page.getByText("Accepted:")).toBeVisible();
  expect((await database(page)).weeks).toMatchObject([
    { start: date(0), goal: "gain" },
  ]);
});
