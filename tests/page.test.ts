import { expect, test } from "@playwright/test";

test("runs trendline-core and has no errors in the console", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) problems.push(message.text());
  });

  await page.goto("/");
  await expect(page.getByText("This app isn't ready to use yet.")).toBeVisible();
  // From trendline-core in Python, with the same entries.
  await expect(page.getByTestId("example")).toContainText("79.4 kg");
  await expect(page.getByTestId("example")).toContainText("2,475 kcal");
  await expect(page.getByTestId("first-opened")).toContainText("you first opened");
  expect(problems).toEqual([]);
});

test("still has the saved time after a reload", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 0, 5, 9, 30));
  await page.goto("/");
  const saved = page.getByTestId("first-opened");
  await expect(saved).toContainText("5 January 2026 at 09:30");

  await page.clock.setFixedTime(new Date(2026, 0, 6, 18, 0));
  await page.reload();
  await expect(saved).toContainText("5 January 2026 at 09:30");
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
