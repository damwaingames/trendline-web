import { expect, type Page } from "@playwright/test";
import {
  calories,
  card,
  csv,
  database,
  date,
  download,
  fillIn,
  hold,
  importPicker,
  isHeld,
  on,
  picker,
  save,
  saved,
  slowDatabase,
  start,
  upload,
  weight,
} from "./app";
import { type Name, test, versionOf } from "./builds";

test.use({ serviceWorkers: "allow" });
// In every tab, so that a day can't end partway through a test.
test.beforeEach(({ context }) => context.clock.setFixedTime(on(100)));

const shows = (page: Page, name: Name, options?: { timeout: number }) =>
  expect(page.getByRole("contentinfo")).toHaveText(
    `The ${name} build Version ${versionOf(name)}`,
    options,
  );
/** Once the first visit has saved everything for next time. */
const ready = (page: Page) =>
  // Its state isn't checked, as Safari can leave that behind until the next reload.
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
const caches_ = (page: Page) => page.evaluate(() => caches.keys());

async function begin(page: Page, url: string) {
  await page.goto(url);
  await fillIn(page, { burn: "2500" });
  await start(page);
  await expect(card(page, "Log")).toBeVisible();
}

/** Looks for a new version now, and waits until it's saved and ready to use. */
const find = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
    while (!registration?.waiting) await new Promise((next) => setTimeout(next, 20));
  });
const wait = (page: Page) =>
  page.evaluate(
    async () =>
      (await navigator.serviceWorker.getRegistration())?.waiting?.state ?? null,
  );

/** What the page sees when they look at something else, or come back. */
const look = (page: Page, state: "hidden" | "visible") =>
  page
    .evaluate((state) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state)
    // It can reload before this gets an answer.
    .catch(() => {});
/**
 * Checks that the new version hasn't been told to take over. The reload can come a second
 * after that, so not having reloaded yet wouldn't show much.
 */
async function stillWaits(page: Page) {
  await page.waitForTimeout(500);
  expect(await wait(page)).toBe("installed");
}
/** So that a reload can be told apart from never having reloaded. */
const mark = (page: Page) =>
  page.evaluate(() => Object.assign(window, { marked: true }));
const isMarked = (page: Page) => page.evaluate(() => "marked" in window);

test("opens and works with no connection after the first visit", async ({
  page,
  context,
  live,
}) => {
  const problems: string[] = [];
  // Otherwise the browser's own cache could hide something that wasn't saved.
  live.cacheable(false);
  await page.goto(live.url);
  await expect(page.getByLabel("Weight today")).toBeVisible();
  await ready(page);
  await page.close();
  live.offline(true);

  const later = await context.newPage();
  later.on("pageerror", (error) => problems.push(error.message));
  await begin(later, live.url);
  await calories(later).fill("2100");
  await save(later);
  await expect(saved(later)).toBeVisible();
  // These need the calculations.
  await expect(card(later, "Trend weight")).toContainText("80.4 kg");
  await expect(card(later, "TDEE")).toContainText("kcal");
  await later.getByRole("button", { name: "Accept" }).click();
  await expect(card(later, "This week's target")).toContainText("kcal a day");

  await later.reload();
  await expect(card(later, "This week's target")).toContainText("kcal a day");
  const before = await database(later);
  expect(before.days).toHaveLength(2);
  expect(before.weeks).toHaveLength(1);
  await later.goto(`${live.url}#backup`);
  const { text } = await download(later);
  await picker(later).setInputFiles(upload(text));
  await later.getByRole("button", { name: "Replace everything" }).click();
  await expect(later.getByText("Restored 2 days and 1 weekly target")).toBeVisible();
  expect(await database(later)).toMatchObject({
    days: before.days,
    weeks: before.weeks,
  });
  const file = await download(later, "Export as CSV");
  await later.goto(`${live.url}#import`);
  await importPicker(later).setInputFiles(csv(file.text));
  await expect(later.getByText("already here. Nothing changed.")).toBeVisible();
  await importPicker(later).setInputFiles(csv("date,kcal\n2026-01-05,2000"));
  await later.getByRole("button", { name: "Import", exact: true }).click();
  await expect(later.getByText("Added 1 day.")).toBeVisible();
  expect((await database(later)).days).toHaveLength(3);
  expect(problems).toEqual([]);
});

test("lets the page load before it saves everything", async ({ page, live }) => {
  // If both fetch the calculations at once, Safari sometimes fails the page's.
  const release = live.hold(".wasm");
  await page.goto(live.url);
  await expect.poll(() => live.asked.some((path) => path.endsWith(".wasm"))).toBe(true);
  await page.waitForTimeout(500);
  expect(live.asked).not.toContain("/sw.js");
  release();
  await expect(page.getByLabel("Weight today")).toBeVisible();
  await expect.poll(() => live.asked).toContain("/sw.js");
});

