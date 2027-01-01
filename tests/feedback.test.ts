import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { load } from "trendline-core";
import {
  begin,
  download,
  type Entry,
  noCalendar,
  own,
  restore,
  untouched,
} from "./app";

/** What the terminal app writes for each of them. See scripts/feedback.py. */
interface Person {
  name: string;
  unit: "kg" | "lb";
  weight_kg: (number | null)[];
  kcal: (number | null)[];
  file?: string;
  says?: string;
}
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const { first_day, people }: { first_day: string; people: Person[] } = JSON.parse(
  read("feedback.json"),
);
const { version } = JSON.parse(read("../package.json"));

const dayAt = (n: number) =>
  new Date(Date.parse(first_day) + n * 864e5).toISOString().slice(0, 10);
const entriesOf = ({ weight_kg, kcal }: Person): Entry[] =>
  weight_kg
    .map((kg, n) => ({ date: dayAt(n), weight_kg: kg, kcal: kcal[n] }))
    .filter(({ weight_kg, kcal }) => weight_kg !== null || kcal !== null);
/** The terminal app's, with this app and its version in it. */
const fileFor = ({ file = "" }: Person) =>
  file.replace('version = "0.7.0"', `version = "trendline-web ${version}"`);

const contents = (page: Page) => page.locator("pre");
async function shown(page: Page) {
  await expect(contents(page)).toBeVisible();
  return contents(page).textContent();
}
async function make(page: Page) {
  await page.goto("/#settings");
  await page.getByRole("link", { name: "Feedback file" }).click();
  await page.getByRole("button", { name: "Make the file" }).click();
}

for (const person of people) {
  test(`has the terminal app's file for someone who ${person.name}`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(`${dayAt(person.kcal.length)}T12:00`));
    await begin(page, entriesOf(person), { unit: person.unit });
    await make(page);
    if (!person.file) {
      const missing = {
        "only logs weight": "no food",
        "only logs food": "no weight",
      }[person.name];
      const status = page.getByRole("status").filter({ hasText: "about four months" });
      await expect(status).toContainText(missing ?? "isn't enough");
      await expect(contents(page)).toBeHidden();
      return;
    }
    expect(await shown(page)).toBe(fileFor(person));
    const { name, text } = await download(page, "Save the file");
    expect(text).toBe(fileFor(person));
    expect(name).toBe("trendline-feedback.toml");
  });
}

test("doesn't freeze the page while it works", async ({ page }) => {
  const count = 10 * 365;
  await page.clock.setFixedTime(new Date(`${dayAt(count)}T12:00`));
  const { weight_kg, kcal } = people[0];
  const days = Array.from({ length: count }, (_, n) => ({
    date: dayAt(n),
    weight_kg: weight_kg[n % weight_kg.length],
    kcal: kcal[n % kcal.length],
  }));
  await begin(page, days);
  await page.goto("/#feedback");
  /** How many times something else got a turn before the file was there. */
  const turns = await page.getByRole("button", { name: "Make the file" }).evaluate(
    (button: HTMLElement) =>
      new Promise<number>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        let count = 0;
        port1.onmessage = () => {
          if (document.querySelector("pre")) resolve(count);
          count += 1;
          port2.postMessage("");
        };
        button.click();
        port2.postMessage("");
      }),
  );
  expect(turns).toBeGreaterThan(10);
});

const [anyone] = people;
const week = {
  ...{ start: dayAt(90), since: dayAt(90), goal: "lose", rate: 0.5, kcal: 2100 },
  ...{ days: Array(7).fill(2100), limit: null, without_kcal: 2100, change_kg: -0.4 },
  floor_kcal: 1500,
};
const settings = {
  ...{ unit: "kg", length_unit: "cm", guess_kcal: null, plan: own, ...untouched },
};
/** Each of these should have the same file, as only weight and food count. */
const others = {
  "someone on a supervised diet, with a first guess": {
    settings: {
      ...settings,
      guess_kcal: 3100,
      plan: { kind: "supervised", kcal: 800 },
    },
  },
  "someone with breaks and an accepted week": {
    weeks: [week],
    calendar: {
      ...noCalendar,
      breaks: [
        { first: dayAt(60), last: dayAt(73) },
        { first: dayAt(200), last: dayAt(213) },
      ],
    },
  },
  "someone 40 kg heavier who eats and burns 900 kcal more, 100 days later": {
    settings: {
      ...{ ...settings, unit: "lb", height_cm: 181, plan: { ...own, goal: "gain" } },
      goals: { weight_kg: 77, bmi: 24, body_fat: { low: 21, high: 23 } },
    },
    days: entriesOf(anyone).map(({ weight_kg, kcal }, n) => ({
      date: dayAt(n + 100),
      weight_kg: Number(weight_kg) + 40,
      kcal: Number(kcal) + 900,
      ...{ protein_g: 131, fibre_g: 33, waist_cm: 91, hip_cm: 107 },
      body_fat: [{ method: "scale", device: "Bathroom", low: 31, high: 31 }],
    })),
  },
};
for (const [who, theirs] of Object.entries(others)) {
  test(`has nothing private in it, as it's the same for ${who}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${dayAt(300)}T12:00`));
    await restore(page, {
      ...{ app: "trendline", format: 10, made: dayAt(300), settings, weeks: [] },
      ...{ days: entriesOf(anyone), calendar: noCalendar, renamed_scales: [] },
      ...{ home: ["weight"], ...theirs },
    });
    await page.waitForLoadState("networkidle");
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await make(page);
    expect(await shown(page)).toBe(fileFor(anyone));
    const { name } = await download(page, "Save the file");
    expect(name).not.toMatch(/\d/);
    expect(requests.filter((url) => !url.startsWith("blob:"))).toEqual([]);
  });
}

test("names the settings that the calculations use", async () => {
  const wasm = readFileSync(
    new URL(import.meta.resolve("trendline-core/trendline_core.wasm")),
  );
  const core = await load(await WebAssembly.compile(wasm));
  const [, listed = ""] = fileFor(anyone).match(/\[settings\]\n([^[]*)\n\n/) ?? [];
  const settings = Object.fromEntries(
    listed.split("\n").map((line) => {
      const [name, value] = line.split(" = ");
      return [name, Number(value)];
    }),
  );
  const orNaN = (values: (number | null)[]) => values.map((one) => one ?? Number.NaN);
  const { weight_kg, kcal } = people[people.length - 1];
  const logged = {
    ...{ weight_kg: orNaN(weight_kg), kcal: orNaN(kcal), guess: Number.NaN },
  };
  expect(Object.keys(settings)).toHaveLength(11);
  expect(core.tl_follow({ ...logged, ...settings })).toEqual(core.tl_follow(logged));
});

test("can be made and saved by keyboard, and says where it's up to", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(`${dayAt(200)}T12:00`));
  await begin(page, entriesOf(anyone));
  await page.goto("/#feedback");
  await page.getByRole("button", { name: "Make the file" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Your feedback file" })).toBeFocused();
  await page.getByRole("button", { name: "Save the file" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /\S/ })).toContainText(
    "downloads",
  );
});
