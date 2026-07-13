import { test, expect, type Page } from "@playwright/test";

// Walks the PRD §25 acceptance list against the real app in a browser.
// Everything renders client-side after the store seeds, so these tests are the
// only thing that actually proves the screens work end to end.

const dashboardReady = async (page: Page) => {
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    // A hydration mismatch surfaces here and nowhere else — fail loudly on it.
    if (m.type() === "error") errors.push(m.text());
  });
  (page as Page & { _errors: string[] })._errors = errors;
});

test.afterEach(async ({ page }) => {
  const errors = (page as Page & { _errors: string[] })._errors ?? [];
  expect(errors, `console/page errors: ${errors.join("\n")}`).toEqual([]);
});

test("2, 8 — dashboard shows seeded targets and today's consumption", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  // Seed: 2960 kcal target, 1110 consumed today (370 breakfast + 740 lunch).
  const hero = page.getByRole("region", { name: "Calories" });
  await expect(hero).toContainText("1850 left");
  await expect(hero).toContainText("1110 of 2960 kcal consumed");
  await expect(hero).toContainText("38%");

  // Macro cards carry a text status, not just colour (PRD §22).
  await expect(page.getByText("87 g remaining")).toBeVisible(); // protein 73/160
  await expect(page.getByText("Goal: Gain muscle gradually")).toBeVisible();

  // Both seeded meals are listed, newest first.
  const meals = page.getByRole("listitem");
  await expect(meals.first()).toContainText("Lunch · 12:45 PM");
  await expect(meals.first()).toContainText("740");
});

test("3, 4, 5, 6, 7, 8 — the full loop: describe → clarify → review → edit → save", async ({
  page,
}) => {
  await page.goto("/");
  await dashboardReady(page);

  // 3. Describe a meal in natural language.
  await page.getByLabel("Describe it naturally").fill("some scrambled eggs and toast");
  await page.getByRole("button", { name: "Estimate meal" }).click();

  // 4. Exactly one round of clarification, capped at three questions.
  const clarify = page.getByRole("region", { name: "Clarifying questions" });
  await expect(clarify).toBeVisible();
  const questions = clarify.getByRole("textbox");
  expect(await questions.count()).toBeLessThanOrEqual(3);

  await questions.first().fill("palm-sized");
  await clarify.getByRole("button", { name: "Estimate now" }).click();

  // 5. A structured estimate to review.
  await expect(page).toHaveURL(/\/meals\/new$/);
  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();
  // The quotes around the echoed input are typographic, so match on the text itself.
  await expect(page.locator("p").filter({ hasText: "You said:" })).toContainText(
    "some scrambled eggs and toast",
  );
  await expect(page.getByText("Assumptions we made")).toBeVisible();

  // The clarification round must not repeat.
  await expect(page.getByRole("region", { name: "Clarifying questions" })).toHaveCount(0);

  // 6. Edit before saving — changing quantity rescales that row and the totals.
  // The desktop grid and the mobile stacked card are both in the DOM (one is
  // display:none), and share accessible names — so select whichever is visible.
  const shown = (name: string) => page.getByLabel(name, { exact: true }).filter({ visible: true });

  const eggQty = shown("Qty of scrambled eggs");
  await expect(eggQty).toHaveValue("2");
  await eggQty.fill("4");

  await expect(shown("Cal for scrambled eggs")).toHaveValue("360"); // 180 * 2
  await expect(shown("Protein for scrambled eggs")).toHaveValue("24");

  // Totals recompute live: 360 + 150 + 40 = 550
  await expect(page.getByText("550", { exact: true }).filter({ visible: true })).toBeVisible();

  // 7 + 8. Save, and see it in the daily totals.
  await page.getByRole("button", { name: "Save meal" }).click();
  await expect(page).toHaveURL("/");
  await dashboardReady(page);

  // 1110 previously consumed + 550 = 1660
  await expect(page.getByRole("region", { name: "Calories" })).toContainText(
    "1660 of 2960 kcal consumed",
  );
});

