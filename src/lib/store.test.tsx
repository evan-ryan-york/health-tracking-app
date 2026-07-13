import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MacroStoreProvider, useMacroStore } from "./store";
import type { MacroStoreValue } from "./store";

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

/** Render the store and wait for the client-side seed to land. */
async function renderStore() {
  const view = renderHook(() => useMacroStore(), { wrapper });
  await waitFor(() => expect(view.result.current.state).not.toBeNull());
  return view;
}

const state = (r: { current: MacroStoreValue }) => r.current.state!;

beforeEach(() => {
  push.mockClear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 6, 13, 14, 30)); // Mon 13 Jul 2026, 2:30pm local
});

afterEach(() => {
  vi.useRealTimers();
});

describe("initialisation", () => {
  it("renders no seeded state on the server, so hydration cannot mismatch on 'today'", () => {
    // The seed reads the clock. If it ran during render, a server in UTC and a
    // browser in another zone could disagree about which meals are "today" and
    // React would blow up on hydration. Effects don't run server-side, so a
    // server render must come back empty.
    function Probe() {
      const { state } = useMacroStore();
      return <span>{state === null ? "no-state" : `seeded:${state.meals.length}`}</span>;
    }

    const html = renderToStaticMarkup(
      <MacroStoreProvider>
        <Probe />
      </MacroStoreProvider>,
    );

    expect(html).toContain("no-state");
    expect(html).not.toContain("seeded");
  });

  it("seeds profile, targets and meals on the client", async () => {
    const { result } = await renderStore();
    expect(state(result).profile?.id).toBe("u1");
    expect(state(result).targets).toEqual({
      calories: 2960,
      proteinGrams: 160,
      carbohydrateGrams: 379,
      fatGrams: 89,
    });
    expect(state(result).meals).toHaveLength(6);
  });

  it("takes the unit system from the seeded profile", async () => {
    const { result } = await renderStore();
    expect(state(result).unit).toBe("imperial");
  });

  it("seeds the profile form draft from the saved profile", async () => {
    const { result } = await renderStore();
    expect(state(result).pd).toMatchObject({ age: 34, sex: "male", weight: 176, heightFt: 5, heightIn: 10 });
    expect(state(result).profileSaved).toBe(true);
  });

  it("defaults the entry time to now", async () => {
    const { result } = await renderStore();
    expect(state(result).entryWhen).toBe("2026-07-13T14:30");
  });
});

describe("meal entry", () => {
  it("refuses an empty description without clearing anything", async () => {
    const { result } = await renderStore();
    await act(async () => {
      await result.current.submitMeal();
    });
    expect(state(result).entryError).toBe("Describe what you ate first.");
    expect(push).not.toHaveBeenCalled();
  });

  it("shows clarification questions for a vague description and stays on the dashboard", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    act(() => result.current.setEntryText("150g grilled chicken breast and 1 cup of white rice"));
    await act(async () => {
      await result.current.submitMeal();
    });

    expect(state(result).clarifyRows).toBeNull();
    expect(state(result).draft).not.toBeNull();
    expect(push).toHaveBeenCalledWith("/meals/new");
  });

  it("never asks for clarification twice (PRD §9)", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    act(() => result.current.setEntryText("some chicken"));
    await act(async () => {
      await result.current.submitMeal();
    });
    act(() => result.current.setClarifyAnswer(0, "palm-sized"));
    expect(state(result).clarifyRows![0].answer).toBe("palm-sized");
  });

  it("builds a draft with a null id, the original text and the chosen time", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    act(() => result.current.openMeal("m1"));

    const d = state(result).draft!;
    expect(d.id).toBe("m1");
    expect(d.items).toHaveLength(3);
    expect(d.originalInput).toContain("scrambled eggs");
  });

  it("does not mutate the saved meal when the draft is edited", async () => {
    const { result } = await renderStore();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.setItem(0, { calories: "999" }));

    const saved = state(result).meals.find((m) => m.id === "m1")!;
    expect(saved.items[0].calories).toBe(180);
    expect(saved.totalCalories).toBe(370);
  });

  it("rescales an item's macros when its quantity changes", async () => {
    const { result } = await renderStore();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.changeQty(0, "4")); // 2 eggs -> 4

    const it = state(result).draft!.items[0];
    expect(it.quantity).toBe("4");
    expect(it.calories).toBe(360);
    expect(it.proteinGrams).toBe(24);
  });

  it("adds and removes items", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.setItem(0, { calories: "999" }));
    act(() => result.current.cancelMeal());

    expect(state(result).draft).toBeNull();
    expect(state(result).meals.find((m) => m.id === "m1")!.totalCalories).toBe(370);
    expect(push).toHaveBeenCalledWith("/");
  });

  it("deletes a saved meal", async () => {
    const { result } = await renderStore();
    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());

    expect(state(result).meals).toHaveLength(5);
    expect(state(result).meals.find((m) => m.id === "m1")).toBeUndefined();
    expect(state(result).draft).toBeNull();
    expect(push).toHaveBeenCalledWith("/");
  });

  it("will not delete an unsaved draft", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    expect(state(result).pd).toMatchObject({ weight: 176, heightFt: 5, heightIn: 10 });

    act(() => result.current.setUnit("metric"));
    expect(state(result).pd).toMatchObject({ weight: 79.8, heightCm: 178, heightFt: "", heightIn: "" });

    act(() => result.current.setUnit("imperial"));
    expect(state(result).pd).toMatchObject({ weight: 176, heightFt: 5, heightIn: 10 });
  });

  it("interprets a free-text goal into a structured one", async () => {
    const { result } = await renderStore();
    act(() => result.current.setProfileDraft({ goalText: "I want to lose about ten pounds" }));
    await act(async () => {
      await result.current.interpretGoalFromText();
    });

    expect(state(result).pd.fitnessGoal).toBe("lose_weight_gradually");
    expect(state(result).goalBusy).toBe(false);
    expect(state(result).goalError).toBe("");
  });

  it("refuses to interpret an empty goal", async () => {
    const { result } = await renderStore();
    await act(async () => {
      await result.current.interpretGoalFromText();
    });
    expect(state(result).goalError).toBe("Type a goal first, or pick one below.");
  });

  it("saves the profile, recomputes targets and returns to the dashboard", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    const createdAt = state(result).profile!.createdAt;
    act(() => result.current.saveProfile());

    expect(state(result).profile!.id).toBe("u1");
    expect(state(result).profile!.createdAt).toBe(createdAt);
  });
});

describe("recommendations", () => {
  it("generates a recommendation from the remaining macros", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    await act(async () => {
      await result.current.getReco();
    });
    act(() => result.current.dismissReco());

    expect(state(result).reco).toBeNull();
    expect(state(result).recoRefineCount).toBe(0);
  });

  it("'I ate this' pre-fills the entry box and logs nothing (PRD §14)", async () => {
    const { result } = await renderStore();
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
    const { result } = await renderStore();
    act(() => result.current.setRecoFeedback("FAILTEST"));
    await act(async () => {
      await result.current.refineReco();
    });

    expect(state(result).recoError).toBeTruthy();
    expect(state(result).recoBusy).toBe(false);
  });
});
