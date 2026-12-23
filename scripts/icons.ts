/**
 * Draws the app's icons from public/icon.svg, in the sizes that phones need.
 *
 * node scripts/icons.ts
 */
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const folder = new URL("../public/", import.meta.url);
const svg = readFileSync(new URL("icon.svg", folder), "utf8");
// Phones cut these to their own shape, so the background goes to the edges. Android can
// cut off everything outside a circle 80% as wide, so the line is a little smaller.
const uncut = svg
  .replace(' rx="7"', "")
  .replace("<path", '<path transform="translate(3.2 3.2) scale(0.8)"');

const browser = await chromium.launch();
for (const [name, size, picture] of [
  ["icon-192", 192, svg],
  ["icon-512", 512, svg],
  ["icon-maskable-512", 512, uncut],
  ["apple-touch-icon", 180, uncut],
] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>body { margin: 0 } svg { display: block }</style>${picture}`,
  );
  await page.screenshot({
    path: new URL(`${name}.png`, folder).pathname,
    omitBackground: true,
  });
}
await browser.close();
