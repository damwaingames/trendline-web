import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  comeBack,
  csv,
  database,
  date,
  download,
  type Entry,
  failLater,
  fillIn,
  importPicker,
  marks,
  offer,
  on,
  openBackup,
  openDays,
  openImport,
  own,
  setUp,
  start,
  weight,
} from "./app";

/** Written by the terminal app. See scripts/history.py. */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const sample = read("history.csv");
const terminal = JSON.parse(read("history.json"));

const KG = 0.45359237;

const question = (page: Page) =>
  page.getByRole("region", { name: /^(Import this|What's here has|This couldn't)/ });
const alert = (page: Page) => page.getByRole("alert");
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const done = (page: Page, says: string) =>
  expect(page.getByText(`${says} See your entries`)).toBeFocused();
const choose = (page: Page, content: string) =>
  importPicker(page).setInputFiles(csv(content));
const NOTHING = "Everything in this file is already here. Nothing changed.";

test.beforeEach(({ page }) => page.clock.setFixedTime(on(20)));

test("imports what the terminal app writes, once, and matches its numbers", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(`${terminal.today}T12:00`));
  await begin(page);
  const before = await database(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Import entries" }).click();
  await expect(
    page.getByRole("heading", { name: "Import", exact: true }),
  ).toBeFocused();
  await choose(page, sample);
  await expect(question(page)).toBeFocused();
  await expect(question(page).getByRole("paragraph")).toHaveText([
    "Import this file?",
    "It has weights, calories, macros, fibre, body fat and measurements for 36 days, from Mon 5 January 2026 to Mon 9 February 2026.",
    "36 days are new.",
    "The trend would leave out 1 weigh-in as too far from the rest. It may be a typo.",
  ]);
  expect(await database(page)).toEqual(before);
  await press(page, "Import");
  await done(page, "Added 36 days.");
  const after = await database(page);
  expect(after).toEqual({ ...before, days: terminal.days });

  await choose(page, sample);
  await done(page, NOTHING);
  expect(await database(page)).toEqual(after);

  await page.getByRole("link", { name: "See your entries" }).click();
  const number = (value: number) => Math.round(value).toLocaleString("en-GB");
  await expect(card(page, "Trend weight")).toContainText(
    `${terminal.trend_kg.toFixed(1)} kg`,
  );
  await expect.poll(() => marks(page, "cross")).toBe(terminal.left_out.length);
  const tdee = card(page, "TDEE");
  await expect(tdee).toContainText(`${number(terminal.tdee)} kcal`);
  await expect(tdee).toContainText(
    `between ${number(terminal.low)} and ${number(terminal.high)} kcal`,
  );
  await expect(tdee.getByText("still mostly a guess")).toBeVisible({
    visible: terminal.mostly_guess,
  });
  await expect(tdee.getByText("you seem to eat more")).toBeVisible({
    visible: terminal.mention,
  });
  await expect(offer(page)).toContainText(`${number(terminal.offer.kcal)} kcal a day`);
  await press(page, "Accept");
  await expect(page.getByText("Accepted:")).toBeVisible();
  const { goal, rate, floor_kcal } = own;
  expect((await database(page)).weeks).toEqual([
    {
      ...terminal.offer,
      goal,
      rate,
      floor_kcal,
      // It has a DEXA in it. macros.test.ts checks what these come to.
      now: expect.any(Object),
      macros: expect.any(Object),
    },
  ]);
});

test("gives targets straight away after three weeks of weight and food", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(21));
  await setUp(page);
  await expect(offer(page)).toBeHidden();
  await openDays(page);
  await page.getByRole("link", { name: "Import entries" }).click();
  const rows = Array.from(
    { length: 21 },
    (_, n) => `${date(n)},${80 + (n % 3) / 5},2200`,
  );
  await choose(page, ["date,weight_kg,kcal", ...rows].join("\n"));
  await press(page, "Import");
  await page.getByRole("link", { name: "See your entries" }).click();
  await expect(offer(page)).toContainText("Your first weekly target");
});

