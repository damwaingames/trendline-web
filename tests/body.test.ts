import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  comeBack,
  database,
  date,
  type Entry,
  on,
  own,
  problems,
  save,
} from "./app";

/** What the terminal app shows them. See scripts/body.py. */
type Row =
  | { needs: string }
  /** `last` and `first` are how far it is from those, or "" without any. */
  | { latest: string; last: string; first: string; date: string };
/** The start, the end and how far it moved. */
type Moved = [number, number, number];
interface Scale {
  name: string;
  first: string;
  last: string;
  too_soon: boolean;
  scale: Moved;
  estimate: Moved;
  verdict: "opposite" | "same" | "barely" | "less" | "more";
  /** The scale's from the estimate's, as "1.2 points higher". */
  apart: string;
  dexas: { date: string; apart: string }[];
}
interface Seen {
  measured: Record<string, Row>;
  /** Only for the garments that have a system. */
  sizes: ({ garment: string } & Row)[];
  scales: {
    /** The first line, which says why there's no more if there isn't. */
    says: string;
    names: string[];
    /** What the estimate starts from. */
    from?: { method: "dexa" | "eye"; date: string };
    each: Scale[];
  };
}
interface Visit {
  day: number;
  settings: { height_cm: number | null; sizes: Record<string, string | null> };
  days: Entry[];
  /** What they rename a scale to before looking. It has no name if it's "". */
  rename: { from: string; to: string; refused: boolean } | null;
  seen: Seen;
}

const file = new URL("body.json", import.meta.url);
const { people }: { people: { name: string; visits: Visit[] }[] } = JSON.parse(
  readFileSync(file, "utf8"),
);

const day = (text: string) =>
  new Date(`${text} UTC`)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" })
    .replace(",", "");

/** What's on the page, with each row's name, its number and the rest of its text. */
const rowsIn = (page: Page, name: string) =>
  card(page, name)
    .getByRole("listitem")
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll("span:not(.more)")].map((part) =>
          part.textContent?.trim(),
        ),
      ),
    );

const NAMES: Record<string, string> = {
  bmi: "BMI",
  waist_to_hip: "Waist to hip",
  waist_to_height: "Waist to height",
};
const nameOf = (name: string) => {
  const words = name.replace("_cm", "").replaceAll("_", " ");
  return NAMES[name] ?? words[0].toUpperCase() + words.slice(1);
};
const NEEDS: Record<string, string> = {
  "Needs your height.": "Needs your height, in settings",
  "Needs both on one day.": "Needs both on one day",
  "Needs a waist.": "Needs a waist",
  "Log a weight to see this.": "Needs a weigh-in",
};
/** "-0.5" is "Down 0.5". */
const moved = (change: string) =>
  change === "0"
    ? "No change"
    : `${change.startsWith("-") ? "Down" : "Up"} ${change.slice(1)}`;

/** What each row is worked out from, to find the dates that it's compared with. */
const FROM: Record<string, string[]> = {
  waist_to_hip: ["waist_cm", "hip_cm"],
  waist_to_height: ["waist_cm"],
  bmi: ["weight_kg"],
};
/** The app also says which dates those are, and only says it once if they're the same. */
function shown(row: Exclude<Row, { needs: string }>, from: string[], days: Entry[]) {
  const dates = days
    .filter((day) => from.every((name) => day[name]))
    .map(({ date }) => date)
    .sort();
  expect(day(dates[dates.length - 1])).toBe(day(row.date));
  const changes = [];
  if (row.last) changes.push(`${moved(row.last)} since ${day(dates.slice(-2)[0])}`);
  if (dates.length > 2) changes.push(`${moved(row.first)} since ${day(dates[0])}`);
  return [row.latest, day(row.date), ...changes];
}

const GARMENTS: Record<string, { name: string; from: string[]; needs: string }> = {
  dress: {
    name: "Dress",
    from: ["chest_cm", "waist_cm", "hip_cm"],
    needs: "Needs chest, waist and hip on one day",
  },
  bra: {
    name: "Bra",
    from: ["underbust_cm", "chest_cm"],
    needs: "Needs underbust and chest on one day",
  },
  trousers: { name: "Trousers", from: ["waist_cm"], needs: "Needs waist" },
  shirt: { name: "Shirt", from: ["neck_cm"], needs: "Needs neck" },
  jacket: { name: "Jacket", from: ["chest_cm"], needs: "Needs chest" },
};
const UNITS: Record<string, string> = { in: "inches" };

