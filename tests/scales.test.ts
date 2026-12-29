import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  comeBack,
  csv,
  database,
  date,
  dialog,
  type Entry,
  importPicker,
  on,
  openDays,
  openImport,
  own,
  problems,
  save,
  saved,
} from "./app";

const TODAY = 28;
const fat = (device: string, percent: number) => ({
  method: "scale",
  device,
  low: percent,
  high: percent,
});
/** Four weeks of two scales, a long way apart, with both of them used on the last day. */
const days: Entry[] = Array.from({ length: TODAY + 1 }, (_, n) => ({
  date: date(n),
  weight_kg: 80 - n * 0.05,
  kcal: n === TODAY ? null : 2300,
  ...(n % 7 === 0 && { body_fat: [fat("Bathroom", 40), fat("Gym", 20)] }),
}));

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(on(TODAY));
  await begin(page, days);
});

async function openRename(page: Page, name: string) {
  await page.goto("/#body");
  await page.getByRole("button", { name: `Rename ${name}`, exact: true }).click();
}
async function rename(page: Page, from: string, to: string) {
  await openRename(page, from);
  await page.getByLabel("New name").fill(to);
  await save(page);
  await expect(dialog(page)).toBeHidden();
}
/** The names of the scales on the Body page, in its order. */
const scales = (page: Page) =>
  card(page, "Your scale's body fat").getByRole("heading", { level: 3 });
const readingsOn = async (page: Page, day: number) => {
  const all = (await database(page)).days as Entry[];
  return all.find((entry) => entry.date === date(day))?.body_fat;
};
/** Another tab with the same things in it. */
async function openTab(page: Page) {
  const other = await page.context().newPage();
  await other.clock.setFixedTime(on(TODAY));
  await other.goto("/");
  await expect(card(other, "Log")).toBeVisible();
  return other;
}
/** The boxes for everything else about today, which has its weight already. */
const openMore = (page: Page) =>
  card(page, "Log").getByRole("button", { name: "More" }).click();

test("renames a scale without changing a week, a target or a reading", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Accept" }).click();
  const target = card(page, "This week's target");
  await expect(target.getByRole("definition")).toHaveCount(3);
  await target.getByText("Based on your TDEE and scale").click();
  await expect(target).toContainText("Bathroom");
  // Another protein, to be offered macros from the scale as well as have the week's.
  const macros = { protein: { low: 2, high: 2 }, fat_floor: 0.6, fibre_g: null };
  const more = { lean_loss: { low: 15, high: 25 }, use_scale: true };
  await comeBack(page, [], { unit: "kg", plan: own, macros: { ...macros, ...more } });
  const update = page.getByRole("region", { name: /^With what you've set/ });
  await expect(update).toBeVisible();
  const figures = page.getByRole("main").getByRole("definition");
  const before = { ...(await database(page)), shown: await figures.allInnerTexts() };

  // Names in the other order, as the first one is used if there are two on a day.
  await rename(page, "Bathroom", "Upstairs");
  await rename(page, "Gym", "Bathroom");
  await expect(scales(page)).toHaveText(["Upstairs", "Bathroom"]);
  await page.goto("/#home");
  await expect(update).toBeVisible();
  await update.getByText("Based on your TDEE and scale").click();
  await expect(update).toContainText("Upstairs");
  expect(await figures.allInnerTexts()).toEqual(before.shown);
  const after = await database(page);
  expect(after.weeks).toEqual(before.weeks);
  expect(after.settings).toEqual(before.settings);
  expect(await readingsOn(page, TODAY)).toEqual([
    fat("Bathroom", 20),
    fat("Upstairs", 40),
  ]);
  const text = JSON.stringify(before.days)
    .replaceAll('"Bathroom"', '"Upstairs"')
    .replaceAll('"Gym"', '"Bathroom"');
  const sorted = (all: Entry[]) =>
    all.map((day) => ({
      ...day,
      body_fat: (day.body_fat as { device: string }[] | undefined)?.toSorted((a, b) =>
        a.device < b.device ? -1 : 1,
      ),
    }));
  expect(sorted(after.days as Entry[])).toEqual(sorted(JSON.parse(text)));
});

test("a new scale can have an old name, and stays apart from the one that had it", async ({
  page,
}) => {
  await rename(page, "Bathroom", "Spare");
  await rename(page, "Spare", "Old");
  await page.goto("/#home");
  await openMore(page);
  await page.getByRole("button", { name: "Another scale" }).click();
  await page.getByLabel("Which scale").fill("Spare");
  await page.getByLabel("What it said").fill("33");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await readingsOn(page, TODAY)).toEqual([
    fat("Gym", 20),
    fat("Old", 40),
    fat("Spare", 33),
  ]);
  await page.goto("/#body");
  await expect(scales(page)).toHaveText(["Old", "Gym", "Spare"]);
});

