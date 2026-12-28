import { readFileSync } from "node:fs";
import { constants, deflateRawSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { begin, database, type Entry, importPicker, openImport } from "./app";
import { parts, spreadsheet, zip } from "./spreadsheet";

/** What the terminal app reads from macrofactor.xlsx. See scripts/macrofactor.py. */
const terminal: {
  today: string;
  days: Entry[];
  unsourced: Entry[];
  estimates: Entry[];
} = JSON.parse(readFileSync(new URL("macrofactor.json", import.meta.url), "utf8"));
const sample = readFileSync(new URL("macrofactor.xlsx", import.meta.url));

const question = (page: Page) =>
  page.getByRole("region", { name: /^(Import this|Where did|Add your)/ });
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const choose = (page: Page, buffer: Buffer, name = "MacroFactor.xlsx") =>
  importPicker(page).setInputFiles({
    name,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });

test.beforeEach(({ page }) =>
  page.clock.setFixedTime(new Date(`${terminal.today}T12:00`)),
);

/** What's kept of a day: no food if it wasn't over or logged. */
function finished({ protein_g, fat_g, carbs_g, fibre_g, ...day }: Entry): Entry {
  const isLogged = day.date !== terminal.today && day.kcal !== 0;
  const food = { protein_g, fat_g, carbs_g, fibre_g };
  // A day that's missing from the sheet for food can still have the rest.
  const eaten = Object.entries(food).filter(([, grams]) => grams !== undefined);
  return isLogged ? { ...day, ...Object.fromEntries(eaten) } : { ...day, kcal: null };
}

test("imports what the terminal app reads from the same file", async ({ page }) => {
  await begin(page);
  const before = await database(page);
  await openImport(page);
  await choose(page, sample);
  await expect(question(page)).toBeFocused();
  await expect(question(page)).toContainText(
    "It has 2 body fat estimates, from Tue 20 January 2026 to Wed 4 February 2026, that you made by eye in MacroFactor.",
  );
  await press(page, "Add them");
  await expect(question(page)).toContainText(
    "The file has 31 readings, from Wed 7 January 2026 to Fri 13 February 2026",
  );
  await page.getByRole("radio", { name: "A scale" }).check();
  await page.getByLabel("Which scale, and which mode?").fill("Bathroom");
  await press(page, "Next");
  await expect(question(page)).toContainText(
    "It has weights, calories, macros, fibre, body fat and measurements for 39 days, from Mon 5 January 2026 to Fri 13 February 2026.",
  );
  for (const says of [
    "Food from Fri 13 February 2026 on is left out, as that day may not have been over when you exported the file.",
    "Food of 0 on 3 days is left out, as those days may not have been logged.",
    "Its Bust is saved as chest, and its Chest as underbust.",
    "39 days are new.",
  ]) {
    await expect(question(page)).toContainText(says);
  }
  await press(page, "Import");
  await expect(page.getByText("Added 39 days.")).toBeVisible();
  const after = await database(page);
  const readings = (all: Entry[], source: object, on: string) =>
    all
      .filter(({ date }) => date === on)
      .map(({ date: _, ...span }) => ({ ...source, ...span }));
  expect(after).toEqual({
    ...before,
    days: terminal.days
      .map(finished)
      .map((day) => {
        const body_fat = [
          ...readings(terminal.estimates, { method: "eye", device: "" }, day.date),
          ...readings(
            terminal.unsourced,
            { method: "scale", device: "Bathroom" },
            day.date,
          ),
        ];
        return body_fat.length ? { ...day, body_fat } : day;
      })
      .filter((day) => Object.values(day).filter((value) => value !== null).length > 1),
  });

  await choose(page, sample);
  await expect(
    page.getByText("Everything else in this file is already here. Nothing changed."),
  ).toContainText("Food of 0 on 3 days is left out");
  expect(await database(page)).toEqual(after);
});

const FOOD = ["Date", "Calories (kcal)"];
const WEIGHT = ["Date", "Weight (kg)"];
/** Thursday has 640 calories, as it was made at lunchtime. They import it on Friday. */
const lunchtime = spreadsheet({
  "Calories & Macros": [FOOD, [46064, 2100], [46065, 640]],
  "Scale Weight": [WEIGHT, [46065, 80.4]],
});
const wednesday = { date: "2026-02-11", weight_kg: null, kcal: 2100 };
const thursday = { date: "2026-02-12", weight_kg: 80.4, kcal: null };
for (const [name, from, days] of [
  ["MacroFactor-20260212123005.xlsx", "Thu 12", [wednesday, thursday]],
  ["MacroFactor-20260212123005 (1).xlsx", "Thu 12", [wednesday, thursday]],
  ["Food 20260212123005.xlsx", null, [wednesday, { ...thursday, kcal: 640 }]],
  ["MacroFactor-20260200123005.xlsx", null, [wednesday, { ...thursday, kcal: 640 }]],
] as const) {
  test(`leaves out calories by the day in the name ${name}`, async ({ page }) => {
    await begin(page);
    await openImport(page);
    await choose(page, lunchtime, name);
    await expect(question(page)).toContainText(
      "It has weights and calories for 2 days",
    );
    const says = question(page).getByText(/^Food from .* on is left out/);
    if (from) await expect(says).toContainText(`from ${from} February 2026 on`);
    else await expect(says).toBeHidden();
    await press(page, "Import");
    await expect(page.getByText("Added 2 days.")).toBeVisible();
    expect((await database(page)).days).toEqual(days);
  });
}

test("leaves out food that's planned", async ({ page }) => {
  await begin(page);
  await openImport(page);
  // Friday, then a week and nearly 80 years later.
  const food = [FOOD, [46065, 2100], [46066, 640], [46073, 2000], [75000, 2000]];
  const planned = spreadsheet({
    "Calories & Macros": food,
    "Scale Weight": [WEIGHT, [46066, 80.4]],
  });
  // It's Saturday already where this name is from.
  await choose(page, planned, "MacroFactor-20260214003005.xlsx");
  await expect(question(page)).toContainText("Food from Fri 13 February 2026 on");
  await press(page, "Import");
  await expect(page.getByText("Added 2 days.")).toBeVisible();
  const after = await database(page);
  expect(after.days).toEqual([
    { ...thursday, weight_kg: null, kcal: 2100 },
    { ...thursday, date: "2026-02-13" },
  ]);

  const late = { "Calories & Macros": food, "Scale Weight": [WEIGHT, [46073, 80]] };
  await choose(page, spreadsheet(late));
  await expect(alert(page)).toContainText(
    'Row 2 of "Scale Weight" has the date Fri 20 February 2026.',
  );
  await expect(question(page)).toBeHidden();
  expect(await database(page)).toEqual(after);
});

const alert = (page: Page) => page.getByRole("alert");

test("says how to make a Granular Export if it's another file", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const before = await database(page);
  await choose(
    page,
    spreadsheet({
      "Weight Trend": [
        ["Date", "Trend Weight (kg)"],
        [46027, 55],
      ],
      "Quick Export": [
        ["Date", "Calories (kcal)"],
        [46027, 2000],
      ],
    }),
  );
  await expect(alert(page)).toContainText("Granular Export");
  await expect(question(page)).toBeHidden();
  expect(await database(page)).toEqual(before);
});

