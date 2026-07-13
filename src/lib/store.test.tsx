import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MacroStoreProvider, useMacroStore } from "./store";
import type { MacroStoreValue } from "./store";
import { createSeedState } from "./seed";
import { loadState, saveState, STORAGE_KEY } from "./storage";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

// These tests are about the store's orchestration — clarify then estimate, refine
// changes the suggestion, a failure never wedges a busy flag — so the AI answers
// from the deterministic fixture rather than over the network. The seam itself
// (requests, validation, error copy) is covered in ai.test.ts.
vi.mock("./ai", () => import("./ai.fixtures"));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MacroStoreProvider>{children}</MacroStoreProvider>
);

/**
 * Put the seed fixture into localStorage, standing in for a returning user who
 * already has a profile and a history. The store itself no longer fabricates a
 * person — a genuinely new user starts empty (see `describe("a new user")`).
 */
function seedStorage() {
  const { profile, targets, meals } = createSeedState(new Date());
  saveState({ profile, targets, meals, unit: profile.measurementSystem });
}

/** Render the store over whatever is currently in storage, and wait for it to hydrate. */
async function renderStore() {
  const view = renderHook(() => useMacroStore(), { wrapper });
  await waitFor(() => expect(view.result.current.state).not.toBeNull());
  return view;
}

/** Render a returning user: storage already holds the seeded profile and meals. */
async function renderSeeded() {
  seedStorage();
  return renderStore();
}

const state = (r: { current: MacroStoreValue }) => r.current.state!;

beforeEach(() => {
  push.mockClear();
  window.localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 6, 13, 14, 30)); // Mon 13 Jul 2026, 2:30pm local
});

afterEach(() => {
  vi.useRealTimers();
  // A test that stubs localStorage must not leak a broken one into the next test.
  vi.restoreAllMocks();
});

describe("initialisation", () => {
  it("renders no stored state on the server, so hydration cannot mismatch on 'today'", () => {
    // Hydration reads localStorage and the clock, neither of which exists on the
    // server. If either ran during render, a server in UTC and a browser in
    // another zone could disagree about which meals are "today" and React would
    // blow up. Effects don't run server-side, so a server render must come back empty.
    seedStorage();

    function Probe() {
      const { state } = useMacroStore();
      return <span>{state === null ? "no-state" : `hydrated:${state.meals.length}`}</span>;
    }

    const html = renderToStaticMarkup(
      <MacroStoreProvider>
        <Probe />
      </MacroStoreProvider>,
    );

    expect(html).toContain("no-state");
    expect(html).not.toContain("hydrated");
  });

  it("hydrates the profile, targets and meals from storage", async () => {
    const { result } = await renderSeeded();
    expect(state(result).profile?.id).toBe("u1");
    expect(state(result).targets).toEqual({
      calories: 2960,
      proteinGrams: 160,
      carbohydrateGrams: 379,
      fatGrams: 89,
    });
    expect(state(result).meals).toHaveLength(6);
  });

  it("takes the unit system from the stored profile", async () => {
    const { result } = await renderSeeded();
    expect(state(result).unit).toBe("imperial");
  });

  it("fills the profile form draft from the stored profile", async () => {
    const { result } = await renderSeeded();
    expect(state(result).pd).toMatchObject({ age: 34, sex: "male", weight: 176, heightFt: 5, heightIn: 10 });
    expect(state(result).profileSaved).toBe(true);
  });

  it("defaults the entry time to now", async () => {
    const { result } = await renderSeeded();
    expect(state(result).entryWhen).toBe("2026-07-13T14:30");
  });
});

describe("a new user", () => {
  it("starts with no profile, no meals and no targets — never a fabricated person", async () => {
    const { result } = await renderStore();

    expect(state(result).profile).toBeNull();
    expect(state(result).meals).toEqual([]);
    expect(state(result).targets).toEqual({
      calories: 0,
      proteinGrams: 0,
      carbohydrateGrams: 0,
      fatGrams: 0,
    });
    expect(state(result).profileSaved).toBe(false);
  });

  it("starts with an empty profile form", async () => {
    const { result } = await renderStore();
    expect(state(result).pd).toMatchObject({ age: "", weight: "", heightCm: "", heightFt: "" });
  });

  it("starts empty rather than crashing when the saved payload is corrupt", async () => {
    window.localStorage.setItem(STORAGE_KEY, "{ not json");

    const { result } = await renderStore();
    expect(state(result).profile).toBeNull();
    expect(state(result).meals).toEqual([]);
  });

  it("creates a profile, computes targets from it, and persists both", async () => {
    const { result } = await renderStore();

    // Unit first: switching it converts whatever is already in the form.
    act(() => result.current.setUnit("metric"));
    act(() =>
      result.current.setProfileDraft({
        age: "34",
        sex: "male",
        weight: "80",
        heightCm: "178",
        activityLevel: "moderately_active",
        fitnessGoal: "gain_muscle_gradually",
      }),
    );
    act(() => result.current.saveProfile());

    expect(state(result).profile).not.toBeNull();
    expect(state(result).targets.calories).toBe(2960);
    expect(push).toHaveBeenCalledWith("/");

    const stored = loadState()!;
    expect(stored.profile).toMatchObject({ age: 34, weightKg: 80, heightCm: 178 });
    expect(stored.targets.calories).toBe(2960);
  });
});