test("9 — a saved meal can be edited and deleted, updating totals immediately", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  // Open the seeded lunch (740 kcal).
  await page.getByRole("link", { name: /Lunch/ }).click();
  await expect(page).toHaveURL(/\/meals\/m2$/);
  await expect(page.getByRole("heading", { name: "Edit meal" })).toBeVisible();

  await page.getByRole("button", { name: "Delete meal" }).click();
  await expect(page).toHaveURL("/");
  await dashboardReady(page);

  // 1110 - 740 = 370 remaining consumed
  await expect(page.getByRole("region", { name: "Calories" })).toContainText(
    "370 of 2960 kcal consumed",
  );
  await expect(page.getByRole("link", { name: /Lunch/ })).toHaveCount(0);
});

test("10, 11 — a recommendation can be generated, refined, and is never auto-logged", async ({
  page,
}) => {
  await page.goto("/");
  await dashboardReady(page);

  await page.getByRole("button", { name: "Recommend my next meal" }).click();

  await expect(page.getByText("Suggested next meal")).toBeVisible();

  // The rationale cites the actual remaining macros (2960 - 1110 = 1850).
  await expect(page.getByText(/You have 1850 kcal/)).toBeVisible();

  const firstTitle = await page
    .getByRole("heading", { name: "Grilled chicken with quinoa and roasted vegetables" })
    .textContent();

  // 11. Refine in natural language -> a visibly different suggestion.
  await page.getByLabel("Not quite right?").fill("make it vegetarian");
  await page.getByRole("button", { name: "Refine" }).click();

  await expect(page.getByText("Refined 1× · based on your feedback")).toBeVisible();
  await expect(page.getByText("Vegetarian lentil and halloumi bowl")).toBeVisible();
  expect(firstTitle).not.toContain("Vegetarian lentil");

  // 14 (PRD §14). "I ate this" pre-fills the entry box and logs nothing.
  // Count the meal links specifically — the reco card's "suggested portions" are
  // also list items, so a bare listitem count would not measure what we mean.
  const loggedMeals = page.locator('a[href^="/meals/"]');
  const before = await loggedMeals.count();

  await page.getByRole("button", { name: "I ate this" }).click();

  await expect(page.getByLabel("Describe it naturally")).toHaveValue(
    /^Vegetarian lentil and halloumi bowl — /,
  );
  await expect(loggedMeals).toHaveCount(before); // nothing was logged
  await expect(page.getByText("Suggested next meal")).toHaveCount(0);
});

