import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  card,
  comeBack,
  date,
  IPHONE,
  lastBackup,
  MAC,
  on,
  openBackup,
  pretend,
  restore,
  setUp,
} from "./app";

const EDGE_ON_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const FIREFOX_ON_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0";
const IPAD = IPHONE.replaceAll("iPhone", "iPad");

const ADD = {
  "Home Screen":
    "Tap your browser's Share button, which may be in its ⋯ menu. Choose Add to Home Screen, and leave Open as Web App on.",
  Dock: "In Safari's menus, choose File, then Add to Dock.",
};

const home = (page: Page) => card(page, "Put this on your Home Screen");
const dock = (page: Page) => card(page, "Put this in your Dock");
const chrome = (page: Page) => card(page, "Install this app");
const none = async (page: Page) => {
  for (const suggested of [home, dock, chrome])
    await expect(suggested(page)).toBeHidden();
};
const entries = (count: number) =>
  Array.from({ length: count }, (_, day) => ({
    date: date(day),
    weight_kg: 80,
    kcal: 2000,
  }));

test.beforeEach(({ page }) => page.clock.setFixedTime(on(5)));

for (const [name, userAgent, touches, place] of [
  ["an iPhone", IPHONE, 5, "Home Screen"],
  ["an iPad that says it's a Mac", MAC, 5, "Home Screen"],
  ["an iPad showing mobile sites", IPAD, 5, "Home Screen"],
  ["Safari on a Mac", MAC, 0, "Dock"],
  ["Edge on a Mac", EDGE_ON_MAC, 0, null],
  ["Firefox on a Mac", FIREFOX_ON_MAC, 0, null],
] as const) {
  test(`has the right steps on ${name}`, async ({ page }) => {
    await pretend(page, userAgent, touches);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Restore a backup" })).toBeVisible();
    const early = page.getByText("add it before you start");
    if (place) {
      await expect(early).toContainText(
        `${place === "Dock" ? "in" : "on"} your ${place}`,
      );
      await expect(early).toContainText(ADD[place]);
    } else await expect(early).toBeHidden();
    await setUp(page);
    await comeBack(page, entries(3));
    await expect(lastBackup(page)).toBeVisible();
    if (!place) {
      await none(page);
      await openBackup(page);
      await none(page);
      return;
    }
    const steps = card(
      page,
      `Put this ${place === "Dock" ? "in" : "on"} your ${place}`,
    );
    await expect(steps.getByRole("listitem").nth(1)).toHaveText(ADD[place]);
    // What the first page in the installed app says.
    await expect(steps.getByRole("listitem").nth(2)).toContainText("Restore a backup");
    const last = steps.getByRole("listitem").last();
    await expect(last).toContainText(
      `only use the one ${place === "Dock" ? "in" : "on"} your ${place}`,
    );
    await expect(last).toContainText("The two don't share entries.");
    const files = steps.getByText("Save to Files");
    await expect(files).toBeVisible({ visible: place === "Home Screen" });
    await steps.getByRole("link", { name: "Save a backup" }).click();
    await expect(steps).toBeVisible();
    await expect(page.getByText("choose Save to Files.").first()).toBeVisible({
      visible: place === "Home Screen",
    });
  });
}

