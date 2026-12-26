import { expect, type Page, test } from "@playwright/test";
import { card, comeBack, date, type Entry, graph, on, setUp } from "./app";

/** 120 days of losing 0.05 kg a day from 90 kg, with a typo on day 100. */
const days: Entry[] = Array.from({ length: 120 }, (_, day) => ({
  date: date(day),
  weight_kg: day === 100 ? 58.5 : Math.round((90 - day * 0.05) * 10) / 10,
  kcal: 2100,
}));

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(on(119));
  await setUp(page, { weight: "84.1", burn: "2500" });
  await comeBack(page, days);
});

const readout = (page: Page) => page.locator(".readout");
const dots = (page: Page) => page.locator(".plot .dot");

test("chooses a day by keyboard", async ({ page }) => {
  await expect(graph(page)).toHaveAttribute(
    "aria-valuetext",
    /^Mon 4 May\. Trend 84\.\d kg\. Weigh-in 84\.\d kg\.$/,
  );
  await graph(page).focus();
  const steps: [key: string, day: string][] = [
    ["ArrowLeft", "Sun 3 May"],
    ["PageDown", "Sun 26 April"],
    ["ArrowRight", "Mon 27 April"],
    ["ArrowUp", "Tue 28 April"],
    ["ArrowDown", "Mon 27 April"],
    ["PageUp", "Mon 4 May"],
    ["ArrowRight", "Mon 4 May"],
    ["Home", "Tue 3 February"],
    ["ArrowLeft", "Tue 3 February"],
    ["End", "Mon 4 May"],
  ];
  for (const [key, day] of steps) {
    await page.keyboard.press(key);
    await expect(readout(page)).toContainText(day);
    await expect(graph(page)).toHaveAttribute("aria-valuetext", new RegExp(`^${day}`));
  }
});

// TalkBack sets the value itself instead of pressing a key, which Chrome only allows for a
// real range input.
test("chooses a day when a screen reader changes the value", async ({ page }) => {
  await graph(page).fill("0");
  await expect(readout(page)).toContainText("Tue 3 February");
  await page.getByRole("button", { name: "Everything" }).click();
  await graph(page).fill("119");
  await expect(readout(page)).toContainText("Mon 4 May");
  await graph(page).press("ArrowLeft");
  await expect(readout(page)).toContainText("Sun 3 May");
});

test("chooses a day by pointing", async ({ page }) => {
  await graph(page).scrollIntoViewIfNeeded();
  const box = await graph(page).boundingBox();
  if (!box) throw new Error("no graph");
  await page.mouse.click(box.x + box.width - 2, box.y + 50);
  await expect(readout(page)).toContainText("Mon 4 May");
  await page.mouse.move(box.x + 2, box.y + 60, { steps: 4 });
  await expect(readout(page)).toContainText("Tue 3 February");
});

test.describe("with a touch screen", () => {
  test.use({ hasTouch: true });

  test("chooses the day that's tapped, without moving the page", async ({ page }) => {
    const box = async () => {
      const found = await graph(page).boundingBox();
      if (!found) throw new Error("no graph");
      return found;
    };
    // Only the top of it is on the screen.
    const { y: top } = await box();
    await page.evaluate((top) => scrollBy(0, top - innerHeight + 60), top);
    const scrolled = await page.evaluate(() => scrollY);
    const { x, y, width } = await box();
    await page.mouse.move(x + width * 0.3, y + 20);
    const pointed = await readout(page).innerText();
    await graph(page).press("End");
    await graph(page).blur();
    await page.evaluate((to) => scrollTo(0, to), scrolled);
    await page.touchscreen.tap(x + width * 0.3, y + 20);
    await expect(graph(page)).toBeFocused();
    await expect(readout(page)).toHaveText(pointed.replace(/\s+/g, " "));
    expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  });
});

test("lets a finger choose a day across it, and scroll the page up or down", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium can be sent real touches");
  await graph(page).scrollIntoViewIfNeeded();
  const box = await graph(page).boundingBox();
  if (!box) throw new Error("no graph");
  const session = await page.context().newCDPSession(page);
  const [x, y] = [box.x + box.width * 0.75, box.y + box.height * 0.75];
  const swipe = async (right: number, down: number) => {
    const at = (n: number) => [{ x: x + (right * n) / 8, y: y + (down * n) / 8 }];
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: at(0),
    });
    for (let n = 1; n <= 8; n++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: at(n),
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  };
  const scrolled = () => page.evaluate(() => scrollY);

  const start = await scrolled();
  await swipe(-box.width * 0.6, 10);
  await expect(readout(page)).not.toContainText("Mon 4 May");
  expect(await scrolled()).toBe(start);

  await graph(page).press("End");
  await swipe(5, -120);
  await expect.poll(scrolled).toBeGreaterThan(start + 60);
  await expect(readout(page)).toContainText("Mon 4 May");
});

