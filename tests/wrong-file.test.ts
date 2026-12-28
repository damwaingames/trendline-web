import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  csv,
  database,
  date,
  fillIn,
  importPicker,
  on,
  openBackup,
  openImport,
  picker,
  setUp,
  start,
  upload,
} from "./app";
import { zip } from "./spreadsheet";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const backup = read("backup-3.json");
const ROWS = `date,weight_kg,kcal\r\n${date(0)},80.4,2100\r\n`;
const BOM = String.fromCharCode(0xfeff);

const alert = (page: Page) => page.getByRole("alert");
const link = (page: Page) => alert(page).getByRole("link");
const questions = (page: Page) =>
  page.getByRole("region", { name: /^(Restore the|Import this)/ });

test.beforeEach(({ page }) => page.clock.setFixedTime(on(48)));

test("says a CSV file belongs on the import page, whatever it's called", async ({
  page,
}) => {
  await setUp(page);
  await openBackup(page);
  const before = await database(page);
  for (const [name, content] of [
    ["from the terminal app", read("history.csv")],
    ["from here", ROWS],
    ["with another order and quotes", '"kcal","Date"\n2100,2026-01-05'],
    ["with a byte order mark", BOM + ROWS],
    ["with semicolons", "date;weight_kg\n2026-01-05;80,4"],
    ["with tabs", "Date\tkcal\n2026-01-05\t2100"],
    ["with nothing in it", "date,weight_kg,kcal"],
    ["damaged", `${ROWS}"`],
  ]) {
    await picker(page).setInputFiles(upload(content, "trendline-backup.json"));
    await expect(alert(page), name).toHaveText(
      "This file can't be restored, so nothing has changed. It looks like a CSV file. Choose it on the import page instead.",
    );
    await expect(questions(page), name).toBeHidden();
    // So that the next one can't pass because of this one.
    await picker(page).setInputFiles(upload(backup, "history.csv"));
    await expect(questions(page), name).toBeVisible();
    await expect(alert(page), name).toBeEmpty();
  }
  expect(await database(page)).toEqual(before);

  await picker(page).setInputFiles(upload(ROWS));
  await link(page).click();
  await expect(page.getByRole("heading", { name: "Import", level: 1 })).toBeFocused();
  expect(await database(page)).toEqual(before);
  await importPicker(page).setInputFiles(upload(ROWS));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Added 1 day.")).toBeVisible();
});

test("says a CSV file can be imported after setup", async ({ page }) => {
  await openBackup(page);
  await picker(page).setInputFiles(csv(ROWS));
  await expect(alert(page)).toHaveText(
    "This file can't be restored, so nothing has changed. It looks like a CSV file. Once you've set up, you can import it.",
  );
  await expect(link(page)).toBeHidden();
  expect((await database(page)).days).toEqual([]);
  await page.goto("/#home");
  await fillIn(page);
  await start(page);
  await openBackup(page);
  await picker(page).setInputFiles(csv(ROWS));
  await expect(link(page)).toBeVisible();
});

test("says a backup belongs on the backup page, whatever it's called", async ({
  page,
}) => {
  await setUp(page);
  await openImport(page);
  const before = await database(page);
  const file = JSON.parse(backup);
  const { app, format, ...rest } = file;
  for (const [name, content] of [
    ["in the latest format", backup],
    ["in the first format", read("backup-1.json")],
    ["from a newer version", JSON.stringify({ app, format: 99, new: [1] })],
    ["cut short", backup.slice(0, 2000)],
    ["cut very short", backup.slice(0, 30)],
    ["damaged later on", backup.replace('"days":[', '"days":;[')],
    ["with new lines", JSON.stringify(file, null, 2)],
    ["with a byte order mark", BOM + backup],
    ["in another order", JSON.stringify({ made: rest.made, format, app, ...rest })],
  ]) {
    await importPicker(page).setInputFiles(csv(content));
    await expect(alert(page), name).toHaveText(
      "This file can't be imported, so nothing has changed. It's a trendline backup. Choose it on the backup page instead.",
    );
    await expect(questions(page), name).toBeHidden();
    await importPicker(page).setInputFiles(upload(ROWS));
    await expect(questions(page), name).toBeVisible();
    await expect(alert(page), name).toBeEmpty();
  }
  expect(await database(page)).toEqual(before);

  await importPicker(page).setInputFiles(csv(backup));
  await link(page).click();
  await expect(page.getByRole("heading", { name: "Backup", level: 1 })).toBeFocused();
  expect(await database(page)).toEqual(before);
  await picker(page).setInputFiles(csv(backup));
  await page.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText("Restored 48 days")).toBeVisible();
});