describe("persistence", () => {
  it("survives a remount: a second store reads back what the first one saved", async () => {
    const first = await renderStore();
    act(() => first.result.current.setUnit("metric"));
    act(() =>
      first.result.current.setProfileDraft({
        age: "40",
        sex: "female",
        weight: "65",
        heightCm: "165",
        fitnessGoal: "lose_weight_gradually",
      }),
    );
    act(() => first.result.current.saveProfile());

    const targets = state(first.result).targets;
    first.unmount();

    // A refresh: a brand-new store over the same storage.
    const second = await renderStore();

    expect(state(second.result).profile).toMatchObject({
      age: 40,
      sexForCalculation: "female",
      weightKg: 65,
      heightCm: 165,
      fitnessGoal: "lose_weight_gradually",
    });
    expect(state(second.result).targets).toEqual(targets);
    expect(state(second.result).unit).toBe("metric");
    expect(state(second.result).profileSaved).toBe(true);
    expect(state(second.result).pd).toMatchObject({ age: 40, weight: 65, heightCm: 165 });
  });

  it("persists a newly logged meal, totals and all", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await result.current.submitMeal();
    });
    act(() => result.current.saveMeal());

    const stored = loadState()!;
    expect(stored.meals).toHaveLength(7);
    expect(stored.meals[0].originalInput).toBe("150g grilled chicken breast and 1 cup rice");
    expect(stored.meals[0].totalCalories).toBe(state(result).meals[0].totalCalories);
  });

  it("persists an edit to a saved meal", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.changeQty(0, "4"));
    act(() => result.current.saveMeal());

    expect(loadState()!.meals.find((m) => m.id === "m1")!.totalCalories).toBe(550);
  });

  it("persists a deletion", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());

    const stored = loadState()!;
    expect(stored.meals).toHaveLength(5);
    expect(stored.meals.find((m) => m.id === "m1")).toBeUndefined();
  });

  it("persists the unit system on its own, before any profile is saved", async () => {
    const { result } = await renderStore();
    act(() => result.current.setUnit("metric"));

    expect(loadState()!.unit).toBe("metric");
  });

  it("does not persist transient UI state — only the profile, targets, meals and unit", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("two eggs on toast"));
    await act(async () => {
      await result.current.getReco();
    });
    act(() => result.current.openMeal("m1"));

    const raw = window.localStorage.getItem(STORAGE_KEY)!;
    expect(raw).not.toContain("two eggs on toast");
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual([
      "meals",
      "profile",
      "targets",
      "unit",
      "updatedAt",
      "version",
    ]);
  });

  it("keeps working when the browser refuses to store anything", async () => {
    // Safari private mode, or a full quota. The app must degrade to
    // in-memory-only rather than throwing in the middle of a save.
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("QuotaExceededError");
      });

    const { result } = await renderStore();
    act(() => result.current.setUnit("metric"));
    act(() =>
      result.current.setProfileDraft({ age: "34", sex: "male", weight: "80", heightCm: "178" }),
    );

    expect(() => act(() => result.current.saveProfile())).not.toThrow();
    expect(state(result).profile).not.toBeNull();
    expect(state(result).targets.calories).toBeGreaterThan(0);

    setItem.mockRestore();
  });
});