test("1, 2 — profile edits recompute targets, and units convert rather than clear", async ({
  page,
}) => {
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();

  // Seeded imperial: 176 lb, 5'10".
  await expect(page.getByLabel("Weight (lb)")).toHaveValue("176");
  await expect(page.getByLabel("Height, feet")).toHaveValue("5");
  await expect(page.getByLabel("Height, inches")).toHaveValue("10");

  // Switching units converts the entered values (§5.4) rather than blanking them.
  await page.getByRole("radio", { name: "Metric" }).click();
  await expect(page.getByLabel("Weight (kg)")).toHaveValue("79.8");
  await expect(page.getByLabel("Height (cm)")).toHaveValue("178");

  // The dark targets card is live — it tracks the form, not the saved profile.
  const targets = page.getByRole("region", { name: "Estimated daily targets" });
  await expect(targets).toContainText("2960");

  await page.getByRole("radio", { name: "Lose weight gradually" }).click();
  await expect(targets).toContainText("2260"); // recomputed for the new goal

  // Free-text goal interpretation (PRD §5), correctable by the user.
  await page.getByLabel("Describe it in your own words").fill("I want to bulk up");
  await page.getByRole("button", { name: "Interpret" }).click();
  await expect(page.getByRole("radio", { name: "Gain muscle gradually" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Saving recomputes the dashboard's targets.
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page).toHaveURL("/");
  await dashboardReady(page);
  await expect(page.getByRole("region", { name: "Calories" })).toContainText("of 2960 kcal");
});

test("12 — reports show target vs. actual per day in neutral language", async ({ page }) => {
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

  // Seed: today + four history days.
  await expect(page.getByText("Days logged")).toBeVisible();
  const dayCards = page.getByRole("listitem");
  await expect(dayCards).toHaveCount(5);

  await expect(dayCards.first()).toContainText("Today ·");

  // 2810 kcal vs a 2960 target is inside the ±10% band.
  const yesterday = dayCards.nth(1);
  await expect(yesterday).toContainText("Within target range");

  // 2200 vs 2960 is 26% under -> "Below target", phrased neutrally.
  await expect(dayCards.nth(4)).toContainText("Below target");
  await expect(dayCards.nth(4)).toContainText("-760 kcal below");

  // No judgmental scoring on the day cards (PRD §15). Scoped to the cards: the
  // page's own subtitle says "no scores, no judgment", which would match here.
  await expect(dayCards.filter({ hasText: /good day|bad day|score/i })).toHaveCount(0);
});

test("14, 17 — an AI failure preserves the user's text and offers a retry", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  const input = page.getByLabel("Describe it naturally");
  await input.fill("2 eggs on toast FAILTEST");
  await page.getByRole("button", { name: "Estimate meal" }).click();

  // Next.js renders its own always-present role="alert" route announcer, so scope
  // to the entry card rather than querying the role globally.
  const alert = page.locator("[role=alert]").filter({ hasText: "retry" });
  await expect(alert).toBeVisible();
  // The clarification check runs first, so this is the failure the user actually hits.
  await expect(alert).toContainText("The AI returned an unexpected format. Please retry.");

  // PRD §17: the input must survive the error.
  await expect(input).toHaveValue("2 eggs on toast FAILTEST");
  await expect(alert.getByRole("button", { name: "Retry" })).toBeVisible();

  // Retrying without the token succeeds, proving the path recovers.
  await input.fill("150g grilled chicken breast and 1 cup of white rice");
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page).toHaveURL(/\/meals\/new$/);
});

test("13, 21 — the core flow works at 375px with no horizontal page scroll", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await dashboardReady(page);

  const overflows = async () =>
    page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

  expect(await overflows()).toBe(false);

  // The item editor is the risky one — the desktop grid has a 620px minimum, so
  // below `sm` it must render as stacked cards instead of scrolling sideways.
  await page.getByRole("link", { name: /Breakfast/ }).click();
  await expect(page.getByRole("heading", { name: "Edit meal" })).toBeVisible();
  expect(await overflows()).toBe(false);

  // Exactly one layout is visible: the stacked mobile card, not the 620px-wide
  // desktop grid — which is what keeps the page from scrolling sideways.
  const qtyFields = page.getByLabel("Qty of scrambled eggs", { exact: true });
  await expect(qtyFields).toHaveCount(2); // both layouts exist in the DOM...
  await expect(qtyFields.filter({ visible: true })).toHaveCount(1); // ...one is rendered
  await expect(qtyFields.filter({ visible: true })).toBeEditable();

  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  expect(await overflows()).toBe(false);

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  expect(await overflows()).toBe(false);
});

test("22 — the whole loop is reachable by keyboard with visible focus", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  // Tab to the meal textarea and drive the estimate without a mouse.
  const input = page.getByLabel("Describe it naturally");
  await input.focus();
  await input.fill("150g grilled chicken breast and 1 cup of white rice");

  // The submit button must be reachable by tabbing forward from the textarea.
  // (A datetime-local is a multi-stop control in Chrome, so don't hardcode a count.)
  const submit = page.getByRole("button", { name: "Estimate meal" });
  for (let i = 0; i < 10 && !(await submit.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(submit).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/meals\/new$/);

  // The focused control has a real, visible outline (not `outline: none`).
  const qty = page
    .getByLabel("Qty of grilled chicken", { exact: true })
    .filter({ visible: true });
  await qty.focus();
  await expect(qty).toBeFocused();

  const outline = await qty.evaluate((el) => getComputedStyle(el).outlineWidth);
  expect(outline).not.toBe("0px");
});

