import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  calories,
  card,
  comeBack,
  database,
  date,
  type Entry,
  hold,
  isHeld,
  offer,
  on,
  openDays,
  restore,
  save,
  setUp,
  slowDatabase,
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

for (const careTeam of [undefined, "800"]) {
  test(`doesn't take what they eat for what they burn in the first three weeks${
    careTeam ? ", when supervised" : ""
  }`, async ({ page }) => {
    await setUp(page, { weight: "95", careTeam });
    const tdee = card(page, "TDEE").getByRole("paragraph");
    const needs =
      "TDEE is the calories you burn in a day. It needs three weeks of weight and food, because until then it mostly follows what you've been eating.";
    await expect(tdee).toHaveText(needs);
    const days = crashDiet(22);
    for (const day of [1, 20]) {
      await page.clock.setFixedTime(on(day));
      await comeBack(page, days.slice(0, day + 1));
      const low = day === 1 ? "0" : "[\\d,]+";
      await expect(tdee).toHaveText([
        needs,
        new RegExp(`^So far, it's likely between ${low} and [\\d,]+ kcal\\.$`),
      ]);
      await expect(offer(page)).toBeHidden();
    }
    await page.clock.setFixedTime(on(21));
    await comeBack(page, days);
    await expect(tdee.first()).toHaveText(/^[\d,]+ kcal$/);
    await expect(tdee.nth(1)).toContainText("That's roughly what you burn in a day.");
    await expect(offer(page)).toBeVisible({ visible: !careTeam });
  });
}

test("only counts days with both weight and food in the last week", async ({
  page,
}) => {
  await setUp(page, { weight: "95" });
  await page.clock.setFixedTime(on(30));
  const days = crashDiet(30);
  await comeBack(
    page,
    days.map((day) => ({ ...day, kcal: null })),
  );
  await expect(target(page)).toContainText("That's 21 days from now.");
  await comeBack(
    page,
    days.map((day, n) => ({ ...day, weight_kg: n ? null : day.weight_kg })),
  );
  // The week after the only weigh-in.
  await expect(target(page)).toContainText("That's 14 days from now.");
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

test("accepts a target that looks the same, if a weigh-in was saved just before", async ({
  page,
}) => {
  const days = Array.from({ length: 29 }, (_, n) => ({
    date: date(n - 28),
    weight_kg: 80,
    kcal: n === 28 ? null : 2300,
  }));
  await begin(page, days);
  await expect(offer(page)).toBeVisible();
  // As if it's saved while they press the button, or in another tab.
  await page.evaluate(
    (day) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline");
        request.onsuccess = () => {
          const transaction = request.result.transaction("days", "readwrite");
          transaction.objectStore("days").put(day);
          transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
    { ...days[28], weight_kg: 80.001 },
  );
  await accept(page).click();
  await expect(page.getByText(/^Accepted: /)).toBeFocused();
  expect((await database(page)).weeks).toMatchObject([
    { now: { date: date(0), trend_kg: expect.not.closeTo(80, 6) } },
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

test("ignores Accept while it's still saving", async ({ page }) => {
  await slowDatabase(page);
  await setUp(page, { weight: "95", burn: "2600" });
  await hold(page, "readwrite");
  await accept(page).click();
  await isHeld(page, "readwrite");
  // Once it's saved, it reads everything again.
  await hold(page, "readonly");
  await isHeld(page, "readonly");
  await accept(page).click();
  await hold(page);
  await expect(offer(page)).toBeHidden();
  await comeBack(page);
  await expect(page.getByText("Accepted: 2,078 kcal a day.")).toBeFocused();
});

test("says when a target couldn't be saved", async ({ page }) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    // What a browser does when it's out of room.
    IDBObjectStore.prototype.put = function (value) {
      const request = put.call(this, value);
      this.transaction.abort();
      return request;
    };
  });
  await accept(page).click();
  await expect(page.getByText("This couldn't be saved. Try again.")).toBeFocused();
  await expect(offer(page)).toBeVisible();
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
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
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

test("stays in this week after flying west, with another that starts tomorrow", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(1));
  await setUp(page, { weight: "95", burn: "2600" });
  await accept(page).click();
  await expect(offer(page)).toBeHidden();
  await page.clock.setFixedTime(on(8));
  await comeBack(page, [], plan("lose", 1500, 0.25));
  await accept(page).click();
  await expect(target(page)).toContainText("2,228 kcal a day");

  await page.clock.setFixedTime(on(7));
  await comeBack(page);
  // The rate isn't what it was for this week, though it is for tomorrow's.
  await expect(offer(page)).toContainText("It's 2,078 kcal now");
  await expect(offer(page)).toContainText("the rest of the week, up to Mon 12 January");
  await expect(target(page)).toContainText("2,078 kcal a day");
});

test("ignores a target accepted while the date was a month ahead", async ({ page }) => {
  await page.clock.setFixedTime(on(30));
  await setUp(page, { burn: "2500" });
  await accept(page).click();
  await expect(target(page)).toContainText("The next one is due on Wed 11 February.");

  await page.clock.setFixedTime(on(1));
  await comeBack(page);
  await weight(page).fill("80.2");
  await save(page);
  await expect(offer(page)).toContainText("Your first weekly target");
  await expect(offer(page)).toContainText("from Tue 6 January to Mon 12 January");
  await expect(target(page)).toBeHidden();
  await accept(page).click();
  await expect(target(page)).toContainText("The next one is due on Tue 13 January.");
  // The wrong one has gone, so it can't come back in February.
  expect((await database(page)).weeks).toMatchObject([
    { start: date(1), since: date(1) },
  ]);
  await page.clock.setFixedTime(on(8));
  await comeBack(page);
  await expect(offer(page)).toContainText("from Tue 13 January to Mon 19 January");
});

const given = (start: number, since: number, kcal = 2000) => ({
  goal: "lose",
  rate: 0.5,
  start: date(start),
  since: date(since),
  kcal,
  days: Array(7).fill(kcal),
  floor_kcal: 1500,
  limit: null,
  without_kcal: kcal,
  change_kg: -0.4,
});
const backup = (weeks: object[]) => ({
  app: "trendline",
  format: 1,
  made: date(0),
  settings: plan("lose"),
  days: [{ date: date(0), weight_kg: 95, kcal: 2500 }],
  weeks,
});

test("ignores a target offered again after the date was corrected, whatever the day", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(1));
  const [real, again] = [given(-7, -7, 2050), given(30, 1, 3000)];
  await restore(page, backup([real, again]));
  // Backups still have it.
  expect((await database(page)).weeks).toEqual([real, again]);
  // On the last two, it's the week that today is in, or a day or two after it.
  for (const day of [1, 20, 29, 31]) {
    await page.clock.setFixedTime(on(day));
    await comeBack(page);
    await expect(offer(page), date(day)).toContainText("It's 2,050 kcal now");
    await expect(target(page), date(day)).toContainText("2,050 kcal a day");
  }
  await page.clock.setFixedTime(on(1));
  await comeBack(page);
  await expect(offer(page)).toContainText("from Tue 6 January to Mon 12 January");
  await accept(page).click();
  await expect(page.getByText("Accepted:")).toBeVisible();
  // The real one stays.
  expect((await database(page)).weeks).toMatchObject([
    { start: date(-7), kcal: 2050 },
    { start: date(1), since: date(1) },
  ]);
});

test("replaces this week's target if it was given on a day that hasn't come", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(0));
  await restore(page, backup([given(0, 5, 3000)]));
  await expect(offer(page)).toContainText("Your first weekly target");
  await accept(page).click();
  await expect(target(page)).toContainText("The next one is due on Mon 12 January.");
  expect((await database(page)).weeks).toMatchObject([
    { start: date(0), since: date(0), kcal: 2078 },
  ]);
});