test("what's typed in one tab goes to the same scale after another renames it", async ({
  page,
}) => {
  const other = await openTab(page);
  await openMore(page);
  await page.getByLabel("Scale, Bathroom", { exact: true }).fill("41");
  await rename(other, "Bathroom", "Upstairs");
  await rename(other, "Gym", "Bathroom");
  // It's saved before this tab has read any of that.
  await save(page);
  await expect(saved(page)).toBeVisible();
  const names = [fat("Bathroom", 20), fat("Upstairs", 41)];
  expect(await readingsOn(page, TODAY)).toEqual(names);

  // This time it reads that first, with the box still open.
  await openMore(page);
  await page.getByLabel("Scale, Upstairs", { exact: true }).fill("43");
  await rename(other, "Upstairs", "Loft");
  await comeBack(page);
  await expect(page.getByLabel("Scale, Upstairs")).toHaveCount(0);
  await expect(page.getByLabel("Scale, Loft", { exact: true })).toHaveValue("43");
  await save(page);
  await expect(saved(page)).toBeVisible();
  expect(await readingsOn(page, TODAY)).toEqual([fat("Bathroom", 20), fat("Loft", 43)]);

  // The form for one day does the same.
  await page.goto("/#days");
  await page.getByRole("button", { name: "Mon 26 January" }).click();
  await dialog(page).getByRole("button", { name: "More", exact: true }).click();
  await dialog(page).getByLabel("Scale, Loft", { exact: true }).fill("42");
  await rename(other, "Loft", "Attic");
  await comeBack(page);
  await expect(dialog(page).getByLabel("Scale, Loft")).toHaveCount(0);
  await expect(dialog(page).getByLabel("Scale, Attic", { exact: true })).toHaveValue(
    "42",
  );
  await save(page);
  await expect(dialog(page)).toBeHidden();
  expect(await readingsOn(page, 21)).toEqual([fat("Attic", 42), fat("Bathroom", 20)]);
});

test("a new scale's name can't take one that another tab has just given", async ({
  page,
}) => {
  const other = await openTab(page);
  await openMore(page);
  await page.getByRole("button", { name: "Another scale" }).click();
  await page.getByLabel("Which scale").fill("work");
  await page.getByLabel("What it said").fill("33");
  await rename(other, "Gym", "Work");
  await save(page);
  await expect(page.getByText(/^Another scale is called work now/)).toBeVisible();
  // It knows about the other one by now, without having to be reloaded.
  await save(page);
  await expect(problems(page)).toHaveText("This scale has its own box above.");
  await expect(page.getByLabel("What it said")).toHaveValue("33");
  expect(await readingsOn(page, TODAY)).toEqual([fat("Bathroom", 40), fat("Work", 20)]);
});