describe("meal entry", () => {
  it("refuses an empty description without clearing anything", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.submitMeal();
    });
    expect(state(result).entryError).toBe("Describe what you ate first.");
    expect(push).not.toHaveBeenCalled();
  });

  it("shows clarification questions for a vague description and stays on the dashboard", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("some chicken and rice"));
    await act(async () => {
      await result.current.submitMeal();
    });

    expect(state(result).clarifyRows).not.toBeNull();
    expect(state(result).clarifyRows!.length).toBeGreaterThanOrEqual(2);
    expect(state(result).clarifyRows!.length).toBeLessThanOrEqual(3);
    expect(state(result).entryBusy).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it("goes straight to the estimate when the description is already specific", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("150g grilled chicken breast and 1 cup of white rice"));
    await act(async () => {
      await result.current.submitMeal();
    });

    expect(state(result).clarifyRows).toBeNull();
    expect(state(result).draft).not.toBeNull();
    expect(push).toHaveBeenCalledWith("/meals/new");
  });

  it("never asks for clarification twice (PRD §9)", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("some chicken"));
    await act(async () => {
      await result.current.submitMeal();
    });
    expect(state(result).clarifyRows).not.toBeNull();

    await act(async () => {
      await result.current.estimateWithAnswers();
    });

    expect(state(result).clarifyRows).toBeNull();
    expect(state(result).draft).not.toBeNull();
    expect(push).toHaveBeenCalledWith("/meals/new");
  });

  it("skipping clarification still produces an estimate", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("some chicken"));
    await act(async () => {
      await result.current.submitMeal();
    });
    await act(async () => {
      await result.current.skipClarify();
    });

    expect(state(result).clarifyRows).toBeNull();
    expect(state(result).draft!.items.length).toBeGreaterThan(0);
  });

  it("records clarification answers as they are typed", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("some chicken"));
    await act(async () => {
      await result.current.submitMeal();
    });
    act(() => result.current.setClarifyAnswer(0, "palm-sized"));
    expect(state(result).clarifyRows![0].answer).toBe("palm-sized");
  });

  it("builds a draft with a null id, the original text and the chosen time", async () => {
    const { result } = await renderSeeded();
    act(() => {
      result.current.setEntryText("150g grilled chicken breast and 1 cup rice");
      result.current.setEntryWhen("2026-07-13T09:30");
    });
    await act(async () => {
      await result.current.submitMeal();
    });

    const d = state(result).draft!;
    expect(d.id).toBeNull();
    expect(d.originalInput).toBe("150g grilled chicken breast and 1 cup rice");
    expect(new Date(d.consumedAt).getHours()).toBe(9);
  });

  it("lets an explicit meal-type selection beat the inferred one", async () => {
    const { result } = await renderSeeded();
    act(() => {
      result.current.setEntryText("150g grilled chicken breast and 1 cup rice");
      result.current.setEntryMealType("dinner");
    });
    await act(async () => {
      await result.current.submitMeal();
    });
    expect(state(result).draft!.mealType).toBe("dinner");
  });

  it("preserves the entry text on error so the user can retry (PRD §17)", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("2 eggs FAILTEST"));
    await act(async () => {
      await result.current.submitMeal();
    });

    expect(state(result).entryError).toBeTruthy();
    expect(state(result).entryText).toBe("2 eggs FAILTEST");
    expect(state(result).entryBusy).toBe(false);
    expect(state(result).draft).toBeNull();
  });
});

