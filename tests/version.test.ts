import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { setUp } from "./app";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const shows = async (page: Page) => {
  const footer = page.getByRole("contentinfo");
  await expect(footer).toHaveText(`Source code on GitHub Version ${version}`);
  await expect(footer.getByText(`Version ${version}`, { exact: true })).toBeVisible();
  await expect(footer.getByRole("link")).toHaveText("Source code on GitHub");
};

test("shows its version on every page", async ({ page }) => {
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await shows(page);
  await setUp(page);
  await shows(page);
  for (const name of ["Settings", "Logged days", "Backup", "Import"]) {
    await page.goto(`/#${name.toLowerCase().replace("logged ", "")}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await shows(page);
  }
});

test("shows its version when the calculations can't load", async ({ page }) => {
  await page.route("**/*.wasm", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "The calculations couldn't load.",
  );
  await shows(page);
});