test("removing a scale's reading never takes another's, or the whole day, after a rename", async ({
  page,
}) => {
  await openDays(page);
  await page.getByRole("button", { name: "Mon 26 January" }).click();
  await dialog(page).getByRole("button", { name: "More", exact: true }).click();
  const press = () =>
    dialog(page).getByRole("button", { name: "Remove", exact: true }).click();
  await press();
  await dialog(page).getByRole("radio", { name: "Body fat (scale, Gym)" }).check();
  const other = await openTab(page);
  await rename(other, "Gym", "Pool");
  await rename(other, "Bathroom", "Gym");
  const before = await database(page);
  await comeBack(page);
  await expect(dialog(page).getByText(/^A scale has a new name now/)).toBeVisible();
  await press();
  await expect(dialog(page).getByText("Choose what to remove.")).toBeVisible();
  expect(await database(page)).toEqual(before);
  await dialog(page).getByRole("radio", { name: "Body fat (scale, Pool)" }).check();
  // This one is saved before this tab knows about it.
  await rename(other, "Pool", "Work");
  await press();
  await expect(dialog(page)).toBeHidden();
  expect(await readingsOn(page, 21)).toEqual([fat("Gym", 40)]);
});

for (const when of ["before", "after"]) {
  test(`an import asks which scale again if one's renamed ${when} they answer`, async ({
    page,
  }) => {
    await openImport(page);
    await importPicker(page).setInputFiles(
      csv(`date,body_fat\n${date(26)},39\n${date(27)},38`),
    );
    const answer = async () => {
      await page.getByRole("radio", { name: "A scale" }).check();
      await page.getByRole("button", { name: "Next" }).click();
    };
    const other = await openTab(page);
    const swap = async () => {
      await rename(other, "Bathroom", "Upstairs");
      await rename(other, "Gym", "Bathroom");
    };
    const add = page.getByRole("button", { name: "Import", exact: true });
    if (when === "before") {
      await page.getByRole("radio", { name: "A scale" }).check();
      await expect(page.getByLabel("Which scale")).toHaveValue("Bathroom");
      await swap();
      await comeBack(page);
      await page.getByRole("button", { name: "Next" }).click();
    } else {
      await answer();
      await swap();
      await add.click();
    }
    await expect(page.getByText(/^A scale has a new name/)).toBeVisible();
    expect(await readingsOn(page, 26)).toBeUndefined();
    await answer();
    await add.click();
    await expect(page.getByText(/^Filled in 2 days/)).toBeVisible();
    expect(await readingsOn(page, 26)).toEqual([fat("Upstairs", 39)]);
  });
}

test("a rename follows its scale if another tab renames it first", async ({ page }) => {
  await openRename(page, "Gym");
  const other = await openTab(page);
  await rename(other, "Gym", "Work");
  await rename(other, "Bathroom", "Gym");
  const before = await database(page);
  await page.getByLabel("New name").fill("Pool");
  await save(page);
  // Nothing's saved until it's been checked against what the other tab did.
  await expect(
    dialog(page).getByText(/^Another tab has changed your scales/),
  ).toBeVisible();
  expect(await database(page)).toEqual(before);
  await page.getByLabel("New name").fill("gym");
  await save(page);
  await expect(problems(page)).toContainText("Gym");
  expect(await database(page)).toEqual(before);
  await page.getByLabel("New name").fill("Pool");
  await save(page);
  await expect(dialog(page)).toBeHidden();
  expect(await readingsOn(page, TODAY)).toEqual([fat("Gym", 40), fat("Pool", 20)]);
});

test("a rename can't take a name that another tab has just used", async ({ page }) => {
  await openRename(page, "Gym");
  const other = await openTab(page);
  await openDays(other);
  await other.getByRole("button", { name: "Sun 1 February" }).click();
  await dialog(other).getByRole("button", { name: "More", exact: true }).click();
  await dialog(other).getByRole("button", { name: "Another scale" }).click();
  await dialog(other).getByLabel("Which scale").fill("Pool");
  await dialog(other).getByLabel("What it said").fill("33");
  await save(other);
  await expect(dialog(other)).toBeHidden();
  const before = await database(page);
  await page.getByLabel("New name").fill("pool");
  await save(page);
  await expect(
    dialog(page).getByText(/^Another tab has changed your scales/),
  ).toBeVisible();
  await save(page);
  await expect(problems(page)).toContainText("Pool");
  expect(await database(page)).toEqual(before);
});