async function checkSizes(page: Page, { settings, seen }: Visit, days: Entry[]) {
  const sizes = card(page, "Clothing sizes");
  if (!seen.sizes.length) {
    await expect(sizes).toBeHidden();
    return;
  }
  const rows = seen.sizes.map((row) => {
    const { name, from, needs } = GARMENTS[row.garment];
    const system = settings.sizes[row.garment] ?? "";
    const title = `${name} (${UNITS[system] ?? system})`;
    if ("needs" in row) return [title, needs];
    const dates = days
      .filter((day) => from.every((length) => day[length]))
      .map(({ date }) => date)
      .sort();
    const was = (from: string, date: string) => {
      const then = from.replace("from ", "");
      if (then === row.latest) return [`No change since ${day(date)}`];
      return then ? [`Was ${then} on ${day(date)}`] : [];
    };
    return [
      title,
      row.latest === "no size" ? "No size" : row.latest,
      day(row.date),
      ...(dates.length > 1 ? was(row.last, dates.slice(-2)[0]) : []),
      ...(dates.length > 2 ? was(row.first, dates[0]) : []),
    ];
  });
  await expect.poll(() => rowsIn(page, "Clothing sizes")).toEqual(rows);
}

const VERDICTS: Record<Scale["verdict"], string> = {
  opposite: "opposite directions",
  same: "about as much as the estimate",
  barely: "barely moved",
  less: "moved less than the estimate",
  more: "moved more than the estimate",
};
const percents = ([start, now, change]: Moved) => {
  const how = change
    ? `${change > 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}`
    : "no change";
  return `${start.toFixed(1)}% to ${now.toFixed(1)}%, ${how}`;
};
const labelOf = (name: string) => name || "Unnamed scale";