test("counts food from before the first weigh-in", async ({ page }) => {
  await setUp(page);
  await expect(card(page, "TDEE")).not.toContainText("So far");
  const tdee = async (kcal: number) => {
    await openImport(page);
    const rows = Array.from({ length: 20 }, (_, n) => `${date(n)},${kcal}`);
    await choose(page, ["date,kcal", ...rows].join("\n"));
    await press(page, kcal === 2000 ? "Import" : "Use the file's");
    await page.getByRole("link", { name: "See your entries" }).click();
    return card(page, "TDEE").getByText("So far, it's likely between").textContent();
  };
  expect(await tdee(2000)).not.toBe(await tdee(3000));
});

const first = { date: date(0), weight_kg: 80.4, kcal: 2100 };
const second = { date: date(1), weight_kg: 80.1, kcal: 2050 };
const two = [first, second];
const lines = ["date,weight_kg,kcal", "2026-01-05,80.4,2100", "2026-01-06,80.1,2050"];

const fine: [name: string, content: string, days?: object[]][] = [
  ["Windows line endings", lines.join("\r\n")],
  ["old Mac line endings", lines.join("\r")],
  ["a last line ending", `${lines.join("\n")}\n`],
  [
    "a byte order mark",
    `${String.fromCharCode(0xfeff)}"date"${lines.join("\n").slice(4)}`,
  ],
  ["blank lines", `${lines.join("\n\n , ,\n")}\r\n\r\n`],
  [
    "quotes",
    'date,"weight_kg","kcal"\n"2026-01-05","80.4",2100\n2026-01-06,80.1,"2050"',
  ],
  ["spaces", "date, weight_kg , kcal\n 2026-01-05 ,80.4 , 2100\n2026-01-06, 80.1,2050"],
  ["another order", "kcal,date,weight_kg\n2100,2026-01-05,80.4\n2050,2026-01-06,80.1"],
  ["dates out of order", [lines[0], lines[2], lines[1]].join("\n")],
  [
    "other ways to write names",
    ["Date,Weight (kg),KCAL", ...lines.slice(1)].join("\n"),
  ],
  [
    "empty columns with no name",
    "date,weight_kg,kcal,,\n2026-01-05,80.4,2100,,\n2026-01-06,80.1,2050",
  ],
  [
    "short rows",
    "date,weight_kg,kcal,fat_g\n2026-01-05,80.4,2100\n2026-01-06,80.1,2050,",
  ],
  [
    "a comma, quote and line ending in quotes",
    `date,weight_kg,kcal,body_fat,body_fat_device\n2026-01-05,80.4,2100,30,"Bath, ""up""\nstairs"\n2026-01-06,80.1,2050,,`,
    [
      {
        ...first,
        body_fat: [
          { method: "scale", device: 'Bath, "up"\nstairs', low: 30, high: 30 },
        ],
      },
      second,
    ],
  ],
  [
    "a day's weight and calories in two rows",
    "date,weight_kg,kcal\n2026-01-05,,2100\n2026-01-06,80.1,2050\n2026-01-05,80.4,",
  ],
  [
    "lb",
    "date,weight_lb,kcal\n2026-01-05,177.2,2100",
    [{ ...first, weight_kg: 177.2 * KG }],
  ],
  [
    "lbs",
    "date,Weight (lbs)\n2026-01-05,177.2",
    [{ ...first, weight_kg: 177.2 * KG, kcal: null }],
  ],
  [
    "only calories",
    "date,kcal\n2026-01-05,0",
    [{ ...first, weight_kg: null, kcal: 0 }],
  ],
  [
    "part calories",
    "date,weight_kg,kcal\n2026-01-05,80.4,2018.4\n2026-01-06,80.1,2018.125",
    [
      { ...first, kcal: 2018.4 },
      { ...second, kcal: 2018.125 },
    ],
  ],
  [
    "the least and the most",
    "date,weight_kg,kcal\n1950-01-01,1e-05,-0\n2026-01-27,699.9,1000000.0",
    [
      { date: "1950-01-01", weight_kg: 0.00001, kcal: 0 },
      // Two days ahead, for people who fly west.
      { date: date(22), weight_kg: 699.9, kcal: 1_000_000 },
    ],
  ],
];
for (const [name, content, days = two] of fine) {
  test(`reads a file with ${name}`, async ({ page }) => {
    await begin(page);
    await openImport(page);
    await choose(page, content);
    await press(page, "Import");
    await done(page, days.length === 1 ? "Added 1 day." : "Added 2 days.");
    expect((await database(page)).days).toEqual(days);
    await choose(page, content);
    await done(page, NOTHING);
    expect((await database(page)).days).toEqual(days);
  });
}