test("names a unit it can't read", async ({ page }) => {
  await begin(page);
  await openImport(page);
  for (const [sheet, title] of [
    ["Calories & Macros", "Calories (kJ)"],
    ["Calories & Macros", "Energy (kJ)"],
    ["Scale Weight", "Weight (st)"],
  ]) {
    await choose(
      page,
      spreadsheet({
        [sheet]: [
          ["Date", title],
          [46027, 70],
        ],
      }),
    );
    await expect(alert(page)).toContainText(
      `The "${sheet}" sheet has a column this app doesn't know: "${title}". Weights have to be in kg or lb, calories in kcal, food in g, and measurements in cm or in.`,
    );
    await expect(question(page)).toBeHidden();
  }
});

const monday = { date: "2026-01-05", weight_kg: 80.4, kcal: null };
const fine: [name: string, content: Buffer, ...days: Entry[]][] = [
  [
    "pounds, and no calories",
    spreadsheet({
      "Scale Weight": [
        ["Date", "Weight (lbs)"],
        [46027, 177.2],
      ],
    }),
    { ...monday, weight_kg: 177.2 * 0.45359237 },
  ],
  [
    "only calories",
    spreadsheet({
      "Calories & Macros": [
        ["Date", "Calories (kcal)"],
        [46027, 2018.4],
      ],
    }),
    { ...monday, weight_kg: null, kcal: 2018.4 },
  ],
  [
    "a blank in the middle of a row",
    spreadsheet({
      "Calories & Macros": [
        ["Date", "Calories (kcal)", "Fat (g)"],
        [46027, 2018.4, 60],
        [46028, null, 70],
      ],
    }),
    { ...monday, weight_kg: null, kcal: 2018.4, fat_g: 60 },
    { date: "2026-01-06", weight_kg: null, kcal: null, fat_g: 70 },
  ],
  [
    "dates that count from 1904",
    (() => {
      const files = parts({
        "Scale Weight": [
          ["Date", "Weight (kg)"],
          [46027 - 1462, 80.4],
        ],
      });
      files["xl/workbook.xml"] = files["xl/workbook.xml"].replace(
        "<sheets>",
        '<workbookPr date1904="1"/><sheets>',
      );
      return zip(files);
    })(),
    monday,
  ],
];
for (const [name, content, ...days] of fine) {
  test(`reads a spreadsheet with ${name}`, async ({ page }) => {
    await begin(page);
    await openImport(page);
    await choose(page, content);
    await press(page, "Import");
    await expect(page.getByText(/^Added \d days?\./)).toBeVisible();
    expect((await database(page)).days).toEqual(days);
  });
}