for (const [ahead, says] of [
  [2, "from Wed 7 January to Tue 13 January"],
  [3, "from Mon 5 January to Sun 11 January"],
] as const) {
  test(`${ahead === 2 ? "allows for" : "doesn't allow for"} a week that starts ${ahead} days ahead`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(on(0));
    await restore(page, backup([given(ahead, ahead)]));
    await expect(offer(page)).toContainText(says);
  });
}

const unlogged = (page: Page) =>
  card(page, "TDEE").getByText("On days you don't log, you seem to eat more");

/** Burning 2,600 kcal and logging 2,100, except on days when they eat 6,000 and don't. */
function eatsMore(days: number, on: (day: number) => boolean): Entry[] {
  let kg = 95;
  return Array.from({ length: days }, (_, day) => {
    const weight_kg = Math.round(kg * 100) / 100;
    kg += ((on(day) ? 6000 : 2100) - 2600) / 7700;
    return { date: date(day), weight_kg, kcal: on(day) ? null : 2100 };
  });
}

test("counts food logged since the last weigh-in as logging lately", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  await page.clock.setFixedTime(on(63));
  // Nothing's logged in the last week until after the last weigh-in, on day 58.
  const days = eatsMore(63, (day) =>
    day < 56 ? day >= 28 && day % 7 > 4 : day < 59,
  ).map((day, n) => (n > 58 ? { ...day, weight_kg: null } : day));
  await comeBack(page, days.slice(0, 59));
  await expect(card(page, "TDEE")).toContainText("roughly what you burn");
  await expect(unlogged(page)).toBeHidden();
  await comeBack(page, days.slice(59));
  await expect(unlogged(page)).toBeVisible();
});

test("mentions unlogged days once, even if that was partway through a week", async ({
  page,
}) => {
  await setUp(page, { weight: "95", burn: "2600" });
  // Two days a week, apart from days 56 to 62. So on day 84 it isn't true of all of the
  // last four weeks, and by day 88 it is.
  const days = eatsMore(92, (day) => day % 7 < 2 && (day < 56 || day > 62));
  const until = async (day: number, settings?: object) => {
    await page.clock.setFixedTime(on(day));
    const today = { ...days[day], kcal: null };
    await comeBack(page, [...days.slice(0, day), today], settings);
  };
  await until(84);
  await expect(unlogged(page)).toBeHidden();
  await accept(page).click();
  await expect(offer(page)).toBeHidden();
  await until(88, plan("lose", 1500, 0.25));
  await expect(offer(page)).toContainText("the rest of the week");
  await expect(unlogged(page)).toBeVisible();
  await accept(page).click();
  await expect(offer(page)).toBeHidden();
  await until(91);
  await expect(offer(page)).toBeVisible();
  await expect(unlogged(page)).toBeHidden();
});
