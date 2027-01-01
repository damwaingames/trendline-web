import { expect, type Page } from "@playwright/test";

export const weight = (page: Page) => page.getByLabel("Weight today");
export const calories = (page: Page) => page.getByLabel("Calories yesterday");
export const save = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true }).click();
export const saved = (page: Page) =>
  page.getByRole("status").filter({ hasText: /^Saved\.$/ });
/** A card on the main screen, by its heading. */
export const card = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
export const offer = (page: Page) =>
  page.getByRole("region", { name: /weekly target$/ });
export const graph = (page: Page) => page.getByRole("slider");
/** How many dots or crosses are on it. Each kind is all one shape, which is quicker. */
export const marks = (page: Page, kind: "dots" | "cross") =>
  page
    .locator(`.plot .${kind}`)
    .evaluateAll((all) =>
      all.reduce(
        (sum, each) => sum + (each.getAttribute("d")?.split("M").length ?? 1) - 1,
        0,
      ),
    );

export const logged = (page: Page) => card(page, "Logged days").getByRole("listitem");
export async function openDays(page: Page) {
  await page.getByRole("link", { name: "Logged days" }).click();
  await expect(page.getByRole("heading", { name: "Logged days" })).toBeVisible();
}
export const dialog = (page: Page) => page.getByRole("dialog");
/** The first Monday, at noon, that made-up people start on. */
export const on = (day: number) => new Date(Date.UTC(2026, 0, 5 + day, 12));
export const date = (day: number) => on(day).toISOString().slice(0, 10);

/** The settings for goals, macros and sizes that nobody has to touch. */
export const untouched = {
  height_cm: null,
  goals: { weight_kg: null, bmi: null, body_fat: null },
  macros: {
    protein: { low: 1.8, high: 1.8 },
    fat_floor: 0.6,
    fibre_g: null,
    carb_style: "UK/EU",
    lean_loss: { low: 15, high: 25 },
    use_scale: true,
  },
  sizes: { dress: null, bra: null, trousers: null, shirt: null, jacket: null },
};

/** Someone who's never set a day type, a date or a break. */
export const noCalendar = {
  day_types: [],
  usual_week: Array(7).fill(""),
  changed: [],
  breaks: [],
  turned_down: null,
  not_breaks: [],
};

export type Entry = {
  date: string;
  weight_kg: number | null;
  kcal: number | null;
  /** Anything else is only there if it's logged. */
  [more: string]: unknown;
};

/**
 * Saves things straight to the database, then does what coming back to a page that was
 * left open does. It's done once the app shows them.
 */
export const comeBack = (page: Page, days: Entry[] = [], settings?: object) =>
  page.evaluate(
    ([days, settings]) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("trendline");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const names = ["days", "settings", "weeks"];
          const before = database.transaction(names, "readwrite");
          for (const day of days) before.objectStore("days").put(day);
          if (settings) before.objectStore("settings").put(settings, "settings");
          before.oncomplete = () => {
            document.dispatchEvent(new Event("visibilitychange"));
            // The app is reading by the time this opens, and nothing can be written
            // until it's read everything.
            const again = indexedDB.open("trendline");
            again.onsuccess = () => {
              const after = again.result.transaction(names, "readwrite");
              after.objectStore("days").count();
              after.oncomplete = () => {
                again.result.close();
                database.close();
                requestAnimationFrame(() => resolve());
              };
            };
          };
        };
      }),
    [
      days,
      settings && { guess_kcal: null, length_unit: "cm", ...untouched, ...settings },
    ] as const,
  );
export const problems = (page: Page) => page.locator(".problem:not(:empty)");

interface Answers {
  goal?: "Lose weight" | "Stay about the same" | "Gain weight";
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
  const goal = answers.goal ?? "Lose weight";
  await page.getByRole("radio", { name: goal }).check();
  if (goal !== "Stay about the same") {
    await page.getByRole("radio", { name: "0.5% a week" }).check();
  }
  if (answers.floor) await page.getByLabel("Calorie floor").fill(answers.floor);
}