test("changes nothing if a file is damaged", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const before = await database(page);
  const { "xl/worksheets/sheet0.xml": sheet, ...rest } = parts({
    "Scale Weight": [["Date"], [46027]],
  });
  const wrong: [name: string, content: Buffer][] = [
    ["cut short", sample.subarray(0, 9000)],
    ["cut very short", sample.subarray(0, 2000)],
    ["cut by one byte", sample.subarray(0, -1)],
    [
      "that unpacks to something else",
      zip({
        ...rest,
        "xl/worksheets/sheet0.xml": {
          packed: deflateRawSync(sheet),
          size: sheet.length,
        },
      }),
    ],
    ["without a sheet that it lists", zip(rest)],
    [
      "with half a sheet",
      zip({ ...rest, "xl/worksheets/sheet0.xml": sheet.slice(0, -30) }),
    ],
    [
      "without its text",
      zip({
        ...rest,
        "xl/worksheets/sheet0.xml": sheet,
        "xl/sharedStrings.xml": "<sst/>",
      }),
    ],
  ];
  for (const [name, content] of wrong) {
    await choose(page, content);
    await expect(alert(page), name).toContainText("or it's damaged.");
    await expect(question(page), name).toBeHidden();
    // So that the next one can't pass because of this one.
    await choose(page, sample);
    await expect(question(page), name).toBeVisible();
    await expect(alert(page), name).toBeEmpty();
  }
  expect(await database(page)).toEqual(before);
});

test("stops unpacking a file that's too big, whatever size it says", async ({
  page,
}) => {
  await begin(page);
  await openImport(page);
  const { "xl/worksheets/sheet0.xml": sheet, ...rest } = parts({
    "Scale Weight": [
      ["Date", "Weight (kg)"],
      [46027, 80.4],
    ],
  });
  const big = sheet + " ".repeat(10_000_000);
  await choose(page, zip({ ...rest, "xl/worksheets/sheet0.xml": big }));
  await expect(alert(page)).toContainText("over 10 MB");
  await expect(question(page)).toBeHidden();

  // It's under 10 MB, unpacks to nearly 10 GB and says it's 1,000 bytes.
  const zeros = deflateRawSync(Buffer.alloc(64_000_000), {
    finishFlush: constants.Z_FULL_FLUSH,
  });
  const packed = Buffer.concat(Array(150).fill(zeros));
  const huge = zip({ ...rest, "xl/worksheets/sheet0.xml": { packed, size: 1000 } });
  const began = Date.now();
  await choose(page, huge);
  await expect(alert(page)).toContainText("or it's damaged.");
  await expect(question(page)).toBeHidden();
  // Some browsers would take 10 seconds to unpack it.
  expect(Date.now() - began).toBeLessThan(5000);
});