test("moves someone from the version before this one", async ({
  page,
  context,
  live,
}) => {
  live.deploy("before");
  await begin(page, live.url);
  await shows(page, "before");
  const { days } = await database(page);
  live.deploy("first");
  const other = await context.newPage();
  await other.goto(live.url);
  await page.reload();
  await shows(page, "first");
  await expect(weight(page)).toHaveValue("80.4");
  expect(await database(page)).toMatchObject({ days });
  await ready(page);
  live.offline(true);
  await page.reload();
  await shows(page, "first");
  await expect(weight(page)).toHaveValue("80.4");
});

test("moves to a new version when it's next opened, all at once", async ({
  page,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  live.deploy("second");
  await page.reload();
  // It opens straight away with what it has, then saves the new one by itself.
  await shows(page, "first");
  await expect.poll(() => wait(page), { timeout: 20_000 }).toBe("installed");
  await stillWaits(page);
  await shows(page, "first");
  live.asked.length = 0;
  await page.reload();
  await shows(page, "second");
  await expect(weight(page)).toHaveValue("80.4");
  // Everything came from what was saved, so none of it can be from another build.
  expect(live.asked.filter((path) => path !== "/sw.js")).toEqual([]);
  live.offline(true);
  await page.reload();
  await shows(page, "second");
  await expect(card(page, "Trend weight")).toContainText("80.4 kg");
});

test("moves to a new version while it's out of sight", async ({
  page,
  context,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  const other = await context.newPage();
  await other.goto(`${live.url}#days`);
  await shows(other, "first");
  live.deploy("second");
  await find(page);
  await shows(page, "first");
  await look(page, "hidden");
  await shows(page, "second");
  // The other tab goes too, so two versions are never open at once.
  await shows(other, "second");
  await expect(other.getByRole("heading", { name: "Logged days" })).toBeVisible();
});

test("looks for a new version when they come back after an hour", async ({
  page,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await shows(page, "first");
  // The browser looks by itself when a page opens, so that has to be over.
  await page.waitForTimeout(2500);
  live.deploy("second");
  live.asked.length = 0;
  const comeBack = async (minutes: number) => {
    await page.evaluate((minutes) => {
      const { now } = Date;
      Date.now = () => now() + minutes * 60_000;
    }, minutes);
    await look(page, "hidden");
    await look(page, "visible");
    await page.waitForTimeout(500);
  };
  await comeBack(50);
  expect(live.asked).toEqual([]);
  await comeBack(15);
  await expect.poll(() => wait(page)).toBe("installed");
  await look(page, "hidden");
  await shows(page, "second");
});

test("keeps what they're typing when a worker doesn't wait", async ({ page, live }) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await calories(page).fill("1987");
  await mark(page);
  // Turning offline use off can't wait, as it may be replacing a broken one.
  live.deploy("off");
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    // Firefox says if it removed itself before this finished.
    await registration?.update().catch(() => {});
  });
  const registered = () =>
    page.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    );
  await expect.poll(registered).toBe(0);
  // The page can wait a second before it reloads.
  await page.waitForTimeout(1500);
  await look(page, "hidden");
  await page.waitForTimeout(500);
  await look(page, "visible");
  expect(await isMarked(page)).toBe(true);
  await shows(page, "first");
  await expect(calories(page)).toHaveValue("1987");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await look(page, "hidden");
  await shows(page, "off");
  await expect(card(page, "Log")).toContainText("1,987 kcal");
});

test("still gives the site's own page for an address it doesn't have", async ({
  page,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await shows(page, "first");
  const response = await page.goto(`${live.url}nothing-here`);
  expect(response?.status()).toBe(404);
});

test("never saves files from two versions", async ({ page, live }) => {
  await begin(page, live.url);
  await ready(page);
  live.deploy("second");
  // The page is still the one from before.
  live.mix("/", "first");
  const failed = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update().catch(() => {});
    const { installing } = registration ?? {};
    if (!installing) return "redundant";
    while (["parsed", "installing"].includes(installing.state)) {
      await new Promise((next) => setTimeout(next, 20));
    }
    return installing.state;
  });
  expect(failed).toBe("redundant");
  expect(await wait(page)).toBeNull();
  expect(await caches_(page)).toHaveLength(1);
  await page.reload();
  await shows(page, "first");
  await expect(card(page, "Trend weight")).toContainText("80.4 kg");
  live.mix("/", null);
  await find(page);
  await page.reload();
  await shows(page, "second");
});