describe("meal review, save and delete", () => {
  it("opens a saved meal into the draft", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));

    const d = state(result).draft!;
    expect(d.id).toBe("m1");
    expect(d.items).toHaveLength(3);
    expect(d.originalInput).toContain("scrambled eggs");
  });

  it("does not mutate the saved meal when the draft is edited", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.setItem(0, { calories: "999" }));

    const saved = state(result).meals.find((m) => m.id === "m1")!;
    expect(saved.items[0].calories).toBe(180);
    expect(saved.totalCalories).toBe(370);
  });

  it("rescales an item's macros when its quantity changes", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.changeQty(0, "4")); // 2 eggs -> 4

    const it = state(result).draft!.items[0];
    expect(it.quantity).toBe("4");
    expect(it.calories).toBe(360);
    expect(it.proteinGrams).toBe(24);
  });

  it("adds and removes items", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));

    act(() => result.current.addItem());
    expect(state(result).draft!.items).toHaveLength(4);
    expect(state(result).draft!.items[3]).toMatchObject({
      name: "",
      quantity: 1,
      unit: "serving",
      calories: 0,
    });

    act(() => result.current.removeItem(3));
    expect(state(result).draft!.items).toHaveLength(3);
  });

  it("saves an edited meal, recomputing totals and returning to the dashboard", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.changeQty(0, "4")); // 180 -> 360 kcal
    act(() => result.current.saveMeal());

    const saved = state(result).meals.find((m) => m.id === "m1")!;
    expect(saved.totalCalories).toBe(550); // 360 + 150 + 40
    expect(saved.items[0].quantity).toBe(4); // coerced back to a number
    expect(typeof saved.items[0].calories).toBe("number");

    expect(state(result).meals).toHaveLength(6); // updated in place, not appended
    expect(state(result).draft).toBeNull();
    expect(push).toHaveBeenCalledWith("/");
  });

  it("prepends a newly estimated meal and clears the entry form", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await result.current.submitMeal();
    });
    act(() => result.current.saveMeal());

    expect(state(result).meals).toHaveLength(7);
    expect(state(result).meals[0].originalInput).toBe(
      "150g grilled chicken breast and 1 cup rice",
    );
    expect(state(result).meals[0].id).not.toBe("m1");
    expect(state(result).entryText).toBe("");
    expect(state(result).entryMealType).toBe("unspecified");
    expect(state(result).draft).toBeNull();
  });

  it("cancelling discards the draft without touching the meals", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.setItem(0, { calories: "999" }));
    act(() => result.current.cancelMeal());

    expect(state(result).draft).toBeNull();
    expect(state(result).meals.find((m) => m.id === "m1")!.totalCalories).toBe(370);
    expect(push).toHaveBeenCalledWith("/");
  });

  it("deletes a saved meal", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());

    expect(state(result).meals).toHaveLength(5);
    expect(state(result).meals.find((m) => m.id === "m1")).toBeUndefined();
    expect(state(result).draft).toBeNull();
    expect(push).toHaveBeenCalledWith("/");
  });

  it("will not delete an unsaved draft", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await result.current.submitMeal();
    });
    act(() => result.current.deleteMeal());

    expect(state(result).meals).toHaveLength(6); // nothing removed
  });
});

describe("profile", () => {
  it("converts entered values when the unit system is switched, rather than clearing them", async () => {
    const { result } = await renderSeeded();
    expect(state(result).pd).toMatchObject({ weight: 176, heightFt: 5, heightIn: 10 });

    act(() => result.current.setUnit("metric"));
    expect(state(result).pd).toMatchObject({ weight: 79.8, heightCm: 178, heightFt: "", heightIn: "" });

    act(() => result.current.setUnit("imperial"));
    expect(state(result).pd).toMatchObject({ weight: 176, heightFt: 5, heightIn: 10 });
  });

  it("interprets a free-text goal into a structured one", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setProfileDraft({ goalText: "I want to lose about ten pounds" }));
    await act(async () => {
      await result.current.interpretGoalFromText();
    });

    expect(state(result).pd.fitnessGoal).toBe("lose_weight_gradually");
    expect(state(result).goalBusy).toBe(false);
    expect(state(result).goalError).toBe("");
  });

  it("refuses to interpret an empty goal", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.interpretGoalFromText();
    });
    expect(state(result).goalError).toBe("Type a goal first, or pick one below.");
  });

  it("saves the profile, recomputes targets and returns to the dashboard", async () => {
    const { result } = await renderSeeded();
    act(() =>
      result.current.setProfileDraft({
        fitnessGoal: "lose_weight_gradually",
        diet: "vegetarian, no shellfish",
      }),
    );
    act(() => result.current.saveProfile());

    expect(state(result).profile!.fitnessGoal).toBe("lose_weight_gradually");
    expect(state(result).profile!.dietaryPreferences).toEqual(["vegetarian", "no shellfish"]);
    expect(state(result).targets.calories).toBe(2260); // recomputed for the new goal
    expect(state(result).profileSaved).toBe(true);
    expect(push).toHaveBeenCalledWith("/");
  });

  it("keeps the profile's original id and createdAt when re-saving", async () => {
    const { result } = await renderSeeded();
    const createdAt = state(result).profile!.createdAt;
    act(() => result.current.saveProfile());

    expect(state(result).profile!.id).toBe("u1");
    expect(state(result).profile!.createdAt).toBe(createdAt);
  });
});