test("reads the terminal app's CSV template", async ({ page }) => {
  await begin(page);
  await openImport(page);
  // From its README.
  await choose(
    page,
    `date,weight_kg,kcal,protein_g,fat_g,carbs_g,fibre_g,body_fat,body_fat_method,body_fat_device,waist_cm,hip_cm
2026-01-05,74.6,2210,118,71,251,26,31.4,scale,Bathroom,84,102
2026-01-06,74.3,2080,124,62,236,,,,,,
2026-01-07,,2340,109,83,262,31,28-32,eye,,,
`,
  );
  await press(page, "Import");
  await done(page, "Added 3 days.");
  expect((await database(page)).days).toEqual([
    {
      ...{ date: date(0), weight_kg: 74.6, kcal: 2210 },
      ...{ protein_g: 118, fat_g: 71, carbs_g: 251, fibre_g: 26 },
      ...{ waist_cm: 84, hip_cm: 102 },
      body_fat: [{ method: "scale", device: "Bathroom", low: 31.4, high: 31.4 }],
    },
    {
      ...{ date: date(1), weight_kg: 74.3, kcal: 2080 },
      ...{ protein_g: 124, fat_g: 62, carbs_g: 236 },
    },
    {
      ...{ date: date(2), weight_kg: null, kcal: 2340 },
      ...{ protein_g: 109, fat_g: 83, carbs_g: 262, fibre_g: 31 },
      body_fat: [{ method: "eye", device: "", low: 28, high: 32 }],
    },
  ]);
});

test("reads every measurement, in cm and in inches", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const sides = ["upper_arm", "forearm", "wrist", "thigh", "calf", "ankle"];
  const parts = [
    ...["waist", "hip", "abdomen", "neck", "shoulders", "chest", "underbust"],
    ...sides.flatMap((part) => [`left_${part}`, `right_${part}`]),
  ];
  const row = (day: number, unit: string) =>
    `date,${parts.map((part) => `${part}_${unit}`).join(",")}\n${date(day)},${parts.map((_, n) => 10.1 + n).join(",")}`;
  for (const [day, unit, per] of [
    [0, "cm", 1],
    [1, "in", 2.54],
  ] as const) {
    await choose(page, row(day, unit));
    await press(page, "Import");
    await done(page, "Added 1 day.");
    expect((await database(page)).days[day]).toEqual({
      ...{ date: date(day), weight_kg: null, kcal: null },
      ...Object.fromEntries(parts.map((part, n) => [`${part}_cm`, (10.1 + n) * per])),
    });
  }
});