test("doesn't take a backup that's cut off at a date for a CSV file", async ({
  page,
}) => {
  await setUp(page);
  await openBackup(page);
  const second = backup.indexOf(',{"date":"') + 1;
  expect(second).toBeGreaterThan(0);
  for (const end of ['{"date', '{"date"', '{"date":', '{"date":"']) {
    await picker(page).setInputFiles(upload(ROWS));
    await expect(link(page)).toBeVisible();
    await picker(page).setInputFiles(upload(backup.slice(0, second) + end));
    await expect(alert(page), end).toHaveText(
      "This file can't be restored, so nothing has changed. It isn't a trendline backup, or it's damaged.",
    );
    await expect(link(page)).toBeHidden();
  }
});

test("only sends a file to the other page if it belongs there", async ({ page }) => {
  await setUp(page);
  await openBackup(page);
  for (const [content, says] of [
    [JSON.stringify({ app: "trendline", format: 99 }), "from a newer version"],
    [backup.slice(0, 2000), "It isn't a trendline backup, or it's damaged."],
    ["Dear all,\nthe date, as agreed, is Monday.", "or it's damaged."],
    ["date\n2026-01-05", "or it's damaged."],
    ["update,kcal\n1,2", "or it's damaged."],
    ['["date","kcal"]', "It isn't a trendline backup."],
    ["", "or it's damaged."],
  ]) {
    // The last one's link has to go.
    await picker(page).setInputFiles(upload(ROWS));
    await expect(link(page)).toBeVisible();
    await picker(page).setInputFiles(upload(content));
    await expect(alert(page), content.slice(0, 40)).toContainText(says);
    await expect(link(page)).toBeHidden();
  }
  await openImport(page);
  for (const [content, says] of [
    [`${ROWS}"`, "has a quote mark on its own"],
    ['{"app":"another"}', "It has to be a CSV file"],
    ['{"days":[{"app":"trendline"}]}', "It has to be a CSV file"],
    ["[]", "It has to be a CSV file"],
    ["", "It has to be a CSV file"],
  ]) {
    await importPicker(page).setInputFiles(csv(backup));
    await expect(link(page)).toBeVisible();
    await importPicker(page).setInputFiles(csv(content));
    await expect(alert(page), content.slice(0, 40)).toContainText(says);
    await expect(link(page)).toBeHidden();
  }
});

test("says a spreadsheet belongs on the import page, but not another zip", async ({
  page,
}) => {
  await setUp(page);
  await openBackup(page);
  const choose = (buffer: Buffer) =>
    picker(page).setInputFiles({
      name: "a.json",
      mimeType: "application/json",
      buffer,
    });
  await choose(readFileSync(new URL("macrofactor.xlsx", import.meta.url)));
  await expect(alert(page)).toHaveText(
    "This file can't be restored, so nothing has changed. It looks like a spreadsheet. Choose it on the import page instead.",
  );
  await expect(link(page)).toHaveAttribute("href", "#import");
  await choose(zip({ "word/document.xml": "<document/>" }));
  await expect(alert(page)).toContainText("or it's damaged.");
  await expect(link(page)).toBeHidden();
});