test("/meals/new with no draft redirects to the dashboard", async ({ page }) => {
  await page.goto("/meals/new");
  await expect(page).toHaveURL("/");
  await dashboardReady(page);
});

test("an unknown meal id redirects to the dashboard", async ({ page }) => {
  await page.goto("/meals/does-not-exist");
  await expect(page).toHaveURL("/");
  await dashboardReady(page);
});

test("16 — the 'no meals today' empty state renders once today's meals are deleted", async ({
  page,
}) => {
  await page.goto("/");
  await dashboardReady(page);

  // Navigate by clicking, not page.goto: state is in-memory only, so a full page
  // load would reset the store back to the seed and undo each delete.
  const mealLinks = page.locator('a[href^="/meals/"]');
  await expect(mealLinks).toHaveCount(2);

  for (let i = 0; i < 2; i++) {
    await mealLinks.first().click();
    await expect(page.getByRole("heading", { name: "Edit meal" })).toBeVisible();
    await page.getByRole("button", { name: "Delete meal" }).click();
    await expect(page).toHaveURL("/");
  }

  await expect(mealLinks).toHaveCount(0);
  await expect(
    page.getByText("Describe your first meal or snack to begin tracking today."),
  ).toBeVisible();

  // The calorie hero falls back to the full target.
  await expect(page.getByRole("region", { name: "Calories" })).toContainText(
    "0 of 2960 kcal consumed",
  );
});

// --- persistence ------------------------------------------------------------
// The store writes to localStorage (see src/lib/persist.ts). These are the only
// tests that exercise a genuine browser reload, which is the whole point of it.

test("13 — a logged meal survives a reload", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  await page.getByLabel("Describe it naturally").fill("150g grilled chicken breast and 1 cup rice");
  await page.getByRole("button", { name: "Estimate meal" }).click();
  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();
  await page.getByRole("button", { name: "Save meal" }).click();
  await expect(page).toHaveURL("/");

  const hero = page.getByRole("region", { name: "Calories" });
  const consumed = await hero.textContent();

  await page.reload();
  await dashboardReady(page);

  // The meal is back, with its estimated items and its contribution to the rings.
  await expect(page.getByRole("listitem").first()).toContainText(/grilled chicken/i);
  await expect(page.getByRole("listitem")).toHaveCount(3); // 2 seeded + the new one
  await expect(hero).toHaveText(consumed!);
});

test("13 — a deletion survives a reload, and the seed is not handed back", async ({ page }) => {
  await page.goto("/");
  await dashboardReady(page);

  await page.locator('a[href^="/meals/"]').first().click();
  await page.getByRole("button", { name: "Delete meal" }).click();
  await expect(page).toHaveURL("/");

  await page.reload();
  await dashboardReady(page);

  await expect(page.locator('a[href^="/meals/"]')).toHaveCount(1);
});

test("13 — an unsaved estimate survives a reload of the review screen", async ({ page }) => {
  // Without persistence this refresh drops the AI's estimate and bounces the
  // user back to the dashboard with nothing to show for it.
  await page.goto("/");
  await dashboardReady(page);

  await page.getByLabel("Describe it naturally").fill("150g grilled chicken breast and 1 cup rice");
  await page.getByRole("button", { name: "Estimate meal" }).click();
  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();

  await page.reload();

  await expect(page.getByRole("heading", { name: "Review your meal" })).toBeVisible();
  await expect(page).toHaveURL("/meals/new");

  // And it is still saveable from there.
  await page.getByRole("button", { name: "Save meal" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("listitem")).toHaveCount(3);
});
