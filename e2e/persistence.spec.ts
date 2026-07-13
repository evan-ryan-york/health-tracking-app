import { test, expect, type Page } from "@playwright/test";

import { stubAi } from "./ai-fixtures";
import { seedApp } from "./seed";

// What survives a hard refresh, in a real browser.
//
// The new-user tests plant nothing: an empty localStorage must mean an empty app,
// and everything the user then enters has to come back. The last two start from a
// returning user (seedApp) because deleting a meal and reloading an unsaved
// estimate both need a history to act on.
//
// The tests that log a meal go through the AI seam, which now calls /api/ai. What
// is under test is what persists, not what the model says, so those routes are
// stubbed (see ai-fixtures) — otherwise these assertions would ride on a live
// model's wording and latency.

const dashboardReady = async (page: Page) => {
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
};

const calories = (page: Page) => page.getByRole("region", { name: "Calories" });

test.beforeEach(async ({ page }) => {
  await stubAi(page);

  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  (page as Page & { _errors: string[] })._errors = errors;
});

test.afterEach(async ({ page }) => {
  const errors = (page as Page & { _errors: string[] })._errors ?? [];
  expect(errors, `console/page errors: ${errors.join("\n")}`).toEqual([]);
});

test("16 — a brand-new user is asked to set up a profile, not shown someone else's numbers", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByText("Set up your profile to calculate estimated daily nutrition targets."),
  ).toBeVisible();
  await expect(calories(page)).toHaveCount(0);

  // The targets card has nothing to compute from and must say so.
  await page.goto("/profile");
  const targets = page.getByRole("region", { name: "Estimated daily targets" });
  await expect(targets).toContainText("Enter your age, weight and height");
  await expect(targets).not.toContainText("kcal");
});

test("6 — an incomplete profile cannot be saved, and says which fields it needs", async ({
  page,
}) => {
  await page.goto("/profile");

  await page.getByRole("button", { name: "Create profile & see targets" }).click();

  await expect(page.getByText("Enter your age.")).toBeVisible();
  await expect(page.getByText("Enter your weight.")).toBeVisible();
  await expect(page.getByText("Enter your height.")).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/); // no navigation, nothing saved

  // The error clears as soon as the field is corrected.
  await page.getByLabel("Age").fill("34");
  await expect(page.getByText("Enter your age.")).toHaveCount(0);
});

test("1, 2 — a profile created from scratch computes targets and survives a refresh", async ({
  page,
}) => {
  await page.goto("/profile");

  await page.getByLabel("Age").fill("34");
  await page.getByLabel("Sex (for calc)").selectOption("male");
  await page.getByLabel("Weight (lb)").fill("176");
  await page.getByLabel("Height, feet").fill("5");
  await page.getByLabel("Height, inches").fill("10");
  await page.getByLabel("Activity level").selectOption("moderately_active");
  await page.getByRole("radio", { name: "Gain muscle gradually" }).click();

  // 176 lb / 5'10" / 34yo male, moderately active, gaining muscle -> 2960 kcal.
  const targets = page.getByRole("region", { name: "Estimated daily targets" });
  await expect(targets).toContainText("2960");
  await expect(targets).toContainText("160"); // protein

  await page.getByRole("button", { name: "Create profile & see targets" }).click();
  await expect(page).toHaveURL("/");
  await dashboardReady(page);
  await expect(calories(page)).toContainText("0 of 2960 kcal consumed");

  // The actual point: a hard refresh must not lose the user.
  await page.reload();
  await dashboardReady(page);
  await expect(calories(page)).toContainText("0 of 2960 kcal consumed");
  await expect(page.getByText("Goal: Gain muscle gradually")).toBeVisible();

  // And their inputs come back in the units they entered them in.
  await page.goto("/profile");
  await expect(page.getByLabel("Weight (lb)")).toHaveValue("176");
  await expect(page.getByLabel("Height, feet")).toHaveValue("5");
  await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();
});

test("8 — a logged meal survives a refresh, totals and all", async ({ page }) => {
  // Start from a profile, since a meal needs targets to count against.
  await page.goto("/profile");
  await page.getByLabel("Age").fill("34");
  await page.getByLabel("Sex (for calc)").selectOption("male");
  await page.getByLabel("Weight (lb)").fill("176");
  await page.getByLabel("Height, feet").fill("5");
  await page.getByLabel("Height, inches").fill("10");
  await page.getByLabel("Activity level").selectOption("moderately_active");
  await page.getByRole("radio", { name: "Gain muscle gradually" }).click();
  await page.getByRole("button", { name: "Create profile & see targets" }).click();
  await dashboardReady(page);

  await page.getByLabel("Describe it naturally").fill("150g grilled chicken breast and 1 cup of white rice");
  await page.getByRole("button", { name: "Estimate meal" }).click();

  await expect(page).toHaveURL(/\/meals\/new$/);
  await page.getByRole("button", { name: "Save meal" }).click();
  await expect(page).toHaveURL("/");
  await dashboardReady(page);

  const consumed = await calories(page).textContent();
  const logged = Number(consumed!.match(/(\d+) of 2960 kcal consumed/)![1]);
  expect(logged).toBeGreaterThan(0);

  await page.reload();
  await dashboardReady(page);

  await expect(calories(page)).toHaveText(consumed!);
  await expect(page.getByRole("link", { name: /grilled chicken|Lunch|Dinner|Breakfast|Snack/ }).first()).toBeVisible();
});

test("17 — a corrupt saved payload starts the user fresh instead of crashing", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("macroEstimate.v1", "{ not json at all");
  });

  await page.goto("/");

  await expect(
    page.getByText("Set up your profile to calculate estimated daily nutrition targets."),
  ).toBeVisible();
});

test("13 — an unsaved estimate survives a reload of the review screen", async ({ page }) => {
  // The estimate is a whole AI call the user has not committed to yet. Before the
  // session was persisted, refreshing here dropped it and bounced them home.
  await seedApp(page);
  await page.goto("/");
  await dashboardReady(page);

  await page.getByLabel("Describe it naturally").fill("150g grilled chicken breast and 1 cup rice");
  await page.getByRole("button", { name: "Estimate meal" }).click();
  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();

  await page.reload();

  await expect(page).toHaveURL(/\/meals\/new$/);
  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();

  // And it is still saveable from there.
  await page.getByRole("button", { name: "Save meal" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("listitem")).toHaveCount(3); // 2 seeded + the new one
});

test("9 — a deleted meal stays deleted across a reload", async ({ page }) => {
  await seedApp(page);
  await page.goto("/");
  await dashboardReady(page);

  await page.locator('a[href^="/meals/"]').first().click();
  await page.getByRole("button", { name: "Delete meal" }).click();
  await expect(page).toHaveURL("/");

  await page.reload();
  await dashboardReady(page);

  await expect(page.locator('a[href^="/meals/"]')).toHaveCount(1);
});