const BODY = [
  ...["Date", "Bust (in)", "Chest (in)", "Left Bicep (in)"],
  "Visual Body Fat Assessment (%)",
];
const nothing = { weight_kg: null, kcal: null };
const byEye = (low: number) => [{ method: "eye", device: "", low, high: low }];

test("reads a file with only body metrics, and asks before adding estimates", async ({
  page,
}) => {
  // A scale said the same as one of the estimates, which is still another reading.
  const scale = { method: "scale", device: "", low: 30, high: 30 };
  await begin(page, [{ date: "2026-01-05", ...nothing, body_fat: [scale] }]);
  await openImport(page);
  const file = spreadsheet({
    "Body Metrics": [BODY, [46027, 40, 35, 12, 30], [46028, null, 34.5, null, 29.5]],
  });
  await choose(page, file);
  await expect(question(page)).toContainText("Add your body fat estimates?");
  await press(page, "Leave them out");
  await expect(question(page)).toBeFocused();
  for (const says of [
    "It has measurements for 2 days",
    "Its Bust is saved as chest, and its Chest as underbust.",
    "2 body fat estimates are left out, as you chose.",
  ]) {
    await expect(question(page)).toContainText(says);
  }
  await press(page, "Import");
  await expect(page.getByText("Added 1 day and filled in 1 day.")).toBeVisible();
  const days: Entry[] = [
    {
      ...{ date: "2026-01-05", ...nothing },
      ...{ chest_cm: 40 * 2.54, underbust_cm: 35 * 2.54, left_upper_arm_cm: 12 * 2.54 },
      body_fat: [scale],
    },
    { date: "2026-01-06", ...nothing, underbust_cm: 34.5 * 2.54 },
  ];
  expect((await database(page)).days).toEqual(days);

  // They can change their mind, and aren't asked again once they've been added.
  await choose(page, file);
  await press(page, "Add them");
  await expect(question(page)).toContainText("2 days here would get body fat");
  await press(page, "Import");
  await expect(page.getByText("Filled in 2 days.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { ...days[0], body_fat: [...byEye(30), scale] },
    { ...days[1], body_fat: byEye(29.5) },
  ]);
  await choose(page, file);
  await expect(page.getByText("in this file is already here")).toBeVisible();
});

test("takes Chest as chest if Bust is never filled in", async ({ page }) => {
  await begin(page);
  await openImport(page);
  await choose(
    page,
    spreadsheet({ "Body Metrics": [BODY, [46027, null, 40, null, null]] }),
  );
  await expect(question(page)).not.toContainText("Bust");
  await press(page, "Import");
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { date: "2026-01-05", ...nothing, chest_cm: 40 * 2.54 },
  ]);
});

test("only takes a value that two sheets have if they agree", async ({ page }) => {
  await begin(page);
  await openImport(page);
  const both = (grams: number) =>
    spreadsheet({
      "Calories & Macros": [
        ["Date", "Calories (kcal)", "Protein (g)"],
        [46027, 2100, 120],
      ],
      Micronutrients: [
        ["Date", "Protein (g)", "Zinc (mg)", "Fiber (g)"],
        [46027, grams, 9, 25],
      ],
    });
  await choose(page, both(121));
  await expect(alert(page)).toContainText(
    'Row 2 of "Micronutrients" has a different protein for Mon 5 January 2026 than another sheet does.',
  );
  await choose(page, both(120));
  await press(page, "Import");
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect((await database(page)).days).toEqual([
    { ...monday, weight_kg: null, kcal: 2100, protein_g: 120, fibre_g: 25 },
  ]);
});