async function rename(page: Page, change: NonNullable<Visit["rename"]>) {
  await page.getByRole("button", { name: `Rename ${labelOf(change.from)}` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New name").fill(change.to);
  await dialog.getByRole("button", { name: "Save" }).click();
  if (change.refused) {
    await expect(dialog.getByLabel("New name")).toHaveAttribute("aria-invalid", "true");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  }
  await expect(dialog).toBeHidden();
}

const isBody = (day: Entry) =>
  Object.keys(day).some((name) => name === "body_fat" || name.endsWith("_cm"));
async function checkScales(page: Page, { scales }: Seen, hasBody: boolean) {
  const report = card(page, "Your scale's body fat");
  if (!scales.names.length) {
    // The terminal app says this whatever there is, even nothing.
    if (hasBody) await expect(report).toContainText("Log body fat from a scale");
    else await expect(report).toBeHidden();
    return;
  }
  const headings = report.getByRole("heading", { level: 3 });
  if (scales.each.length) {
    await expect(headings).toHaveText(scales.each.map(({ name }) => labelOf(name)));
  } else {
    // The terminal app doesn't list them here, so they're in another order.
    await expect(headings).toHaveCount(scales.names.length);
    const names = (await headings.allInnerTexts()).toSorted();
    expect(names).toEqual(scales.names.map(labelOf).toSorted());
  }
  if (!scales.from) {
    await expect(report).toContainText(
      scales.says.startsWith("Log a DEXA") ? "a DEXA or an estimate" : "a weigh-in",
    );
    await expect(report.locator("dl")).toHaveCount(0);
    return;
  }
  const { method, date } = scales.from;
  await expect(report).toContainText(
    `your ${method === "dexa" ? "DEXA" : "estimate"} on ${day(date)}`,
  );
  for (const each of scales.each) {
    const part = report.getByRole("region", {
      name: labelOf(each.name),
      exact: true,
    });
    await expect(part).toContainText(`${day(each.first)} to ${day(each.last)}`);
    const figures = part.locator("dd");
    if (each.too_soon) {
      await expect(part).toContainText("two weeks");
      await expect(figures).toHaveCount(0);
    } else {
      await expect(figures).toHaveText([each.scale, each.estimate].map(percents));
      await expect(part).toContainText(VERDICTS[each.verdict]);
      const isSame = each.verdict === "same";
      await expect(part.getByText(/^It reads /)).toHaveCount(isSame ? 1 : 0);
      if (isSame) await expect(part).toContainText(`It reads ${each.apart}`);
    }
    await expect(part.getByRole("listitem")).toHaveText(
      each.dexas.map(({ date, apart }) => `${day(date)}: ${apart}`),
    );
  }
}

async function check(page: Page, visit: Visit, days: Entry[]) {
  const { settings, seen } = visit;
  const { measured } = seen;
  const lengths = Object.entries(measured).flatMap(([name, row]) =>
    name.endsWith("_cm") && !("needs" in row)
      ? [[nameOf(name), ...shown(row, [name], days)]]
      : [],
  );
  await expect.poll(() => rowsIn(page, "Measurements")).toEqual(lengths);
  const { height_cm } = settings;
  const ratios = Object.keys(FROM).map((name) => {
    const row = measured[name];
    if ("needs" in row) return [nameOf(name), NEEDS[row.needs]];
    return [nameOf(name), ...shown(row, FROM[name], days)];
  });
  await expect
    .poll(() => rowsIn(page, "Ratios and BMI"))
    .toEqual(lengths.length || height_cm ? ratios : []);
  await checkSizes(page, visit, days);
  await checkScales(page, seen, [...days].some(isBody));
}

for (const { name, visits } of people) {
  test(`matches the terminal app for someone who ${name}`, async ({ page }) => {
    await page.clock.setFixedTime(on(visits[0].day));
    await begin(page);
    const logged = new Map<string, Entry>();
    for (const visit of visits) {
      for (const day of visit.days) {
        logged.set(day.date, { ...logged.get(day.date), ...day });
      }
      await page.clock.setFixedTime(on(visit.day));
      await comeBack(page, visit.days, { plan: own, ...visit.settings });
      await page.goto("/#body");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Body");
      if (visit.rename) await rename(page, visit.rename);
      await check(page, visit, [...logged.values()]);
      await page.goto("/#home");
    }
  });
}

test("opens the chart of a measurement from its row", async ({ page }) => {
  await page.clock.setFixedTime(on(0));
  const day = { date: date(0), weight_kg: 80, kcal: 2300, waist_cm: 90, hip_cm: 100 };
  await begin(page, [day]);
  await page.goto("/#body");
  await page.getByRole("button", { name: /^Hip/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Charts");
  await expect(card(page, "Hip")).toContainText("100.0 cm");
});

const bodyLink = (page: Page) => page.getByRole("link", { name: "Body", exact: true });

test("only links to it from the main screen once there's something of theirs to show", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(0));
  const weighed = { date: date(0), weight_kg: 80, kcal: 2300 };
  await begin(page, [weighed]);
  await expect(card(page, "Trend weight")).toBeVisible();
  await expect(bodyLink(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await bodyLink(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Body");
  await expect(page.getByRole("main").getByRole("region")).toHaveText([
    /^Measurements\s*Nothing's measured yet/,
  ]);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  for (const more of [
    { hip_cm: 100 },
    { body_fat: [{ method: "eye", device: "", low: 30, high: 35 }] },
  ]) {
    await comeBack(page, [{ ...weighed, ...more }]);
    await expect(bodyLink(page)).toBeVisible();
    await comeBack(page, [weighed]);
    await expect(bodyLink(page)).toHaveCount(0);
  }
});

const measured: Entry[] = [0, 14, 28].map((day, n) => ({
  date: date(day),
  weight_kg: 80 - n,
  kcal: 2300,
  waist_cm: 90 - n * 2,
  hip_cm: 104 - n,
  chest_cm: 98 - n,
  underbust_cm: 80,
  body_fat: [
    { method: "scale", device: "Bathroom", low: 35 - n, high: 35 - n },
    ...(n ? [] : [{ method: "dexa", device: "", low: 33, high: 33 }]),
  ],
}));

test("has the same measurements, sizes and settings for them on a care team's diet, and no targets", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(28));
  await begin(page, measured);
  const plan = { kind: "supervised", kcal: 800 };
  const goals = { weight_kg: 60, bmi: 22, body_fat: { low: 25, high: 25 } };
  await comeBack(page, [], { unit: "kg", plan, goals });
  await page.goto("/#settings");
  await page.getByText("Height and clothing sizes", { exact: true }).click();
  await page.getByLabel("Height", { exact: true }).fill("500");
  await save(page);
  await expect(problems(page)).toHaveCount(1);
  await page.getByLabel("Height", { exact: true }).fill("170");
  await page.getByLabel("Dress size").selectOption("UK");
  await save(page);
  await bodyLink(page).click();
  await expect(card(page, "Clothing sizes").getByRole("listitem")).toHaveCount(1);
  await expect(card(page, "Measurements").getByRole("listitem")).toHaveCount(4);
  await expect(card(page, "Ratios and BMI")).toContainText("27.0");
  await expect(card(page, "Your scale's body fat")).toContainText("Bathroom");
  await expect(page.getByRole("main")).not.toContainText(/target|goal|macro/i);
  // What they'd set before is kept, in case they need it again.
  const { settings } = await database(page);
  expect(settings).toContainEqual(
    expect.objectContaining({ height_cm: 170, goals, plan }),
  );
});

test("shows each garment only once it has a system, and can turn it off again", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(28));
  await begin(page, measured);
  const sizes = card(page, "Clothing sizes");
  const choose = async (garment: string, option: string) => {
    await page.goto("/#settings");
    await page.getByText("Height and clothing sizes", { exact: true }).click();
    await page.getByLabel(garment).selectOption(option);
    await save(page);
    await expect(card(page, "Log")).toBeVisible();
    await page.goto("/#body");
  };
  await page.goto("/#body");
  await expect(card(page, "Measurements")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/size/i);
  await choose("Bra size", "AU/NZ");
  await expect(sizes.getByRole("listitem")).toHaveText([/^Bra \(AU\/NZ\)/]);
  await choose("Trousers size", "Inches");
  await expect(sizes.getByRole("listitem")).toHaveText([
    /^Bra/,
    /^Trousers \(inches\)/,
  ]);
  await choose("Bra size", "Off");
  await expect(sizes.getByRole("listitem")).toHaveText([/^Trousers/]);
  await choose("Trousers size", "Off");
  await expect(card(page, "Measurements")).toBeVisible();
  await expect(sizes).toBeHidden();
});

test("works by keyboard alone on a narrow phone with text at 200%", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.setFixedTime(on(28));
  await begin(page, measured);
  const enlarge = () =>
    page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
  const fits = async () => {
    const tooWide = await page.evaluate(() =>
      [...document.querySelectorAll("main *, dialog *")]
        .filter((one) => one.getBoundingClientRect().right > 320.5)
        .map((one) => one.outerHTML.slice(0, 80)),
    );
    expect(tooWide).toEqual([]);
  };
  /** Moves on until focus is on something called this, as someone would without a mouse. */
  const tabTo = async (name: string) => {
    for (let n = 0; n < 60; n++) {
      await page.keyboard.press("Tab");
      const text = await page.evaluate(() => {
        const at = document.activeElement as HTMLInputElement | null;
        const label = at?.labels?.[0] ?? at;
        return at?.ariaLabel ?? label?.textContent;
      });
      if (text?.trim() === name) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  await enlarge();
  await page.goto("/#settings");
  await tabTo("Height and clothing sizes");
  await page.keyboard.press("Enter");
  await tabTo("Height");
  await page.keyboard.type("170");
  for (const garment of ["Dress", "Bra", "Trousers", "Shirt", "Jacket"]) {
    await tabTo(`${garment} size`);
    await expect(page.locator(":focus")).toHaveAccessibleDescription(/^From your /);
    await page.keyboard.press("ArrowDown");
  }
  await fits();
  await tabTo("Save");
  await page.keyboard.press("Enter");
  await expect(card(page, "Log")).toBeVisible();
  await fits();
  await tabTo("Body");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(card(page, "Clothing sizes").getByRole("listitem")).toHaveCount(5);
  await fits();

  await tabTo("Rename Bathroom");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("New name")).toBeFocused();
  await fits();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  const announced = page.getByRole("status").filter({ hasText: /\S/ });
  await expect(announced).toHaveText(await problems(page).innerText());
  await expect(page.getByLabel("New name")).toBeFocused();
  await page.keyboard.type("Attic");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Rename Attic" })).toBeFocused();
  await expect(announced).toHaveText(/Attic/);
});
