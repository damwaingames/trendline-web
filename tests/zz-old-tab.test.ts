import { expect } from "@playwright/test";
import { card, fillIn, start } from "./app";
import { test } from "./builds";

test.use({ serviceWorkers: "allow" });

/** Temporary. Says how the new tab gets on when it's reloaded straight after it opens. */
for (let n = 0; n < Number(process.env.TIMES ?? 40); n++) {
  test(`probe ${n}`, async ({ page, context, live }) => {
    test.setTimeout(90_000);
    live.deploy("before");
    await page.goto(live.url);
    await fillIn(page, { burn: "2500" });
    await start(page);
    await expect(card(page, "Log")).toBeVisible();
    live.deploy("upgraded");
    const other = await context.newPage();
    const delay = process.env.CI ? 0 : n % 20;
    await other.goto(live.url, { waitUntil: process.env.CI ? "load" : "commit" });
    await new Promise((next) => setTimeout(next, delay));
    await other.reload();
    const opens = async (timeout: number) => {
      const from = Date.now();
      const there = await card(other, "Log")
        .waitFor({ timeout })
        .then(() => true)
        .catch(() => false);
      return there ? `${Date.now() - from} ms` : "";
    };
    const first = await opens(3000);
    if (first) return console.log(`PROBE ok ${first}`);
    const later = await opens(30_000);
    if (later) return console.log(`PROBE slow, 3 s and then ${later}`);
    await other.reload();
    const again = await opens(5000);
    if (again) return console.log(`PROBE stuck for 33 s, another reload: ${again}`);
    await page.close();
    const closed = await opens(5000);
    console.log(
      `PROBE stuck, reload didn't help, closing the old tab: ${closed || "no"}`,
    );
  });
}
