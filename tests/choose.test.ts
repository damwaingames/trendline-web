import { expect, type Page, test } from "@playwright/test";
import {
  begin,
  card,
  chooseHome,
  comeBack,
  database,
  date,
  graph,
  hold,
  isHeld,
  on,
  slowDatabase,
} from "./app";

const days = Array.from({ length: 41 }, (_, day) => ({
  date: date(day),
  weight_kg: 80,
  kcal: 2100,
  waist_cm: 90,
}));
const chosen = (page: Page) => page.getByRole("list", { name: "On the main screen" });
const add = async (page: Page, name: string) => {
  await page.getByLabel("Something to add").selectOption(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
};

test("puts what they choose on the main screen, in their order", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await begin(page, days, { guess_kcal: 2400 });
  await page.goto("/#choose");
  await expect(chosen(page).getByRole("listitem")).toHaveCount(1);
  await add(page, "Calories");
  await add(page, "Waist");
  await add(page, "TDEE");
  await page.getByRole("button", { name: "Move Waist up" }).click();
  await expect(chosen(page).getByRole("listitem")).toHaveText([
    /Trend weight/,
    /Waist/,
    /Calories/,
    /TDEE/,
  ]);
  await page.reload();
  await page.goto("/#home");
  await expect(card(page, "Waist")).toContainText("90.0 cm");
  // TDEE moves from where it was, so it isn't there twice.
  const order = ["Trend weight", "Waist", "Calories", "TDEE"];
  const shown = await page.locator("main h2").allTextContents();
  expect(shown.filter((name) => order.includes(name))).toEqual(order);
});

test("can be done with a keyboard, and says what happened", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Tab skips links and buttons in Safari by default",
  );
  await page.clock.setFixedTime(on(40));
  await begin(page, days);
  await chooseHome(page, ["weight", "kcal", "waist_cm"]);
  await page.goto("/#choose");
  await page.reload();
  const status = page.getByRole("status").filter({ hasText: /./ });
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await button("Move Waist up").focus();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Moved Waist up. It's 2 of 3.");
  await expect(button("Move Waist up")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Moved Waist up. It's 1 of 3.");
  // There's nowhere further up to go.
  await expect(button("Move Waist down")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button("Remove Waist")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Removed Waist.");
  await expect(button("Remove Trend weight")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button("Remove Calories")).toBeFocused();
  await page.keyboard.press("Enter");
  // The last one stays.
  await expect(status).toContainText("needs at least one thing");
  await expect(chosen(page).getByRole("listitem")).toHaveCount(1);

  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Something to add")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Added Trend weight. It's 2 of 2.");
  expect((await database(page)).home).toEqual(["kcal", "weight"]);
});

test("does everything they press while something's still saving", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await slowDatabase(page);
  await begin(page, days);
  await chooseHome(page, ["weight", "kcal", "waist_cm"]);
  await page.goto("/#choose");
  await page.reload();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const status = page.getByRole("status").filter({ hasText: /./ });
  await hold(page, "readwrite");
  await button("Move Waist up").click();
  await isHeld(page, "readwrite");
  await button("Move Waist up").click();
  await hold(page);
  await expect(status).toHaveText("Moved Waist up. It's 1 of 3.");
  await expect(button("Move Waist down")).toBeFocused();
  expect((await database(page)).home).toEqual(["waist_cm", "weight", "kcal"]);
});

test("only adds one thing if they press Add twice", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await slowDatabase(page);
  await begin(page, days);
  await page.goto("/#choose");
  const button = page.getByRole("button", { name: "Add", exact: true });
  await hold(page, "readwrite");
  await button.click();
  await isHeld(page, "readwrite");
  await button.click();
  await hold(page);
  await expect(chosen(page).getByRole("listitem")).toHaveCount(2);
  await button.dblclick();
  await expect(chosen(page).getByRole("listitem")).toHaveCount(3);
  await page.reload();
  await expect(chosen(page).getByRole("listitem")).toHaveCount(3);
});