test("never reloads while they're typing, in any tab", async ({
  page,
  context,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  const other = await context.newPage();
  await other.goto(live.url);
  await expect(weight(other)).toBeVisible();
  live.deploy("second");
  await find(page);
  await calories(page).fill("1987");
  await mark(page);
  for (const tab of [page, other]) {
    await look(tab, "hidden");
    await stillWaits(tab);
    await shows(tab, "first");
    await look(tab, "visible");
  }
  // Nor does opening it again somewhere else.
  await other.reload();
  await shows(other, "first");
  await expect(calories(page)).toHaveValue("1987");
  expect(await isMarked(page)).toBe(true);
  await save(page);
  await expect(saved(page)).toBeVisible();
  await look(page, "hidden");
  await shows(page, "second");
  await shows(other, "second");
  await expect(calories(page)).toBeHidden();
  await expect(card(page, "Log")).toContainText("1,987 kcal");
});

test("never reloads during setup, in a dialog or with a file chosen", async ({
  page,
  live,
}) => {
  await page.goto(live.url);
  await ready(page);
  await page.reload();
  live.deploy("second");
  await find(page);
  const stays = async (where: string) => {
    await mark(page);
    await look(page, "hidden");
    await stillWaits(page);
    await look(page, "visible");
    expect(await isMarked(page), where).toBe(true);
    await shows(page, "first");
  };
  await fillIn(page);
  await stays("setup");
  await start(page);
  await page.getByRole("button", { name: "Another day" }).click();
  await stays("dialog");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Back up", exact: true }).click();
  // Choosing a file covers the page on a phone.
  // This is as soon after they press it as anything can run, so before it covers the page.
  await page.evaluate(() =>
    addEventListener("click", () => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }),
  );
  await mark(page);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    picker(page).click(),
  ]);
  await stillWaits(page);
  expect(await isMarked(page)).toBe(true);
  await stays("choosing a file");
  await chooser.setFiles(upload("{}"));
  await expect(page.getByRole("alert")).toContainText("isn't a trendline backup");
  // A click would count as looking away, from here on.
  await page.evaluate(() => {
    location.hash = "#import";
  });
  // They can drop a file on it without pressing it.
  await importPicker(page).setInputFiles(csv("date,kcal\n2026-01-05,2000"));
  const answer = page.getByRole("button", { name: "Import", exact: true });
  await expect(answer).toBeVisible();
  await stays("importing a file");
  await expect(answer).toBeVisible();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(card(page, "Log")).toBeVisible();
  await look(page, "hidden");
  await shows(page, "second");
});