test("lets two fingers zoom in on it, without choosing a day", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium can be sent real touches");
  await graph(page).scrollIntoViewIfNeeded();
  const box = await graph(page).boundingBox();
  if (!box) throw new Error("no graph");
  const session = await page.context().newCDPSession(page);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const fingers = (apart: number) => [
    { x: x - apart, y, id: 0 },
    { x: x + apart, y, id: 1 },
  ];
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", apart?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: apart ? fingers(apart) : [],
    });
  await touch("touchStart", 20);
  for (let apart = 30; apart <= 100; apart += 10) await touch("touchMove", apart);
  await touch("touchEnd");
  await expect
    .poll(() => page.evaluate(() => visualViewport?.scale))
    .toBeGreaterThan(1.5);
  await expect(readout(page)).toContainText("Mon 4 May");
});

test("opens on 3 months, and shows less or everything", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name });
  await expect(button("3 months")).toHaveAttribute("aria-pressed", "true");
  await expect(dots(page)).toHaveCount(90);
  await button("1 month").click();
  await expect(dots(page)).toHaveCount(29);
  await expect(button("1 month")).toHaveAttribute("aria-pressed", "true");
  await expect(button("3 months")).toHaveAttribute("aria-pressed", "false");
  await button("Everything").click();
  await expect(dots(page)).toHaveCount(119);
});

test("marks weigh-ins the trend left out by shape and in words", async ({ page }) => {
  await expect(page.locator(".plot .cross")).toHaveCount(1);
  await expect(page.locator(".key")).toContainText("Weigh-in left out of the trend");
  // A typo doesn't squash the rest.
  await expect(page.locator(".plot text").first()).toHaveText(/^8\d$/);
  await graph(page).focus();
  for (let day = 119; day > 100; day--) await page.keyboard.press("ArrowLeft");
  await expect(readout(page)).toContainText("Weigh-in 58.5 kg, left out");
  await expect(graph(page)).toHaveAttribute("aria-valuetext", /58\.5 kg, left out\.$/);

  await page.getByRole("button", { name: "1 month" }).click();
  await comeBack(page, [{ ...days[100], weight_kg: 85 }]);
  await expect(page.locator(".plot .cross")).toHaveCount(0);
  await expect(page.locator(".key")).not.toContainText("left out");
});

test("has the same numbers as a table, in their unit", async ({ page }) => {
  await comeBack(page, [{ ...days[118], weight_kg: null }], {
    unit: "lb",
    guess_kcal: 2500,
    plan: { kind: "own", goal: "stay", floor_kcal: 1500 },
  });
  await expect(card(page, "Trend weight")).toContainText(/18\d\.\d lb/);
  await page.getByText("Show as a table").click();
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows).toHaveCount(92);
  await expect(rows.nth(1)).toHaveText(/^\s*Mon 4 May\s*18\d\.\d\s*185\.4\s*$/);
  await expect(rows.nth(2)).toHaveText(/^\s*Sun 3 May\s*18\d\.\d\s*$/);
  await expect(rows.nth(20)).toHaveText(
    /^\s*Wed 15 April\s*18\d\.\d\s*129\.0\s*\(left out\)\s*$/,
  );
});

test("has its scale in their unit, and goes down when they lose weight", async ({
  page,
}) => {
  await comeBack(page, [], {
    unit: "lb",
    guess_kcal: 2500,
    plan: { kind: "own", goal: "stay", floor_kcal: 1500 },
  });
  // From about 195 lb to 185 lb.
  await expect(page.locator(".plot text").first()).toHaveText(/^18\d$/);
  await expect(page.locator(".plot text").last()).toHaveText(/^(19\d|200)$/);
  const share = await page.locator(".plot .trend").evaluate((line) => {
    const heights = (line.getAttribute("points") ?? "")
      .split(" ")
      .map((point) => Number(point.split(",")[1]));
    const height = line.closest("svg")?.clientHeight ?? 0;
    return (heights[heights.length - 1] - heights[0]) / height;
  });
  expect(share).toBeGreaterThan(0.4);
});

test("can be seen in light and dark", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const contrasts = await page.locator(".plot").evaluate((plot) => {
      const light = (colour: string) => {
        const [r, g, b] = (colour.match(/\d+/g) ?? []).map((part) => {
          const share = Number(part) / 255;
          return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const behind = light(
        getComputedStyle(plot.closest(".card") ?? plot).backgroundColor,
      );
      return (
        [
          [".trend", "stroke"],
          [".dot", "fill"],
          [".cross", "stroke"],
          ["text", "fill"],
        ] as const
      ).map(([name, part]) => {
        const mark = plot.querySelector(name);
        const front = mark ? light(getComputedStyle(mark)[part]) : behind;
        return (Math.max(front, behind) + 0.05) / (Math.min(front, behind) + 0.05);
      });
    });
    const [trend, dot, cross, text] = contrasts;
    for (const mark of [trend, dot, cross]) expect(mark).toBeGreaterThanOrEqual(3);
    expect(text).toBeGreaterThanOrEqual(4.5);
  }
});
