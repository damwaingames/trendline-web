import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  csv,
  date,
  dialog,
  download,
  importPicker,
  on,
  openBackup,
  openDays,
  openImport,
  problems,
  setUp,
  weight,
} from "./app";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(0)));

/** What a screen reader is told, apart from where focus is. */
const announced = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });

test("announces what's wrong when Enter is pressed in the field that's wrong", async ({
  page,
}) => {
  await setUp(page);
  await weight(page).fill("abc");
  await weight(page).press("Enter");
  await expect(weight(page)).toBeFocused();
  await expect(announced(page)).toHaveText(await problems(page).innerText());
  // It has to go for the same thing to be announced again.
  await weight(page).fill("abcd");
  await expect(announced(page)).toHaveCount(0);
  await weight(page).press("Enter");
  await expect(announced(page)).toHaveCount(1);
});

test("announces the same mistake again after it's changed in settings", async ({
  page,
}) => {
  await setUp(page);
  await page.goto("/#settings");
  const floor = page.getByLabel("Calorie floor");
  for (const wrong of ["5", "6"]) {
    await floor.fill(wrong);
    await expect(announced(page)).toHaveCount(0);
    await floor.press("Enter");
    await expect(announced(page)).toHaveCount(1);
  }
});

test("announces that a choice is missing in setup, until one is made", async ({
  page,
}) => {
  await page.goto("/");
  await weight(page).fill("80");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(announced(page)).toHaveText(await problems(page).innerText());
  await page.getByRole("radio", { name: "Stay about the same" }).check();
  await expect(announced(page)).toHaveCount(0);
});

/** Every message that's put behind an open dialog, where a screen reader ignores it. */
async function watchBehindDialogs(page: Page) {
  await page.evaluate(() => {
    const behind: string[] = [];
    Object.assign(window, { behind });
    new MutationObserver(() => {
      const open = document.querySelector("dialog:modal");
      if (!open) return;
      for (const message of document.querySelectorAll("[role=status]")) {
        const text = message.textContent?.trim();
        if (text && !open.contains(message)) behind.push(text);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { behind: string[] }).behind);
}

test("says a day is saved or removed once its dialog has closed", async ({ page }) => {
  await setUp(page);
  const behind = await watchBehindDialogs(page);
  await page.getByRole("button", { name: "Log another day" }).click();
  await dialog(page).getByLabel("Day").fill(date(-4));
  await dialog(page).getByLabel("Weight").fill("80.8");
  await dialog(page).getByLabel("Weight").press("Enter");
  await expect(announced(page)).toHaveText(/Thu 1 January/);

  await openDays(page);
  await page.getByRole("button", { name: "Log another day" }).click();
  await dialog(page).getByLabel("Day").fill(date(-3));
  await dialog(page).getByLabel("Weight").fill("80.9");
  await dialog(page).getByLabel("Weight").press("Enter");
  await expect(announced(page)).toHaveText(/Fri 2 January/);
  await card(page, "Logged days")
    .getByRole("button", { name: "Fri 2 January" })
    .click();
  await expect(announced(page)).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(announced(page)).toHaveText(/Fri 2 January/);
  expect(await behind()).toEqual([]);
});

const entries = (count: number) =>
  Array.from({ length: count }, (_, day) => ({
    date: date(day - count),
    weight_kg: 80,
    kcal: 2100,
  }));

test("moves to the first of the days that Show more adds", async ({ page }) => {
  await begin(page, entries(31));
  await openDays(page);
  await page.getByRole("button", { name: "Show more" }).press("Enter");
  await expect(page.getByRole("button", { name: "Fri 5 December 2025" })).toBeFocused();
});

test("moves to the first of the weeks that Show more adds", async ({ page }) => {
  // Three weeks before the first one, then 31 that are over.
  await begin(page, entries(34 * 7));
  await page.goto("/#past");
  await page.getByRole("button", { name: "Show the weeks" }).click();
  const weeks = card(page, "Week by week").getByRole("heading", { level: 3 });
  await expect(weeks).toHaveCount(30);
  await page.getByRole("button", { name: "Show more" }).press("Enter");
  await expect(weeks.nth(30)).toBeFocused();
});

test("says what changed on the page about past weeks, once the dialog has closed", async ({
  page,
}) => {
  await begin(page, entries(6 * 7));
  await page.goto("/#past");
  await page.getByRole("button", { name: "Show the weeks" }).click();
  const behind = await watchBehindDialogs(page);
  await page.getByRole("button", { name: "Add a change" }).click();
  await dialog(page).getByLabel("From", { exact: true }).fill(date(-10));
  await dialog(page).getByRole("radio", { name: "Stay about the same" }).check();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(announced(page)).toHaveText(/Fri 26 December 2025.*Show the weeks/);
  await page.getByRole("button", { name: "Change", exact: true }).first().click();
  await dialog(page).getByRole("radio", { name: "Gain weight" }).check();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(announced(page)).toHaveText(/gain/);
  expect(await behind()).toEqual([]);
  await page.getByRole("button", { name: "Show the weeks" }).click();
  await expect(announced(page)).toHaveCount(0);
});

test("says so each time a backup is saved", async ({ page }) => {
  await setUp(page);
  await openBackup(page);
  await download(page);
  const said = announced(page);
  await expect(said).toHaveCount(1);
  const again = said.evaluate(
    (status) =>
      new Promise<void>((resolve) => {
        new MutationObserver(() => {
          if (status.textContent) resolve();
        }).observe(status, { childList: true, characterData: true, subtree: true });
      }),
  );
  await download(page);
  await again;
});

test("has a different title in the browser for each page", async ({ page }) => {
  await setUp(page);
  await expect(page).toHaveTitle("trendline");
  const titles = new Set<string>();
  for (const name of ["days", "settings", "backup", "import", "past"]) {
    await page.goto(`/#${name}`);
    const heading = await page.getByRole("heading", { level: 1 }).innerText();
    await expect(page).toHaveTitle(`${heading} – trendline`);
    titles.add(heading);
  }
  expect(titles.size).toBe(5);
});

test("asks about body fat with only a keyboard, and announces what's wrong", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  await importPicker(page).setInputFiles(
    csv(`date,body_fat\n${date(-3)},30\n${date(-1)},31`),
  );
  const next = page.getByRole("button", { name: "Next" });
  await expect(
    page.getByRole("region", { name: /^Where did .* 2 readings, from Fri 2 January/ }),
  ).toBeFocused();
  await next.press("Enter");
  await expect(announced(page)).toHaveText(await problems(page).innerText());
  await expect(page.getByRole("radio", { name: "A scale" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(announced(page)).toHaveCount(0);
  const until = page.getByLabel("Up to and including");
  await until.fill(date(-4));
  await until.press("Enter");
  await expect(until).toBeFocused();
  await expect(announced(page)).toHaveText(await problems(page).innerText());
  await until.fill(date(-1));
  await until.press("Enter");
  await expect(page.getByRole("region", { name: /^Import this file/ })).toBeFocused();
});