test("only adds or removes one thing if they hold Enter down", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await begin(page, days);
  await chooseHome(page, ["weight", "kcal", "waist_cm"]);
  await page.goto("/#choose");
  await page.reload();
  const items = chosen(page).getByRole("listitem");
  /** Presses one, then keeps holding Enter once `next` has the focus. */
  const holdEnter = async (name: string, next: string, left: number) => {
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button(name).focus();
    await page.keyboard.down("Enter");
    await expect(items).toHaveCount(left);
    await expect(button(next)).toBeFocused();
    for (let n = 0; n < 3; n++) await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    // Another would need a moment to save.
    await page.waitForTimeout(300);
    await expect(items).toHaveCount(left);
  };
  await holdEnter("Add", "Add", 4);
  await holdEnter("Remove Trend weight", "Remove Calories", 3);
});

test("keeps what another tab chose", async ({ page }) => {
  await page.clock.setFixedTime(on(40));
  await begin(page, days);
  await chooseHome(page, ["weight", "kcal", "waist_cm"]);
  await page.goto("/#choose");
  await page.reload();
  await expect(chosen(page).getByRole("listitem")).toHaveCount(3);
  // This one hasn't noticed any of these yet.
  await chooseHome(page, ["tdee", "waist_cm", "weight", "kcal"]);
  await page.getByRole("button", { name: "Move Waist up" }).click();
  await expect(chosen(page).getByRole("listitem")).toHaveText([
    /Waist/,
    /TDEE/,
    /Trend weight/,
    /Calories/,
  ]);

  await chooseHome(page, ["weight"]);
  await page.getByRole("button", { name: "Move Calories up" }).click();
  await expect(page.getByRole("status")).toContainText([
    "Calories isn't on the main screen any more",
  ]);
  await expect(chosen(page).getByRole("listitem")).toHaveText([/Trend weight/]);
  expect((await database(page)).home).toEqual(["weight"]);

  // Saving settings in one tab doesn't undo what another chose since.
  await page.goto("/#settings");
  await chooseHome(page, ["bmi", "weight"]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card(page, "BMI")).toBeVisible();
  expect((await database(page)).home).toEqual(["bmi", "weight"]);
});

test("shows something with no data yet, and its graph once there's enough", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(40));
  await begin(page, days.slice(0, 5));
  await chooseHome(page, ["neck_cm"]);
  await page.goto("/#home");
  await page.reload();
  const neck = card(page, "Neck");
  await expect(neck).toContainText("hasn't been measured yet");
  await expect(graph(page)).toBeHidden();
  const measured = (day: number, neck_cm: number) => ({
    date: date(day),
    weight_kg: 80,
    kcal: 2100,
    neck_cm,
  });
  await comeBack(page, [measured(39, 36)]);
  await expect(neck).toContainText("36.0 cm");
  await expect(graph(page)).toBeHidden();
  // There'd be nothing for these to change.
  await expect(neck.getByRole("button")).toHaveCount(0);
  await comeBack(page, [measured(40, 35.5)]);
  await expect(neck).toContainText("Down 0.5 since Fri 13 February");
  await expect(graph(page)).toHaveAttribute(
    "aria-valuetext",
    "Sat 14 February. Neck 35.5 cm.",
  );
});

test("lets them go back to a longer time when a shorter one has nothing", async ({
  page,
}) => {
  await page.clock.setFixedTime(on(90));
  await begin(page, days);
  await chooseHome(page, ["kcal"]);
  await page.goto("/#home");
  await page.reload();
  const food = card(page, "Calories");
  const button = (name: string) => food.getByRole("button", { name, exact: true });
  await expect(graph(page)).toBeVisible();
  await button("1 month").press("Enter");
  await expect(food).toContainText("No calories logged in this time.");
  await expect(graph(page)).toBeHidden();
  await expect(button("1 month")).toBeFocused();
  await button("Everything").press("Enter");
  await expect(graph(page)).toBeVisible();
  await expect(button("Everything")).toBeFocused();
});

test("fits a narrow phone with text at 200%, with a lot chosen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.setFixedTime(on(40));
  await begin(page, days, { guess_kcal: 2400 });
  const home = ["kcal", "tdee", "left_upper_arm_cm", "changes", "breaks", "rate"];
  await chooseHome(page, home);
  await page.reload();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    // Some phones have wider letters than the font here.
    document.body.style.letterSpacing = "0.08em";
  });
  for (const name of ["home", "choose", "charts"]) {
    await page.evaluate((name) => {
      location.hash = name;
    }, name);
    await expect(page.locator(".card").last()).toBeVisible();
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("html, .card, fieldset, button, select, .plot, li")]
        .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth)
        .map((one) => one.className || one.tagName),
    );
    expect(wide, name).toEqual([]);
  }
});