test("fits a narrow phone with text at 200% before setup", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await pretend(page, IPHONE, 5);
  await page.goto("/");
  await expect(page.getByText("add it before you start")).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    document.body.style.letterSpacing = "0.08em";
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

for (const how of ["navigator.standalone", "display-mode"]) {
  test(`suggests nothing once it's installed, by ${how}`, async ({ page }) => {
    await pretend(page, IPHONE, 5);
    await page.addInitScript((how) => {
      if (how === "navigator.standalone") {
        Object.defineProperty(Navigator.prototype, "standalone", { get: () => true });
        return;
      }
      const { matchMedia } = window;
      window.matchMedia = (query) => {
        const found = matchMedia.call(window, query);
        if (query.includes("standalone")) {
          Object.defineProperty(found, "matches", { get: () => true });
        }
        return found;
      };
    }, how);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Restore a backup" })).toBeVisible();
    await expect(page.getByText("add it before you start")).toBeHidden();
    await setUp(page);
    await comeBack(page, entries(4));
    await expect(lastBackup(page)).toBeVisible();
    await none(page);
    await openBackup(page);
    await none(page);
    // They still save files the same way.
    await expect(page.getByText("choose Save to Files.")).toBeVisible();
  });
}

test("waits for three days, then goes for good once they say so", async ({ page }) => {
  await pretend(page, IPHONE, 5);
  await setUp(page);
  await comeBack(page, entries(1));
  await expect(lastBackup(page)).toBeVisible();
  await none(page);
  await comeBack(page, entries(2));
  await home(page).getByRole("button", { name: "Not now" }).click();
  await none(page);
  await expect(page.locator(".links").filter({ has: lastBackup(page) })).toBeFocused();
  await page.reload();
  await comeBack(page, entries(5));
  await expect(lastBackup(page)).toBeVisible();
  await none(page);
  await openBackup(page);
  await expect(home(page)).toBeVisible();
  await expect(home(page).getByRole("button", { name: "Not now" })).toBeHidden();
});

test("has a button to install it in Chrome", async ({ page }) => {
  await pretend(page, EDGE_ON_MAC);
  await setUp(page);
  await comeBack(page, entries(3));
  await expect(lastBackup(page)).toBeVisible();
  await none(page);
  const offer = () =>
    page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      const asked = Object.assign(window, { asked: 0 });
      const prompt = async () => {
        asked.asked += 1;
        return { outcome: "dismissed" };
      };
      dispatchEvent(Object.assign(event, { prompt }));
      return event.defaultPrevented;
    });
  // Otherwise, Chrome shows its own pop-up.
  expect(await offer()).toBe(true);
  await chrome(page).getByRole("button", { name: "Install" }).click();
  expect(
    await page.evaluate(() => (window as unknown as { asked: number }).asked),
  ).toBe(1);
  await expect(chrome(page)).toBeHidden();
  await expect(page.locator(".links").filter({ has: lastBackup(page) })).toBeFocused();
  await openBackup(page);
  await offer();
  await chrome(page).getByRole("button", { name: "Install" }).click();
  await expect(chrome(page)).toBeHidden();
  await expect(page.getByRole("heading", { name: "Export as CSV" })).toBeFocused();
  await offer();
  await expect(chrome(page)).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event("appinstalled")));
  await expect(chrome(page)).toBeHidden();
});

for (const how of ["setup", "restoring a backup"]) {
  test(`asks the browser to keep everything after ${how}`, async ({
    page,
    browserName,
  }) => {
    await page.addInitScript(() => {
      Object.assign(window, { asked: 0 });
      StorageManager.prototype.persisted = async () => false;
      StorageManager.prototype.persist = async () => {
        (window as unknown as { asked: number }).asked += 1;
        return true;
      };
    });
    const asked = () =>
      page.evaluate(() => (window as unknown as { asked: number }).asked);
    // Firefox would show a pop-up.
    const once = browserName === "firefox" ? 0 : 1;
    await page.goto("/");
    await expect(page.getByLabel("Weight today")).toBeVisible();
    expect(await asked()).toBe(0);
    if (how === "setup") {
      await setUp(page);
    } else {
      const plan = { kind: "supervised", kcal: 1000 };
      await restore(page, {
        app: "trendline",
        format: 1,
        made: date(0),
        settings: { unit: "kg", guess_kcal: null, plan },
        days: entries(1),
        weeks: [],
      });
    }
    await expect.poll(asked).toBe(once);
    await page.reload();
    await expect(card(page, "Log")).toBeVisible();
    await expect.poll(asked).toBe(once);
  });
}

test("has the icons that phones need", async ({ page }) => {
  const sizeOf = async (path: string) => {
    const response = await page.request.get(path);
    expect(response.headers()["content-type"], path).toBe("image/png");
    // A PNG's width and height come first.
    const png = await response.body();
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  await page.goto("/");
  const link = (rel: string) => page.locator(`link[rel="${rel}"]`).getAttribute("href");
  expect(await sizeOf((await link("apple-touch-icon")) ?? "")).toBe("180x180");
  const manifest = await (
    await page.request.get((await link("manifest")) ?? "")
  ).json();
  expect(manifest).toMatchObject({ id: "/", start_url: "/", display: "standalone" });
  const purposes: string[] = [];
  for (const { src, sizes, purpose = "any" } of manifest.icons) {
    expect(await sizeOf(src), src).toBe(sizes);
    purposes.push(`${sizes} ${purpose}`);
  }
  expect(purposes).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
});

test("is something Chrome can install", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium can be asked");
  await page.goto("/");
  const devtools = await page.context().newCDPSession(page);
  const { url, errors } = await devtools.send("Page.getAppManifest");
  expect(url).toContain("/manifest.webmanifest");
  expect(errors).toEqual([]);
  const { installabilityErrors } = await devtools.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
});

test("has icons drawn from the one the page uses", () => {
  const svg = readFileSync(new URL("../public/icon.svg", import.meta.url), "utf8");
  // scripts/icons.ts changes these, so it would quietly do nothing without them.
  expect(svg).toContain(' rx="7"');
  expect(svg).toContain("<path");
});
