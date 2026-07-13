// Persistence behaviour of the store: what survives a refresh, what must not,
// and what happens when localStorage misbehaves.
//
// "A refresh" is modelled by mounting a *second* MacroStoreProvider — a fresh
// store instance reading the same localStorage, which is exactly what a reload
// is.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MacroStoreProvider, useMacroStore } from "./store";
import type { MacroStoreValue } from "./store";
import { MEALS_KEY, SESSION_KEY, loadMeals, loadSession, saveMeals } from "./persist";
import { createSeedState } from "./seed";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MacroStoreProvider>{children}</MacroStoreProvider>
);

async function renderStore() {
  const view = renderHook(() => useMacroStore(), { wrapper });
  await waitFor(() => expect(view.result.current.state).not.toBeNull());
  return view;
}

/** Mount a fresh store over the current localStorage — i.e. reload the page. */
const reload = renderStore;

const state = (r: { current: MacroStoreValue }) => r.current.state!;

/** Let the debounced session write land. */
const settle = async () => {
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
};

const NOW = new Date(2026, 6, 13, 14, 30); // Mon 13 Jul 2026, 2:30pm local

beforeEach(() => {
  push.mockClear();
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("first run", () => {
  it("seeds when storage is empty", async () => {
    const { result } = await renderStore();
    expect(state(result).meals).toHaveLength(6);
  });

  it("writes the seed to storage, so the demo history stops drifting with today's date", async () => {
    // Once seeded, this is the user's data. If it were re-seeded relative to
    // each new "now", yesterday's logged meals would silently follow the user
    // around the calendar.
    await renderStore();
    expect(loadMeals()).toHaveLength(6);
  });
});

describe("restoring", () => {
  it("restores stored meals instead of seeding", async () => {
    const seeded = createSeedState(NOW);
    saveMeals([seeded.meals[0]]);

    const { result } = await reload();
    expect(state(result).meals).toHaveLength(1);
    expect(state(result).meals[0].id).toBe("m1");
  });

  it("does not re-seed when the user has deleted every meal", async () => {
    // The bug this guards: treating an empty array as "no data" and cheerfully
    // handing the seed back to someone who just cleared their log.
    saveMeals([]);

    const { result } = await reload();
    expect(state(result).meals).toEqual([]);
  });

  it("keeps a logged meal across a reload", async () => {
    const first = await renderStore();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    act(() => first.result.current.saveMeal());
    expect(state(first.result).meals).toHaveLength(7);

    const { result } = await reload();
    expect(state(result).meals).toHaveLength(7);
    expect(state(result).meals[0].originalInput).toBe(
      "150g grilled chicken breast and 1 cup rice",
    );
    expect(state(result).meals[0].items.length).toBeGreaterThan(0);
    expect(state(result).meals[0].totalCalories).toBeGreaterThan(0);
  });

  it("keeps an edit across a reload", async () => {
    const first = await renderStore();
    act(() => first.result.current.openMeal("m1"));
    act(() => first.result.current.changeQty(0, "4"));
    act(() => first.result.current.saveMeal());

    const { result } = await reload();
    expect(state(result).meals.find((m) => m.id === "m1")!.totalCalories).toBe(550);
  });

  it("keeps a deletion across a reload", async () => {
    const first = await renderStore();
    act(() => first.result.current.openMeal("m1"));
    act(() => first.result.current.deleteMeal());

    const { result } = await reload();
    expect(state(result).meals).toHaveLength(5);
    expect(state(result).meals.find((m) => m.id === "m1")).toBeUndefined();
  });

  it("does not persist a cancelled edit", async () => {
    const first = await renderStore();
    act(() => first.result.current.openMeal("m1"));
    act(() => first.result.current.setItem(0, { calories: "999" }));
    act(() => first.result.current.cancelMeal());
    await settle();

    const { result } = await reload();
    expect(state(result).meals.find((m) => m.id === "m1")!.totalCalories).toBe(370);
  });
});

describe("in-progress work", () => {
  it("keeps an unsaved estimate across a reload (the /meals/new refresh case)", async () => {
    // Without this, refreshing the review screen throws away an AI estimate the
    // user has not yet had a chance to save, and bounces them to the dashboard.
    const first = await renderStore();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    await settle();

    const { result } = await reload();
    const draft = state(result).draft!;
    expect(draft).not.toBeNull();
    expect(draft.id).toBeNull();
    expect(draft.originalInput).toBe("150g grilled chicken breast and 1 cup rice");
    expect(draft.items.length).toBeGreaterThan(0);
  });

  it("writes a new estimate to storage at once, without waiting for the debounce", async () => {
    // The review screen is the most likely place to be reloaded (it is where the
    // user sits and reads), and an estimate is a whole AI call. Waiting out a
    // debounce here would leave a window in which a refresh loses it. Draft
    // *edits* stay debounced; a draft appearing or disappearing does not.
    const first = await renderStore();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });

    expect(loadSession()!.draft).not.toBeNull(); // no timers advanced
  });

  it("clears the stored draft at once when it is cancelled", async () => {
    const first = await renderStore();
    act(() => first.result.current.openMeal("m1"));
    act(() => first.result.current.cancelMeal());

    expect(loadSession()!.draft).toBeNull(); // no timers advanced
  });

  it("keeps a restored draft editable and saveable", async () => {
    const first = await renderStore();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    await settle();

    const { result } = await reload();
    act(() => result.current.setItem(0, { calories: "500" }));
    act(() => result.current.saveMeal());

    expect(state(result).meals).toHaveLength(7);
    expect(state(result).meals[0].items[0].calories).toBe(500);
    expect(state(result).draft).toBeNull();
  });

  it("keeps half-typed entry text across a reload (PRD §17)", async () => {
    const first = await renderStore();
    act(() => {
      first.result.current.setEntryText("two eggs and a coff");
      first.result.current.setEntryMealType("breakfast");
    });
    await settle();

    const { result } = await reload();
    expect(state(result).entryText).toBe("two eggs and a coff");
    expect(state(result).entryMealType).toBe("breakfast");
  });

  it("keeps unanswered clarification questions across a reload", async () => {
    const first = await renderStore();
    act(() => first.result.current.setEntryText("some chicken and rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    act(() => first.result.current.setClarifyAnswer(0, "palm-sized"));
    await settle();

    const { result } = await reload();
    expect(state(result).clarifyRows).not.toBeNull();
    expect(state(result).clarifyRows![0].answer).toBe("palm-sized");
  });

  it("keeps a recommendation across a reload", async () => {
    const first = await renderStore();
    await act(async () => {
      await first.result.current.getReco();
    });
    const title = state(first.result).reco!.title;
    await settle();

    const { result } = await reload();
    expect(state(result).reco!.title).toBe(title);
  });

  it("clears the stored entry form once the meal is saved", async () => {
    const first = await renderStore();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    act(() => first.result.current.saveMeal());
    await settle();

    const { result } = await reload();
    expect(state(result).entryText).toBe("");
    expect(state(result).draft).toBeNull();
    expect(state(result).clarifyRows).toBeNull();
  });

  it("never restores a busy flag or a stale error", async () => {
    // A spinner or an error banner rebuilt from disk describes a request that
    // is no longer in flight.
    const first = await renderStore();
    act(() => first.result.current.setEntryText("2 eggs FAILTEST"));
    await act(async () => {
      await first.result.current.submitMeal();
    });
    expect(state(first.result).entryError).toBeTruthy();
    await settle();

    const { result } = await reload();
    expect(state(result).entryText).toBe("2 eggs FAILTEST"); // the text survives...
    expect(state(result).entryError).toBe(""); // ...the error does not
    expect(state(result).entryBusy).toBe(false);
    expect(state(result).recoBusy).toBe(false);
  });

  it("debounces the session write rather than hitting storage on every keystroke", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const first = await renderStore();
    setItem.mockClear();

    act(() => {
      first.result.current.setEntryText("t");
      first.result.current.setEntryText("tw");
      first.result.current.setEntryText("two");
    });
    expect(setItem).not.toHaveBeenCalled();

    await settle();
    const sessionWrites = setItem.mock.calls.filter((c) => c[0] === SESSION_KEY);
    expect(sessionWrites).toHaveLength(1);
    expect(JSON.parse(sessionWrites[0][1]).entryText).toBe("two");
  });

  it("flushes pending work when the tab is hidden", async () => {
    // Mobile browsers kill backgrounded tabs without warning; a debounce timer
    // that never fires would lose the last few keystrokes.
    const first = await renderStore();
    act(() => first.result.current.setEntryText("two eggs"));

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    const { result } = await reload();
    expect(state(result).entryText).toBe("two eggs");
  });
});

describe("corrupt or unwritable storage", () => {
  it("boots from the seed when the stored meals are corrupt", async () => {
    localStorage.setItem(MEALS_KEY, "{{{ not json");

    const { result } = await renderStore();
    expect(state(result).meals).toHaveLength(6);
    expect(state(result).profile).not.toBeNull();
  });

  it("keeps the readable meals when one stored meal is malformed", async () => {
    const seeded = createSeedState(NOW);
    localStorage.setItem(
      MEALS_KEY,
      JSON.stringify({
        version: 1,
        meals: [seeded.meals[0], { id: "junk" }, seeded.meals[1]],
      }),
    );

    const { result } = await renderStore();
    expect(state(result).meals.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("starts with a clean entry form when the stored session is corrupt", async () => {
    saveMeals(createSeedState(NOW).meals);
    localStorage.setItem(SESSION_KEY, "{{{");

    const { result } = await renderStore();
    expect(state(result).draft).toBeNull();
    expect(state(result).entryText).toBe("");
    expect(state(result).meals).toHaveLength(6); // the meals are unharmed
  });

  it("surfaces an error but keeps working in memory when a write fails", async () => {
    // Private-mode Safari and a full quota both throw on setItem. Losing
    // persistence must not lose the meal the user just logged.
    const { result } = await renderStore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });

    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());

    expect(state(result).storageError).toBeTruthy();
    expect(state(result).meals).toHaveLength(5); // the delete still took effect
  });

  it("lets the user dismiss the storage error", async () => {
    const { result } = await renderStore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());
    expect(state(result).storageError).toBeTruthy();

    act(() => result.current.dismissStorageError());
    expect(state(result).storageError).toBe("");
  });
});

describe("server rendering", () => {
  it("still renders empty on the server even with data in storage", async () => {
    // Storage must be read after mount, never during render — otherwise the
    // server (which has no localStorage) and the client disagree and hydration
    // fails. This is the same contract as the seed.
    saveMeals(createSeedState(NOW).meals);

    function Probe() {
      const { state } = useMacroStore();
      return <span>{state === null ? "no-state" : `loaded:${state.meals.length}`}</span>;
    }

    const html = renderToStaticMarkup(
      <MacroStoreProvider>
        <Probe />
      </MacroStoreProvider>,
    );

    expect(html).toContain("no-state");
    expect(html).not.toContain("loaded");
  });
});
