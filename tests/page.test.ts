import { expect, test } from "@playwright/test";
import {
  calories,
  card,
  comeBack,
  csv,
  graph,
  importPicker,
  logged,
  on,
  openDays,
  openImport,
  save,
  saved,
  setUp,
  weight,
} from "./app";

// These see what a visitor gets, with the service worker.
test.use({ serviceWorkers: "allow" });

test("has no errors in the console all the way through", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) problems.push(message.text());
  });

  await page.clock.setFixedTime(on(0));
  await setUp(page, { burn: "2500" });
  await page.clock.setFixedTime(on(1));
  await comeBack(page);
  await weight(page).fill("80.2");
  await calories(page).fill("2100");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await page.getByRole("button", { name: "Accept" }).click();
  await graph(page).press("ArrowLeft");
  await page.getByText("Show as a table").click();
  await openDays(page);
  await expect(logged(page)).toHaveCount(2);
  await logged(page).first().getByRole("button").click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "This week's target")).toBeVisible();
  await openImport(page);
  await importPicker(page).setInputFiles(csv("date,kcal\n2026-01-01,2000"));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Added 1 day.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("says it isn't finished, and links to backups", async ({ page }) => {
  const notice = page.getByRole("complementary", { name: "Not finished yet" });
  await page.goto("/");
  await expect(notice).toContainText("This app isn't finished yet.");
  await expect(notice).toContainText("only saved on this device");
  // Following a link would lose what's typed, with nothing to back up yet.
  await expect(notice.getByRole("link")).toBeHidden();
  await setUp(page);
  await notice.getByRole("link", { name: "save a backup" }).click();
  await expect(card(page, "Save a backup")).toBeVisible();
  await expect(notice.getByRole("link")).toBeHidden();
});

test("deletes the database from the placeholder page", async ({ page }) => {
  await page.goto("/icon.svg");
  const names = () =>
    page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("trendline-placeholder", 1);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
      }),
  );
  expect(await names()).toContain("trendline-placeholder");
  await page.goto("/");
  await expect.poll(names).toEqual(["trendline"]);
});

test("opens even if the placeholder's database can't be deleted", async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.deleteDatabase = () => {
      throw new DOMException("No", "SecurityError");
    };
  });
  await setUp(page);
});

test("only loads files from its own site", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  expect(requests.length).toBeGreaterThan(1);
  expect(requests.filter((url) => new URL(url).origin !== baseURL)).toEqual([]);
});

test("blocks requests to other sites", async ({ page }) => {
  // Answers in place of the other site, so only the policy can stop these.
  let reached = 0;
  await page.route("https://example.com/**", (route) => {
    reached += 1;
    return route.fulfill({ headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto("/");

  const blocked = await page.evaluate(async () => {
    const directives: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      directives.push(event.effectiveDirective);
    });
    const fetched = await fetch("https://example.com/data").then(
      () => true,
      () => false,
    );
    await new Promise((resolve) => {
      const image = new Image();
      image.onload = resolve;
      image.onerror = resolve;
      image.src = "https://example.com/image.png";
    });
    await new Promise((resolve) => {
      const script = document.createElement("script");
      script.onload = resolve;
      script.onerror = resolve;
      script.src = "https://example.com/script.js";
      document.head.append(script);
    });
    return { fetched, directives };
  });

  expect(blocked.fetched).toBe(false);
  expect(blocked.directives).toEqual(["connect-src", "img-src", "script-src-elem"]);
  expect(reached).toBe(0);
});

test("blocks eval", async ({ page }) => {
  await page.goto("/");
  // From a timer, as browsers can let a test's own code past the policy.
  const result = await page.evaluate(
    () =>
      new Promise((resolve) => {
        setTimeout(() => {
          try {
            resolve(new Function("return 'ran'")());
          } catch (error) {
            resolve((error as Error).name);
          }
        });
      }),
  );
  expect(result).toBe("EvalError");
});
