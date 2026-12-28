import { cpSync, rmSync } from "node:fs";
import { expect } from "@playwright/test";
import { card, fillIn, start } from "./app";
import { test } from "./builds";

test.use({ serviceWorkers: "allow" });

/** Temporary. Says how the new tab gets on when it's reloaded straight after it opens. */
for (let n = 0; n < Number(process.env.TIMES ?? 0); n++) {
  test(`probe ${n}`, async ({ page, context, live, folder }) => {
    test.setTimeout(90_000);
    if (process.env.OLD) {
      // The real one from before, without its worker, as "before" is.
      rmSync(`${folder}/before`, { recursive: true });
      cpSync(process.env.OLD, `${folder}/before`, { recursive: true });
      rmSync(`${folder}/before/sw.js`);
    }
    live.deploy("before");
    await page.goto(live.url);
    await fillIn(page, { burn: "2500" });
    await start(page);
    await expect(card(page, "Log")).toBeVisible();
    live.deploy("upgraded");
    const other = await context.newPage();
    const left: string[] = [];
    other.on("console", (message) => {
      if (message.text().startsWith("LEFT")) left.push(message.text());
    });
    await other.addInitScript(() => {
      const state = { asked: 0, opened: 0, closed: 0 };
      const open = indexedDB.open.bind(indexedDB);
      IDBFactory.prototype.open = (...given: [string, number?]) => {
        const request = open(...given);
        state.asked += 1;
        request.addEventListener("success", () => {
          state.opened += 1;
          const { close } = request.result;
          request.result.close = function () {
            state.closed += 1;
            close.call(this);
          };
        });
        return request;
      };
      addEventListener("pagehide", () =>
        console.log(
          `LEFT asked ${state.asked} opened ${state.opened} closed ${state.closed}`,
        ),
      );
    });
    const delay = process.env.SWEEP ? n % 40 : 0;
    await other.goto(live.url);
    if (delay) await new Promise((next) => setTimeout(next, delay));
    await other.reload();
    const from = Date.now();
    await card(other, "Log").waitFor({ timeout: 60_000 });
    const took = Date.now() - from;
    const how = took > 3000 ? "STALLED" : "ok";
    console.log(
      `PROBE ${how} | ${left[0] ?? "LEFT unknown"} | delay ${delay} | ${took} ms`,
    );
  });
}