test("refuses a file with anything wrong, says where, and changes nothing", async ({
  page,
}) => {
  test.slow();
  await setUp(page);
  await openImport(page);
  const before = await database(page);
  const row = (cells: string, names = "date,weight_kg,kcal") =>
    `${names}\n2026-01-06,80,2000\n\n${cells}`;
  const BREAKS = "date,weight_kg,kcal,break_until";
  const wrong: [name: string, content: string, says: string][] = [
    ["empty", "", 'one of them has to be "date"'],
    ["something else", '{"app":"another"}', "It has to be a CSV file"],
    ["no names", "2026-01-05,80,2000", "the names of its columns in the first row"],
    ["misspelt", "date,wieght_kg\n2026-01-05,80", 'know: "wieght_kg"'],
    ["no unit", "date,weight\n2026-01-05,80", 'know: "weight"'],
    ["long name", `date,${"x".repeat(50)}`, `"${"x".repeat(40)}…"`],
    ["quotes in a name", 'date,"my ""kg"""', 'know: "my "kg""'],
    ["both units", "date,weight_kg,weight_lb", "two columns for weight"],
    ["two calories", "date,kcal,KCAL", "two columns for calories"],
    ["two dates", "date,kcal,Date", "two columns for date"],
    [
      "semicolons",
      "date;weight_kg;kcal\n2026-01-05;80,4;2000",
      "Save it again with commas between them",
    ],
    [
      "semicolons and quotes",
      '"date";"kcal"\n"2026-01-05";"2000"',
      "semicolons between",
    ],
    ["separator line", "sep=;\ndate;kcal\n2026-01-05;2000", "semicolons between"],
    [
      "decimal comma",
      row('2026-01-05,"80,4",2000'),
      'Row 4 has "80,4" for weight. Write decimals with a full stop',
    ],
    [
      "bare decimal comma",
      row("2026-01-05,80,4,2000"),
      'Row 4 has "2000" in a column with no name',
    ],
    ["no column name", "date,kcal,\n2026-01-05,2000,5", 'Row 2 has "5" in a column'],
    ["thousands", row('2026-01-05,80,"2,100"'), "leave commas out of thousands"],
    ["open quote", row('2026-01-05,"80,2000'), "Row 4 has a quote mark on its own"],
    ["text after a quote", row('2026-01-05,"80"5,2000'), "Row 4 has a quote mark on"],
    ["no date", row(",80,2000"), "Row 4 has no date."],
    [
      "no date, with Windows line endings",
      row(",80,2000").replaceAll("\n", "\r\n"),
      "Row 4 has no date.",
    ],
    ["British date", row("05/01/2026,80,2000"), "written like 2026-01-31"],
    ["no such date", row("2026-02-30,80,2000"), 'Row 4 has the date "2026-02-30".'],
    [
      "1949",
      row("1949-12-31,80,2000"),
      "Sat 31 December 1949. Dates have to be from 1950 up to today",
    ],
    [
      "three days ahead",
      row("2026-01-28,80,2000"),
      "Wed 28 January 2026. Dates have to be from 1950",
    ],
    [
      "only calories three days ahead",
      row("2026-01-28,,2000"),
      "Wed 28 January 2026. Dates have to be from 1950",
    ],
    ["date on a skipped row", "date,fat_g\n2026-13-01,5", "Row 2 has the date"],
    [
      "break that ends first",
      row("2026-01-05,,,2026-01-04", BREAKS),
      "Row 4 has a break that ends before it starts",
    ],
    [
      "breaks that overlap",
      row("2026-01-01,,,2026-01-12\n2026-01-12,,,2026-01-20", BREAKS),
      "Row 5 has a break that overlaps the file's one from Thu 1 January 2026",
    ],
    [
      "British date for a break",
      row("2026-01-05,,,18/01/2026", BREAKS),
      'Row 4 has the date "18/01/2026".',
    ],
    ["no first day for a break", row(",,,2026-01-18", BREAKS), "Row 4 has no date."],
    [
      "break after 2099",
      row("2026-01-05,,,2106-01-18", BREAKS),
      "Mon 18 January 2106. Breaks have to be from 1950 to 2099",
    ],
    [
      "calories on a planned break",
      row("2026-03-05,,2000,2026-03-18", BREAKS),
      "Thu 5 March 2026. Dates have to be from 1950 up to today",
    ],
    [
      "second weight",
      row("2026-01-06,80,"),
      "Row 4 has a second weight for Tue 6 January 2026",
    ],
    [
      "second calories",
      row("2026-01-06,,2000"),
      "Row 4 has a second number of calories for Tue 6 January 2026",
    ],
    [
      "text",
      row("2026-01-05,80 kg,2000"),
      'Row 4 has "80 kg" for weight, which isn\'t a number',
    ],
    ["hex", row("2026-01-05,80,0x10"), 'Row 4 has "0x10" for calories, which isn\'t'],
    ["infinite", row("2026-01-05,80,inf"), "isn't a number"],
    ["no weight", row("2026-01-05,0,2000"), "above 0 and under 700 kg"],
    ["heavy", row("2026-01-05,700,2000"), "above 0 and under 700 kg"],
    ["heavy in lb", "date,weight_lb\n2026-01-05,1544", "above 0 and under 1,543 lb"],
    ["below 0", row("2026-01-05,80,-0.4"), "from 0 to 1,000,000 kcal"],
    ["too much", row("2026-01-05,80,1000000.4"), "from 0 to 1,000,000 kcal"],
    ["protein below 0", "date,protein_g\n2026-01-05,-1", "0 g or more"],
    ["infinite fat", "date,fat_g\n2026-01-05,1e999", "0 g or more"],
    ["protein in oz", "date,protein_oz\n2026-01-05,4", "food in g"],
    ["waist with no unit", "date,waist\n2026-01-05,80", "measurements in cm or in"],
    ["huge waist", "date,waist_cm\n2026-01-05,500", "above 0 and under 500 cm"],
    ["huge waist in in", "date,waist_in\n2026-01-05,197", "above 0 and under 197 in"],
    ["two waists", "date,waist_cm,waist_in\n", "two columns for waist"],
    [
      "second waist",
      "date,waist_cm\n2026-01-05,80\n2026-01-05,80",
      "Row 3 has a second waist for Mon 5 January 2026",
    ],
    ["body fat of 0", "date,body_fat\n2026-01-05,0", "above 0% and under 100%"],
    ["body fat of 100", "date,body_fat\n2026-01-05,99-100", "above 0% and under 100%"],
    ["backwards range", "date,body_fat\n2026-01-05,32-28", "the lower number first"],
    [
      "body fat as text",
      "date,body_fat\n2026-01-05,about 30",
      "a percentage or a range",
    ],
    ["comma in body fat", 'date,body_fat\n2026-01-05,"30,5"', "with a full stop"],
    [
      "source without body fat",
      "date,body_fat,body_fat_method\n2026-01-05,,dexa",
      "Row 2 says where body fat came from, but not what it was",
    ],
    [
      "unknown method",
      "date,body_fat,body_fat_method\n2026-01-05,30,caliper",
      "It has to be scale, dexa or eye",
    ],
    [
      "same source twice",
      "date,body_fat,body_fat_method\n2026-01-05,30,eye\n2026-01-05,31,eye",
      "Row 3 has a second body fat reading from the same source",
    ],
    ["nothing to import", "date,kcal,fat_g\n2026-01-05,,", "nothing in it to import"],
    ["too big", `date,kcal\n${"\n".repeat(10_000_000)}`, "over 10 MB"],
  ];
  for (const [name, content, says] of wrong) {
    await choose(page, content);
    await expect(alert(page), name).toContainText(says);
    await expect(alert(page), name).toContainText(
      "can't be imported, so nothing has changed",
    );
    await expect(question(page), name).toBeHidden();
    // So that the next one can't pass because of this one.
    await choose(page, lines.join("\n"));
    await expect(question(page), name).toBeVisible();
    await expect(alert(page), name).toBeEmpty();
  }
  expect(await database(page)).toEqual(before);
});