test("never reloads while it has what they've said about past weeks", async ({
  page,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await page.getByRole("link", { name: "Logged days" }).click();
  await page.getByRole("link", { name: "Import entries" }).click();
  const rows = Array.from({ length: 40 }, (_, n) => {
    return `${date(99 - n)},80.${n % 10},2000`;
  });
  await importPicker(page).setInputFiles(
    csv(["date,weight_kg,kcal", ...rows].join("\n")),
  );
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("link", { name: "what trendline would have said" }).click();
  await page.getByRole("button", { name: "Show the weeks" }).click();
  await expect(card(page, "Week by week")).toBeVisible();
  live.deploy("second");
  await find(page);
  // They're checking a date on another page.
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await mark(page);
  await look(page, "hidden");
  await stillWaits(page);
  await look(page, "visible");
  expect(await isMarked(page)).toBe(true);
  await page.getByRole("link", { name: "What trendline would have said" }).click();
  await expect(card(page, "Week by week")).toBeVisible();
});

test("never reloads while they're reading their feedback file", async ({
  page,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await page.goto(`${live.url}#import`);
  const rows = Array.from({ length: 120 }, (_, n) => {
    return `${date(99 - n)},80.${n % 10},2000`;
  });
  await importPicker(page).setInputFiles(
    csv(["date,weight_kg,kcal", ...rows].join("\n")),
  );
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Added 120 days.")).toBeVisible();
  await page.goto(`${live.url}#feedback`);
  await page.getByRole("button", { name: "Make the file" }).click();
  await expect(card(page, "Your feedback file")).toBeVisible();
  live.deploy("second");
  await find(page);
  await mark(page);
  await look(page, "hidden");
  await stillWaits(page);
  await look(page, "visible");
  expect(await isMarked(page)).toBe(true);
  await expect(card(page, "Your feedback file")).toBeVisible();
});

test("never reloads while it's saving", async ({ page, live }) => {
  await slowDatabase(page);
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  await expect(card(page, "Log")).toBeVisible();
  live.deploy("second");
  await find(page);
  await hold(page, "readwrite");
  // Nothing's typed for this one, so only the save can stop it.
  await page.getByRole("button", { name: "Accept" }).click();
  await isHeld(page, "readwrite");
  await mark(page);
  await look(page, "hidden");
  await stillWaits(page);
  expect(await isMarked(page)).toBe(true);
  await shows(page, "first");
  await hold(page);
  await expect(page.getByRole("button", { name: "Accept" })).toBeHidden();
  await look(page, "hidden");
  await shows(page, "second");
  expect((await database(page)).weeks).toHaveLength(1);
});

test("upgrades the database while an old tab is open", async ({
  page,
  context,
  live,
}) => {
  await begin(page, live.url);
  await ready(page);
  await page.reload();
  const before = await database(page);
  live.deploy("upgraded");
  await find(page);
  await calories(page).fill("1987");
  // They're typing in the old one, so this can't move on without it.
  const other = await context.newPage();
  await other.goto(live.url);
  await shows(other, "first");
  await expect(weight(other)).toBeVisible();
  await save(page);
  await expect(saved(page)).toBeVisible();
  await look(other, "hidden");
  await shows(other, "upgraded");
  await shows(page, "upgraded");
  for (const tab of [page, other]) {
    await expect(card(tab, "Log")).toContainText("1,987 kcal");
    await expect(tab.getByRole("alert")).toBeHidden();
  }
  const after = await database(page);
  expect(after.version).toBe(10);
  expect(after.settings).toEqual(before.settings);
  expect(after.days).toHaveLength(2);
});

test("says what to do in an old tab from before there were updates", async ({
  page,
  context,
  live,
}) => {
  live.deploy("before");
  await begin(page, live.url);
  live.deploy("upgraded");
  const other = await context.newPage();
  await other.goto(live.url);
  // Firefox can take 15 seconds to open it if it's reloaded while it's still opening.
  await expect(card(other, "Log")).toBeVisible();
  // The browser can keep the page itself for ten minutes, unless it's reloaded.
  await other.reload();
  await shows(other, "upgraded");
  // The old tab doesn't hold the upgrade up.
  await expect(card(other, "Log")).toBeVisible();
  await calories(page).fill("1987");
  await save(page);
  await expect(page.getByText("What you typed is still here.")).toBeVisible();
  await expect(calories(page)).toHaveValue("1987");
  await look(page, "visible");
  await expect(page.getByRole("alert")).toContainText(
    "This is an old version of the app.",
  );
  await page.reload();
  await expect(weight(page)).toHaveValue("80.4");
  expect((await database(page)).version).toBe(10);
});

test("keeps one older version at most", async ({ page, live }) => {
  await begin(page, live.url);
  await ready(page);
  // Nothing has to wait for a page that opened before there was a worker.
  await page.reload();
  for (const name of ["second", "upgraded"] as const) {
    live.deploy(name);
    await find(page);
    await page.reload();
    await shows(page, name);
  }
  await expect.poll(() => caches_(page)).toHaveLength(2);
});

for (const bad of ["first", "broken"] as const) {
  test(`can be turned off after the ${bad} build`, async ({ page, live }) => {
    live.deploy("before");
    await begin(page, live.url);
    live.deploy(bad);
    await page.reload();
    if (bad === "first") {
      await ready(page);
      await page.reload();
      await shows(page, bad);
    } else {
      await page.evaluate(() => navigator.serviceWorker.ready);
      await expect(async () => {
        await page.reload();
        await expect(page.locator("body")).toHaveText("Broken", { timeout: 500 });
      }).toPass();
    }
    live.deploy("off");
    if (bad === "first") {
      // All they have to do is open it, and it reloads by itself.
      await page.goto(live.url);
      await shows(page, "off", { timeout: 20_000 });
    } else {
      // There's no app to reload it, so they have to.
      await expect(async () => {
        await page.reload();
        await shows(page, "off", { timeout: 1000 });
      }).toPass({ timeout: 20_000 });
    }
    await expect(weight(page)).toHaveValue("80.4");
    const left = () =>
      page.evaluate(async () => [
        ...(await navigator.serviceWorker.getRegistrations()).map(({ scope }) => scope),
        ...(await caches.keys()),
      ]);
    await expect.poll(left).toEqual([]);

    live.deploy("second");
    await expect(async () => {
      await page.reload();
      await shows(page, "second");
    }).toPass();
    await ready(page);
    live.offline(true);
    await page.reload();
    await shows(page, "second");
    await expect(weight(page)).toHaveValue("80.4");
  });
}
