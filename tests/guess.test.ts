import { expect, test } from "@playwright/test";
import { begin, date, offer, on, problems } from "./app";

/** Food every day before the last, and a weigh-in on the days that `weighs` says. */
const history = (last: number, weighs = (_: number) => true) =>
  Array.from({ length: last + 1 }, (_, n) => ({
    date: date(n),
    weight_kg: weighs(n) ? 82 - n * 0.05 + (n % 3) * 0.3 : null,
    kcal: n === last ? null : 2050 + (n % 5) * 90,
  }));

test("still has targets once the guess stops, for someone who rarely weighs in", async ({
  page,
}) => {
  // They've only logged weight and food in the same week for 14 days.
  await page.clock.setFixedTime(on(60));
  const targetWith = async (guess_kcal: number | null) => {
    await begin(
      page,
      history(60, (n) => n % 30 === 0),
      { guess_kcal },
    );
    await expect(offer(page)).toBeVisible();
    return offer(page).innerText();
  };
  expect(await targetWith(3300)).toBe(await targetWith(null));
});

test("only counts what was logged by then for a past week", async ({ page }) => {
  // They'd weighed in twice by then, and most days since day 90.
  const days = history(100, (n) => n === 0 || n === 40 || n > 90);
  await page.clock.setFixedTime(on(100));
  await begin(page, days);
  await page.goto("/#week");
  await page.getByLabel("First day of the week").fill(date(40));
  await page.getByRole("button", { name: "Work it out" }).click();
  await expect(problems(page)).toContainText("three weeks");
});

test("says in settings once the guess isn't used", async ({ page }) => {
  await page.clock.setFixedTime(on(56));
  const box = page.getByLabel("Roughly what you burn a day");
  for (const last of [55, 56]) {
    await begin(page, history(last), { guess_kcal: 2500 });
    await page.goto("/#settings");
    await expect(box).toHaveValue("2500");
    const says = expect(box);
    await (last < 56 ? says.not : says).toHaveAccessibleDescription(/isn't used now/);
  }
});