const reading = (low: number) => [
  { method: "scale", device: "Bathroom", low, high: low },
];
/** One day that's the same, two to fill in, two that differ, and one not in the file. */
const here: Entry[] = [
  first,
  { date: date(1), weight_kg: 81, kcal: null },
  { date: date(2), weight_kg: 81.1, kcal: 1900, body_fat: reading(31) },
  { date: date(3), weight_kg: null, kcal: 1800 },
  { date: date(9), weight_kg: 80.9, kcal: 1700 },
];
const clash = `date,weight_kg,kcal,body_fat,body_fat_method,body_fat_device
${date(4)},80.6,,,,
${date(0)},80.4,2100,,,
${date(1)},,2050,,,
${date(2)},81.1,1950.5,31.5,scale,Bathroom
${date(3)},80.7,1850,,,`;
const kept: Entry[] = [
  first,
  { date: date(1), weight_kg: 81, kcal: 2050 },
  { date: date(2), weight_kg: 81.1, kcal: 1900, body_fat: reading(31) },
  { date: date(3), weight_kg: 80.7, kcal: 1800 },
  { date: date(4), weight_kg: 80.6, kcal: null },
  { date: date(9), weight_kg: 80.9, kcal: 1700 },
];

test("fills in what's missing, and asks once about what's different", async ({
  page,
}) => {
  await begin(page, here, { guess_kcal: 2500 });
  await press(page, "Accept");
  await expect(page.getByText("Accepted:")).toBeVisible();
  const before = await database(page);
  await openImport(page);
  await choose(page, clash);
  await expect(question(page).getByRole("paragraph")).toHaveText([
    "Import this file?",
    "It has weights, calories and body fat for 5 days, from Mon 5 January 2026 to Fri 9 January 2026.",
    "1 day is new.",
    "2 days here would get weights and calories that they don't have.",
    "2 days here have different calories and body fat: Wed 7 January 2026 and Thu 8 January 2026. You can keep yours or use the file's. The rest is added either way.",
  ]);
  // The safe one comes first, and is the only one that's filled in.
  const buttons = question(page).getByRole("button");
  await expect(buttons).toHaveText([
    "Keep mine",
    "Use the file's",
    "Cancel",
    "Back up what's here now",
  ]);
  expect(
    await buttons.evaluateAll((all) =>
      all.map((one) => one.classList.contains("quiet")),
    ),
  ).toEqual([false, true, true, true]);

  await press(page, "Cancel");
  await expect(question(page)).toBeHidden();
  await expect(importPicker(page)).toBeFocused();
  expect(await database(page)).toEqual(before);

  await choose(page, clash);
  await press(page, "Keep mine");
  await done(page, "Added 1 day, filled in 2 days and kept yours for 2 days.");
  // Settings and targets stay as they were.
  expect(await database(page)).toEqual({ ...before, days: kept });

  await choose(page, clash);
  await expect(question(page)).toBeVisible();
  await expect(question(page)).not.toContainText("The rest is added");
  await press(page, "Keep mine");
  await done(page, "Kept yours for 2 days. Nothing changed.");
  expect(await database(page)).toEqual({ ...before, days: kept });

  await choose(page, clash);
  await press(page, "Use the file's");
  await done(page, "Used the file's numbers for 2 days.");
  const theirs = kept.map((day, n) =>
    n === 2
      ? { ...day, kcal: 1950.5, body_fat: reading(31.5) }
      : n === 3
        ? { ...day, kcal: 1850 }
        : day,
  );
  expect(await database(page)).toEqual({ ...before, days: theirs });
  await choose(page, clash);
  await done(page, NOTHING);
});

