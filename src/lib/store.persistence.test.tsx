// The in-progress work — a half-typed entry, an unsaved estimate, the current
// recommendation — and what the app does when the browser refuses to store it.
//
// The durable slice (profile, targets, meals, unit) is covered in store.test.tsx
// and storage.test.ts. This file is about the volatile slice, which is written
// under its own key and on its own schedule.
//
// "A refresh" is modelled by mounting a *second* MacroStoreProvider: a fresh
// store instance reading the same localStorage, which is what a reload is.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MacroStoreProvider, useMacroStore } from "./store";
import type { MacroStoreValue } from "./store";
import { createSeedState } from "./seed";
import { SESSION_KEY, loadSession, saveState } from "./storage";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

// The AI seam now calls the /api/ai routes over the network. These tests are
// about what survives a reload, not about what the model says, so they answer
// from the deterministic fixture instead. The seam itself is covered in ai.test.ts.
vi.mock("./ai", () => import("./ai.fixtures"));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MacroStoreProvider>{children}</MacroStoreProvider>
);

/** A returning user: profile and meals already in storage, as store.test.tsx does it. */
function seedStorage() {
  const { profile, targets, meals } = createSeedState(new Date());
  saveState({ profile, targets, meals, unit: profile.measurementSystem });
}

async function renderStore() {
  const view = renderHook(() => useMacroStore(), { wrapper });
  await waitFor(() => expect(view.result.current.state).not.toBeNull());
  return view;
}

async function renderSeeded() {
  seedStorage();
  return renderStore();
}

/** Mount a fresh store over the current storage — i.e. reload the page. */
const reload = renderStore;

const state = (r: { current: MacroStoreValue }) => r.current.state!;

/** Let the debounced session write land. */
const settle = async () => {
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
};

beforeEach(() => {
  push.mockClear();
  window.localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 6, 13, 14, 30)); // Mon 13 Jul 2026, 2:30pm local
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("in-progress work survives a reload", () => {
  it("keeps an unsaved estimate (the /meals/new refresh case)", async () => {
    // Without this, refreshing the review screen throws away an AI estimate the
    // user has not yet had the chance to save, and bounces them to the dashboard
    // with nothing to show for it.
    const first = await renderSeeded();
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

  it("writes a new estimate at once, without waiting out the debounce", async () => {
    // The review screen is where the user sits and reads, so it is the most
    // likely page to be reloaded — and the draft on it is a whole AI call. A
    // window in which a refresh loses it is not worth the saved write. Draft
    // *edits* stay debounced; a draft appearing or vanishing does not.
    const first = await renderSeeded();
    act(() => first.result.current.setEntryText("150g grilled chicken breast and 1 cup rice"));
    await act(async () => {
      await first.result.current.submitMeal();
    });

    expect(loadSession()!.draft).not.toBeNull(); // no timers advanced
  });

  it("clears the stored draft at once when it is cancelled", async () => {
    const first = await renderSeeded();
    act(() => first.result.current.openMeal("m1"));
    act(() => first.result.current.cancelMeal());

    expect(loadSession()!.draft).toBeNull(); // no timers advanced
  });

  it("keeps a restored draft editable and saveable", async () => {
    const first = await renderSeeded();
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

  it("keeps half-typed entry text (PRD §17)", async () => {
    const first = await renderSeeded();
    act(() => {
      first.result.current.setEntryText("two eggs and a coff");
      first.result.current.setEntryMealType("breakfast");
    });
    await settle();

    const { result } = await reload();
    expect(state(result).entryText).toBe("two eggs and a coff");
    expect(state(result).entryMealType).toBe("breakfast");
  });

  it("keeps unanswered clarification questions", async () => {
    const first = await renderSeeded();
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

  it("keeps a recommendation, rather than paying for it twice", async () => {
    const first = await renderSeeded();
    await act(async () => {
      await first.result.current.getReco();
    });
    const title = state(first.result).reco!.title;
    await settle();

    const { result } = await reload();
    expect(state(result).reco!.title).toBe(title);
  });

  it("clears the stored entry form once the meal is saved", async () => {
    const first = await renderSeeded();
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
    // A spinner or an error banner rebuilt from disk describes a request that is
    // no longer in flight.
    const first = await renderSeeded();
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

  it("does not resurrect the session of a user who has cleared their storage", async () => {
    const first = await renderSeeded();
    act(() => first.result.current.setEntryText("two eggs"));
    await settle();

    window.localStorage.clear();

    const { result } = await reload();
    expect(state(result).entryText).toBe("");
    expect(state(result).profile).toBeNull(); // a genuinely new user (PRD §16)
  });
});

describe("write scheduling", () => {
  it("debounces the session write rather than hitting storage on every keystroke", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const first = await renderSeeded();
    setItem.mockClear();

    act(() => {
      first.result.current.setEntryText("t");
      first.result.current.setEntryText("tw");
      first.result.current.setEntryText("two");
    });
    expect(setItem.mock.calls.filter((c) => c[0] === SESSION_KEY)).toHaveLength(0);

    await settle();
    const writes = setItem.mock.calls.filter((c) => c[0] === SESSION_KEY);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1]).entryText).toBe("two");
  });

  it("flushes pending work when the tab is hidden", async () => {
    // Mobile browsers discard backgrounded tabs without warning; a debounce timer
    // that never fires would take the last few keystrokes with it.
    const first = await renderSeeded();
    act(() => first.result.current.setEntryText("two eggs"));

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    const { result } = await reload();
    expect(state(result).entryText).toBe("two eggs");
  });

  it("keeps the session out of the durable payload", async () => {
    // The two keys are separate so that a corrupt half-typed sentence can never
    // cost the user their meal history.
    const first = await renderSeeded();
    act(() => first.result.current.setEntryText("two eggs"));
    await settle();

    const durable = JSON.parse(window.localStorage.getItem("macroEstimate.v1")!);
    expect(durable.entryText).toBeUndefined();
    expect(durable.draft).toBeUndefined();
  });
});

describe("corrupt or unwritable storage", () => {
  it("starts with a clean entry form when the stored session is corrupt, and keeps the meals", async () => {
    seedStorage();
    window.localStorage.setItem(SESSION_KEY, "{{{");

    const { result } = await renderStore();
    expect(state(result).draft).toBeNull();
    expect(state(result).entryText).toBe("");
    expect(state(result).meals).toHaveLength(6); // the durable key is unharmed
  });

  it("surfaces an error but keeps working in memory when a write fails", async () => {
    // Private-mode Safari and a full quota both throw on setItem. Losing
    // persistence must not lose the meal the user just logged (PRD §17).
    const { result } = await renderSeeded();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });

    act(() => result.current.openMeal("m1"));
    act(() => result.current.deleteMeal());

    expect(state(result).storageError).toBeTruthy();
    expect(state(result).meals).toHaveLength(5); // the delete still took effect
  });

  it("lets the user dismiss the storage error", async () => {
    const { result } = await renderSeeded();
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