export const start = (page: Page) =>
  page.getByRole("button", { name: "Start" }).click();

export async function setUp(page: Page, answers: Answers = {}) {
  await page.goto("/");
  await fillIn(page, answers);
  await start(page);
  await expect(card(page, "Log")).toBeVisible();
}

/** What's in the database, whatever the app shows. */
export const database = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{
        version: number;
        days: unknown[];
        settings: unknown[];
        weeks: unknown[];
        /** Only there once it's been changed, or something's been restored. */
        calendar?: { day_types: unknown[]; breaks: unknown[]; not_breaks: unknown[] };
        renamed_scales?: unknown[];
        home?: string[];
      }>((resolve, reject) => {
        const request = indexedDB.open("trendline");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const { result } = request;
          const transaction = result.transaction(["days", "settings", "weeks"]);
          const days = transaction.objectStore("days").getAll();
          const settings = transaction.objectStore("settings").getAll();
          const names = transaction.objectStore("settings").getAllKeys();
          const weeks = transaction.objectStore("weeks").getAll();
          transaction.oncomplete = () => {
            result.close();
            const at = (name: string) => settings.result[names.result.indexOf(name)];
            resolve({
              version: result.version,
              days: days.result,
              settings: settings.result.filter(
                (_, n) =>
                  !["calendar", "renamed scales", "home"].includes(
                    String(names.result[n]),
                  ),
              ),
              weeks: weeks.result,
              calendar: at("calendar"),
              renamed_scales: at("renamed scales"),
              home: at("home"),
            });
          };
        };
      }),
  );

/** Another tab choosing what's on the main screen. This one sees it once it's reloaded. */
export const chooseHome = (page: Page, home: string[]) =>
  page.evaluate(
    (home) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("trendline");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const { result } = request;
          const transaction = result.transaction("settings", "readwrite");
          transaction.objectStore("settings").put(home, "home");
          transaction.oncomplete = () => {
            result.close();
            resolve();
          };
        };
      }),
    home,
  );

type Mode = "readonly" | "readwrite";
type Held = { held: Mode[]; waiting: Mode[] };

/** Lets `hold` keep the app waiting for its database. This goes before the page opens. */
export const slowDatabase = (page: Page) =>
  page.addInitScript(() => {
    const slow: Held = { held: [], waiting: [] };
    Object.assign(window, { slow });
    const { transaction } = IDBDatabase.prototype;
    IDBDatabase.prototype.transaction = function (names, mode = "readonly", options) {
      const found = transaction.call(this, names, mode, options);
      const wait = () => {
        if (!slow.held.includes(mode as Mode)) return;
        slow.waiting.push(mode as Mode);
        // It can't finish while there's something left to ask it.
        found.objectStore(found.objectStoreNames[0]).count().onsuccess = wait;
      };
      wait();
      return found;
    };
  });

/** Holds up the app's reads or writes, and lets go of any others. */
export const hold = (page: Page, ...modes: Mode[]) =>
  page.evaluate((modes) => {
    Object.assign((window as unknown as { slow: Held }).slow, {
      held: modes,
      waiting: [],
    });
  }, modes);
export const isHeld = (page: Page, mode: Mode) =>
  expect
    .poll(() => page.evaluate(() => (window as unknown as { slow: Held }).slow.waiting))
    .toContain(mode);

/**
 * Makes saving fail partway through, once what this returns is called. It goes before the
 * page opens.
 */
export async function failLater(page: Page, how: "throws" | "aborts") {
  await page.addInitScript((how) => {
    const { put } = IDBObjectStore.prototype;
    let left = Number.POSITIVE_INFINITY;
    addEventListener("fail", () => {
      left = 12;
    });
    IDBObjectStore.prototype.put = function (value, key) {
      left -= 1;
      if (left === 0 && how === "throws") throw new DOMException("Full", "DataError");
      const request = put.call(this, value, key);
      if (left === 0) this.transaction.abort();
      return request;
    };
  }, how);
  return () => page.evaluate(() => dispatchEvent(new Event("fail")));
}