test("names the first five days that differ, and counts the rest", async ({ page }) => {
  const days = Array.from({ length: 9 }, (_, n) => ({
    ...{ date: date(n), weight_kg: 80, kcal: 2000 },
  }));
  await begin(page, days);
  await openImport(page);
  // Files don't have to be in order, and the fifth day is the same.
  const rows = [7, 2, 4, 0, 8, 3, 6, 1, 5].map(
    (n) => `${date(n)},80,${n === 4 ? 2000 : 2100}`,
  );
  await choose(page, ["date,weight_kg,kcal", ...rows].join("\n"));
  await expect(question(page)).toContainText(
    "8 days here have different calories: Mon 5 January 2026, Tue 6 January 2026, Wed 7 January 2026, Thu 8 January 2026, Sat 10 January 2026 and 3 more days. You can",
  );
});

test("backs up what's here first, and still imports after that", async ({ page }) => {
  await begin(page, here);
  await openBackup(page);
  const { text } = await download(page);
  await openImport(page);
  await choose(page, clash);
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    press(page, "Back up what's here now"),
  ]);
  expect(readFileSync(await saved.path(), "utf8")).toBe(text);
  await expect(question(page)).toContainText("Check that it's there.");
  await press(page, "Keep mine");
  await done(page, "Added 1 day, filled in 2 days and kept yours for 2 days.");
});

