import type { Page } from "@playwright/test";

import { createSeedState } from "../src/lib/seed";
import { STORAGE_KEY, STORAGE_VERSION } from "../src/lib/storage";

/**
 * Give the browser a returning user: the seed fixture, written straight into
 * localStorage before the app boots.
 *
 * The app itself no longer invents a profile — a fresh browser is a fresh user
 * (see the persistence spec). Tests that want history therefore have to plant it,
 * which is exactly what a returning user's browser already holds.
 *
 * The script re-runs on every navigation, so it only writes when the key is
 * absent: a reload mid-test must show what the *app* saved, not the seed again.
 */
export async function seedApp(page: Page): Promise<void> {
  const { profile, targets, meals } = createSeedState(new Date());

  const payload = JSON.stringify({
    version: STORAGE_VERSION,
    profile,
    targets,
    meals,
    unit: profile.measurementSystem,
    updatedAt: new Date().toISOString(),
  });

  await page.addInitScript(
    ([key, value]) => {
      if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value);
    },
    [STORAGE_KEY, payload] as const,
  );
}