export const picker = (page: Page) => page.getByLabel("Backup file");
export const lastBackup = (page: Page) =>
  page.getByText(/^(Last backup: .*|No backup yet)$/);
type Upload = { name: string; mimeType: string; buffer: Buffer };
export const upload = (content: string | object, name = "backup.json"): Upload => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
});
export const importPicker = (page: Page) => page.getByLabel("File to import");
export const csv = (content: string): Upload => ({
  name: "history.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(content),
});
export async function openImport(page: Page) {
  await page.goto("/#import");
  await expect(importPicker(page)).toBeVisible();
}
export async function openBackup(page: Page) {
  await page.goto("/#backup");
  await expect(picker(page)).toBeVisible();
}
/** Restores a file, whatever's there already, then goes to the main screen. */
export async function restore(page: Page, content: string | object) {
  await openBackup(page);
  await picker(page).setInputFiles(upload(content));
  await page.getByRole("button", { name: /^(Restore|Replace everything)$/ }).click();
  await page.getByRole("link", { name: "See your entries" }).click();
  await expect(card(page, "Log")).toBeVisible();
}
export const own = { kind: "own", goal: "lose", rate: 0.5, floor_kcal: 1500 };
/** Someone who's set up, with only these logged. */
export const begin = (page: Page, days: Entry[] = [], settings: object = {}) =>
  restore(page, {
    app: "trendline",
    format: 4,
    made: date(0),
    settings: {
      unit: "kg",
      length_unit: "cm",
      guess_kcal: null,
      plan: own,
      ...settings,
    },
    days,
    weeks: [],
  });
/** Saves a file from the backup page. */
export async function download(page: Page, button = "Save a backup") {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  const { readFile } = await import("node:fs/promises");
  return {
    name: file.suggestedFilename(),
    text: await readFile(await file.path(), "utf8"),
  };
}

/** Makes the browser look like another one, before the page opens. */
export const pretend = (page: Page, userAgent: string, maxTouchPoints = 0) =>
  page.addInitScript(
    ([userAgent, maxTouchPoints]) => {
      Object.defineProperty(Navigator.prototype, "userAgent", { get: () => userAgent });
      Object.defineProperty(Navigator.prototype, "maxTouchPoints", {
        get: () => maxTouchPoints,
      });
    },
    [userAgent, maxTouchPoints] as const,
  );
interface Shared {
  keys: string[];
  name: string;
  text: string;
}
/** A share sheet that keeps what it's given. It goes before the page opens. */
export async function shareSheet(page: Page) {
  await page.addInitScript(() => {
    const shared: Shared[] = [];
    Object.assign(window, { shared, answer: "" });
    Object.defineProperty(Navigator.prototype, "canShare", { value: () => true });
    Object.defineProperty(Navigator.prototype, "share", {
      value: async (data: ShareData) => {
        const [file] = data.files ?? [];
        shared.push({
          keys: Object.keys(data),
          name: file.name,
          text: await file.text(),
        });
        const { answer } = window as unknown as { answer: string };
        if (answer) throw new DOMException("No", answer);
      },
    });
  });
  return {
    /** What it does from now on: the name of an error, or nothing if they share it. */
    answer: (answer: string) =>
      page.evaluate((answer) => Object.assign(window, { answer }), answer),
    last: () =>
      page.evaluate(
        () => (window as unknown as { shared: Shared[] }).shared.at(-1) as Shared,
      ),
  };
}
const APPLE = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
export const IPHONE = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${APPLE} Version/26.0 Mobile/15E148 Safari/604.1`;
/** What Safari says on a Mac, and on an iPad. */
export const MAC = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE} Version/26.0 Safari/605.1.15`;