test("says what looks like a typo", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const days = Array.from({ length: 20 }, (_, n) => {
    const kg = n === 8 || n === 14 ? 8 : 80 + (n % 3) / 5;
    return `${date(n)},${kg},${n === 5 ? 21000 : 10000}`;
  });
  await choose(page, ["date,weight_kg,kcal", ...days].join("\n"));
  await expect(question(page)).toContainText(
    "The trend would leave out 2 weigh-ins as too far from the rest. They may be typos.",
  );
  await expect(question(page)).toContainText(
    "1 day in it has so many calories that there may be an extra digit.",
  );
  await press(page, "Import");
  await page.getByRole("link", { name: "See your entries" }).click();
  await expect.poll(() => marks(page, "cross")).toBe(2);
});

for (const how of ["throws", "aborts"] as const) {
  test(`changes nothing if saving ${how} partway through`, async ({ page }) => {
    await page.clock.setFixedTime(on(35));
    const fail = await failLater(page, how);
    await begin(page, here);
    await openImport(page);
    const before = await database(page);
    await choose(page, sample);
    await expect(question(page)).toBeVisible();
    await fail();
    await press(page, "Use the file's");
    await expect(question(page)).toContainText(
      "This couldn't be saved, so nothing has changed.",
    );
    await expect(question(page)).toBeFocused();
    expect(await database(page)).toEqual(before);
    // It works the second time.
    await press(page, "Use the file's");
    await expect(page.getByText("See your entries")).toBeVisible();
    expect(await database(page)).not.toEqual(before);
  });
}

test("asks again if something's logged in another tab first", async ({
  page,
  context,
}) => {
  await begin(page, [second]);
  await openImport(page);
  await choose(page, lines.join("\n"));
  await expect(question(page)).toContainText("1 day is new.");
  const other = await context.newPage();
  await other.clock.setFixedTime(on(20));
  await other.goto("/");
  await comeBack(other, [{ ...first, weight_kg: 79 }]);
  await press(page, "Import");
  await expect(question(page)).toContainText("What's here has changed");
  await expect(question(page)).toContainText("1 day here has different weights");
  await expect(question(page)).toBeFocused();
  expect((await database(page)).days).toEqual([{ ...first, weight_kg: 79 }, second]);
  await press(page, "Use the file's");
  await done(page, "Used the file's numbers for 1 day.");
  expect((await database(page)).days).toEqual(two);

  // The other tab can also log everything that's in the file.
  await comeBack(other, [{ ...first, kcal: null }]);
  await choose(page, lines.join("\n"));
  await expect(question(page)).toContainText("1 day here would get");
  await comeBack(other, [first]);
  await press(page, "Import");
  await done(page, NOTHING);
});

test("ignores a second press while it's saving", async ({ page }) => {
  await begin(page);
  await openImport(page);
  await choose(page, lines.join("\n"));
  await question(page)
    .getByRole("button", { name: "Import" })
    .evaluate((button: HTMLElement) => {
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function (value, key) {
        this.transaction.addEventListener("complete", () => button.click());
        return put.call(this, value, key);
      };
      button.click();
    });
  await done(page, "Added 2 days.");
  await comeBack(page);
  await done(page, "Added 2 days.");
});