describe("profile validation", () => {
  it("refuses to save an empty form, and reports every missing field", async () => {
    const { result } = await renderStore();
    act(() => result.current.saveProfile());

    expect(state(result).profileErrors).toEqual({
      age: "Enter your age.",
      weight: "Enter your weight.",
      height: "Enter your height.",
    });
    expect(state(result).profile).toBeNull();
    expect(state(result).targets.calories).toBe(0);
    expect(push).not.toHaveBeenCalled();
    expect(loadState()?.profile ?? null).toBeNull();
  });

  it("refuses to save an implausible weight rather than clamping it into a target", async () => {
    const { result } = await renderStore();
    act(() => result.current.setUnit("metric"));
    act(() =>
      result.current.setProfileDraft({ age: "34", sex: "male", weight: "2", heightCm: "178" }),
    );
    act(() => result.current.saveProfile());

    expect(state(result).profileErrors.weight).toBeTruthy();
    expect(state(result).profile).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("clears a field's error as soon as it is corrected", async () => {
    const { result } = await renderStore();
    act(() => result.current.setUnit("metric"));
    act(() => result.current.setProfileDraft({ sex: "male", weight: "80", heightCm: "178" }));
    act(() => result.current.saveProfile());
    expect(state(result).profileErrors.age).toBe("Enter your age.");

    act(() => result.current.setProfileDraft({ age: "34" }));

    expect(state(result).profileErrors).toEqual({});
    expect(state(result).profile).toBeNull(); // corrected, but not saved until they ask
  });

  it("does not nag with errors before the first save attempt", async () => {
    const { result } = await renderStore();
    act(() => result.current.setProfileDraft({ age: "3" }));

    expect(state(result).profileErrors).toEqual({});
  });

  it("drops the errors once the profile saves", async () => {
    const { result } = await renderStore();
    act(() => result.current.saveProfile());
    expect(state(result).profileErrors.age).toBeTruthy();

    act(() => result.current.setUnit("metric"));
    act(() =>
      result.current.setProfileDraft({ age: "34", sex: "male", weight: "80", heightCm: "178" }),
    );
    act(() => result.current.saveProfile());

    expect(state(result).profileErrors).toEqual({});
    expect(state(result).profile).not.toBeNull();
    expect(push).toHaveBeenCalledWith("/");
  });

  it("re-validates against the new unit system when the toggle is switched", async () => {
    const { result } = await renderStore();
    // The bounds are the same person either way, but the message has to be in the
    // units the user is actually looking at.
    act(() => result.current.setProfileDraft({ age: "34", weight: "800", heightFt: "5", heightIn: "10" }));
    act(() => result.current.saveProfile());
    expect(state(result).profileErrors.weight).toBe("Weight must be between 55 and 770 lb.");

    act(() => result.current.setUnit("metric"));
    expect(state(result).profileErrors.weight).toBe("Weight must be between 25 and 350 kg.");
  });
});

describe("recommendations", () => {
  it("generates a recommendation from the remaining macros", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.getReco();
    });

    const reco = state(result).reco!;
    expect(reco.title).toBeTruthy();
    // Seeded: 2960 target - 1110 consumed today = 1850 kcal remaining.
    expect(reco.rationale).toContain("1850");
    expect(state(result).recoBusy).toBe(false);
    expect(state(result).recoRefineCount).toBe(0);
  });

  it("refines into a visibly different recommendation and counts the refinement", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.getReco();
    });
    const first = state(result).reco!.title;

    act(() => result.current.setRecoFeedback("make it vegetarian"));
    await act(async () => {
      await result.current.refineReco();
    });

    expect(state(result).reco!.title).not.toBe(first);
    expect(state(result).recoRefineCount).toBe(1);
    expect(state(result).recoFeedback).toBe(""); // input cleared for the next round
  });

  it("ignores a refine with no feedback typed", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.getReco();
    });
    const first = state(result).reco!;

    await act(async () => {
      await result.current.refineReco();
    });
    expect(state(result).reco).toBe(first);
    expect(state(result).recoRefineCount).toBe(0);
  });

  it("dismisses a recommendation", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.getReco();
    });
    act(() => result.current.dismissReco());

    expect(state(result).reco).toBeNull();
    expect(state(result).recoRefineCount).toBe(0);
  });

  it("'I ate this' pre-fills the entry box and logs nothing (PRD §14)", async () => {
    const { result } = await renderSeeded();
    await act(async () => {
      await result.current.getReco();
    });
    const reco = state(result).reco!;

    act(() => result.current.logReco());

    expect(state(result).meals).toHaveLength(6); // nothing was logged
    expect(state(result).entryText).toBe(`${reco.title} — ${reco.ingredients.join(", ")}`);
    expect(state(result).entryMealType).toBe("unspecified");
    expect(state(result).reco).toBeNull();
    expect(push).toHaveBeenCalledWith("/");
  });

  it("surfaces a recommendation error without wedging the busy flag", async () => {
    const { result } = await renderSeeded();
    act(() => result.current.setRecoFeedback("FAILTEST"));
    await act(async () => {
      await result.current.refineReco();
    });

    expect(state(result).recoError).toBeTruthy();
    expect(state(result).recoBusy).toBe(false);
  });
});
