import { expect, type Page } from "@playwright/test";

export const weight = (page: Page) => page.getByLabel("Weight today");
export const calories = (page: Page) => page.getByLabel("Calories yesterday");
export const save = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true }).click();
export const logged = (page: Page) => page.getByRole("listitem");
export const dialog = (page: Page) => page.getByRole("dialog");
/** As if they'd come back to a page that was left open. */
export const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
export const problems = (page: Page) => page.locator(".problem:not(:empty)");

interface Answers {
  goal?: "Lose weight" | "Gain weight";
  unit?: "kg" | "lb";
  weight?: string;
  burn?: string;
  floor?: string;
  careTeam?: string;
}

/** Fills in setup without starting. They want to lose 0.5% a week, unless it says. */
export async function fillIn(page: Page, answers: Answers = {}) {
  await page.getByRole("radio", { name: answers.unit ?? "kg", exact: true }).check();
  await page.getByLabel("Weight today").fill(answers.weight ?? "80.4");
  await page.getByLabel("Roughly what you burn").fill(answers.burn ?? "");
  if (answers.careTeam) {
    await page.getByRole("checkbox", { name: "medical supervision" }).check();
    await page.getByLabel("Daily target from your care team").fill(answers.careTeam);
    return;
  }
  await page.getByRole("radio", { name: answers.goal ?? "Lose weight" }).check();
  await page.getByRole("radio", { name: "0.5% a week" }).check();
  if (answers.floor) await page.getByLabel("Calorie floor").fill(answers.floor);
}

export const start = (page: Page) =>
  page.getByRole("button", { name: "Start" }).click();

export async function setUp(page: Page, answers: Answers = {}) {
  await page.goto("/");
  await fillIn(page, answers);
  await start(page);
  await expect(page.getByRole("heading", { name: "Logged days" })).toBeVisible();
}

/** What's in the database, whatever the app shows. */
export const database = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ version: number; days: unknown[]; settings: unknown[] }>(
        (resolve, reject) => {
          const request = indexedDB.open("trendline");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const { result } = request;
            const transaction = result.transaction(["days", "settings"]);
            const days = transaction.objectStore("days").getAll();
            const settings = transaction.objectStore("settings").getAll();
            transaction.oncomplete = () => {
              result.close();
              resolve({
                version: result.version,
                days: days.result,
                settings: settings.result,
              });
            };
          };
        },
      ),
  );