test("works with 20 years of entries", async ({ page }) => {
  test.slow();
  const count = 20 * 365;
  const years = Array.from({ length: count }, (_, n) => ({
    date: date(20 - count + n),
    weight_kg: 90 + Math.round(80 * Math.sin(n / 200)) / 10,
    kcal: 2300 + ((n * 37) % 300),
  }));
  // Half of them are here already, and one in seven of those is different.
  const mine = years
    .slice(0, count / 2)
    .map((day, n) => (n % 7 ? day : { ...day, kcal: 2000 }));
  await begin(page, mine);
  await openImport(page);
  const content = [
    "date,weight_kg,kcal,protein_g,waist_cm",
    ...years.map((day) => `${day.date},${day.weight_kg},${day.kcal}.0,120.5,88.0`),
  ].join("\r\n");
  const began = Date.now();
  await choose(page, content);
  await expect(question(page)).toContainText("3,650 days are new.");
  await expect(question(page)).toContainText("522 days here have different calories");
  // Checking each weigh-in by itself would take minutes.
  expect(Date.now() - began).toBeLessThan(10_000);
  await press(page, "Use the file's");
  await done(
    page,
    "Added 3,650 days, filled in 3,650 days and used the file's numbers for 522 days.",
  );
  expect((await database(page)).days).toEqual(
    years.map((day) => ({ ...day, protein_g: 120.5, waist_cm: 88 })),
  );
  await choose(page, content);
  await done(page, NOTHING);
});

test("needs setup first, and says so there", async ({ page }) => {
  await page.goto("/#import");
  await expect(
    page.getByText(
      "You can import from MacroFactor, Cronometer or trendline's terminal app once you've set up.",
    ),
  ).toBeVisible();
  await expect(importPicker(page)).toBeHidden();
  await fillIn(page);
  await start(page);
  await expect(importPicker(page)).toBeVisible();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(card(page, "Log")).toBeVisible();
  // It isn't suggested on the main screen.
  await expect(page.getByRole("main")).not.toContainText("mport");
});

test("can be done by keyboard alone", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  // Playwright only starts catching these once something listens, which can be too late.
  const choosing = page.waitForEvent("filechooser");
  await begin(page, here);
  await openDays(page);
  await page.getByRole("link", { name: "Import entries" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Import", exact: true }),
  ).toBeFocused();
  // Back, then the links to backups and the template.
  for (let n = 0; n < 4; n++) await page.keyboard.press("Tab");
  await expect(importPicker(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await (await choosing).setFiles(csv(clash));
  await expect(question(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Keep mine" })).toBeFocused();
  await page.keyboard.press("Enter");
  await done(page, "Added 1 day, filled in 2 days and kept yours for 2 days.");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "trendline" })).toBeFocused();
  await expect(weight(page)).toBeVisible();
});

test("fills in what 0.6.0 left out of the same file, and keeps what's been corrected", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(`${terminal.today}T12:00`));
  const days: Entry[] = terminal.days;
  // It only kept these, and had no day with neither.
  const kept = days
    .map(({ date, weight_kg, kcal }) => ({ date, weight_kg, kcal }))
    .filter(({ weight_kg, kcal }) => weight_kg !== null || kcal !== null);
  const at = kept.findIndex(({ weight_kg }) => weight_kg !== null);
  kept[at] = { ...kept[at], weight_kg: 77.7 };
  await begin(page, kept);
  await openImport(page);
  await choose(page, sample);
  await expect(question(page)).toContainText("1 day here has different weights: ");
  await press(page, "Keep mine");
  await expect(
    page.getByText(/filled in \d+ days and kept yours for 1 day/),
  ).toBeVisible();
  expect((await database(page)).days).toEqual(
    days.map((day) => (day.date === kept[at].date ? { ...day, weight_kg: 77.7 } : day)),
  );
});
