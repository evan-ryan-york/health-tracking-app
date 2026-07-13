import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  clearState,
  loadSession,
  loadState,
  saveSession,
  saveState,
  SESSION_KEY,
  STORAGE_KEY,
  STORAGE_VERSION,
} from "./storage";
import type { StorageLike, PersistedSession, PersistedState } from "./storage";
import type { Meal, UserProfile } from "./types";

/** An in-memory stand-in for localStorage, so tests never touch a real one. */
class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
}

const profile: UserProfile = {
  id: "u1",
  age: 34,
  sexForCalculation: "male",
  heightCm: 178,
  weightKg: 80,
  activityLevel: "moderately_active",
  fitnessGoal: "gain_muscle_gradually",
  dietaryPreferences: ["no shellfish"],
  measurementSystem: "imperial",
  timezone: "local",
  createdAt: "2026-07-13T00:00:00.000Z",
  updatedAt: "2026-07-13T00:00:00.000Z",
};

const meal: Meal = {
  id: "m1",
  userId: "u1",
  originalInput: "two eggs",
  mealType: "breakfast",
  consumedAt: "2026-07-13T08:15:00.000Z",
  items: [
    {
      id: "m1-i1",
      name: "scrambled eggs",
      quantity: 2,
      unit: "large eggs",
      calories: 180,
      proteinGrams: 12,
      carbohydrateGrams: 1,
      fatGrams: 14,
      confidence: "medium",
    },
  ],
  totalCalories: 180,
  totalProteinGrams: 12,
  totalCarbohydrateGrams: 1,
  totalFatGrams: 14,
  assumptions: ["Assumed 1 tsp butter"],
  createdAt: "2026-07-13T08:15:00.000Z",
  updatedAt: "2026-07-13T08:15:00.000Z",
};

const TARGETS = {
  calories: 2960,
  proteinGrams: 160,
  carbohydrateGrams: 379,
  fatGrams: 89,
};

const fullState: PersistedState = {
  profile,
  targets: TARGETS,
  meals: [meal],
  unit: "imperial",
};

let storage: FakeStorage;

beforeEach(() => {
  storage = new FakeStorage();
});

/** Write a raw string straight into storage, bypassing saveState's serializer. */
const writeRaw = (raw: string): void => storage.setItem(STORAGE_KEY, raw);

/** Read back what saveState wrote, as a plain object. */
const readRaw = (): Record<string, unknown> =>
  JSON.parse(storage.getItem(STORAGE_KEY)!) as Record<string, unknown>;

describe("round trip", () => {
  it("returns null when nothing has ever been saved", () => {
    expect(loadState(storage)).toBeNull();
  });

  it("saves and reloads the profile, meals and unit system", () => {
    saveState(fullState, storage);
    expect(loadState(storage)).toEqual(fullState);
  });

  it("saves and reloads a user who has a profile but no meals yet", () => {
    saveState({ ...fullState, meals: [] }, storage);
    expect(loadState(storage)).toEqual({ ...fullState, meals: [] });
  });

  it("persists the raw profile inputs the targets are derived from", () => {
    saveState(fullState, storage);
    const stored = readRaw().profile as UserProfile;

    expect(stored).toMatchObject({
      age: 34,
      sexForCalculation: "male",
      heightCm: 178,
      weightKg: 80,
      activityLevel: "moderately_active",
      fitnessGoal: "gain_muscle_gradually",
      dietaryPreferences: ["no shellfish"],
      measurementSystem: "imperial",
    });
  });

  it("persists the derived targets and meal totals, so the app can render without recomputing", () => {
    saveState(fullState, storage);
    const raw = readRaw();

    expect(raw.targets).toEqual(TARGETS);
    expect((raw.meals as Meal[])[0]).toMatchObject({
      totalCalories: 180,
      totalProteinGrams: 12,
      totalCarbohydrateGrams: 1,
      totalFatGrams: 14,
    });
  });

  it("stamps the payload with a version and a save time", () => {
    saveState(fullState, storage);
    const raw = readRaw();

    expect(raw.version).toBe(1);
    expect(typeof raw.updatedAt).toBe("string");
    expect(Number.isNaN(Date.parse(raw.updatedAt as string))).toBe(false);
  });

  it("clears the saved state", () => {
    saveState(fullState, storage);
    clearState(storage);
    expect(loadState(storage)).toBeNull();
  });
});

describe("self-healing derived data", () => {
  it("recomputes targets from the stored profile, so a stale saved target cannot survive", () => {
    // A payload written by an older build whose formula produced different numbers.
    writeRaw(
      JSON.stringify({
        version: 1,
        profile,
        targets: { calories: 99, proteinGrams: 1, carbohydrateGrams: 2, fatGrams: 3 },
        meals: [],
        unit: "imperial",
        updatedAt: "2026-07-13T00:00:00.000Z",
      }),
    );

    expect(loadState(storage)!.targets).toEqual(TARGETS);
  });

  it("zeroes the targets when there is no profile to derive them from", () => {
    saveState({ profile: null, targets: TARGETS, meals: [], unit: "metric" }, storage);

    expect(loadState(storage)).toEqual({
      profile: null,
      targets: { calories: 0, proteinGrams: 0, carbohydrateGrams: 0, fatGrams: 0 },
      meals: [],
      unit: "metric",
    });
  });

  it("recomputes each meal's totals from its items", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile,
        targets: TARGETS,
        meals: [{ ...meal, totalCalories: 9999, totalProteinGrams: 0 }],
        unit: "imperial",
        updatedAt: "2026-07-13T00:00:00.000Z",
      }),
    );

    const loaded = loadState(storage)!;
    expect(loaded.meals[0].totalCalories).toBe(180);
    expect(loaded.meals[0].totalProteinGrams).toBe(12);
  });
});

describe("corrupt or hostile payloads", () => {
  it("returns null for JSON that does not parse", () => {
    writeRaw("{not json");
    expect(loadState(storage)).toBeNull();
  });

  it("returns null for a payload that is not an object", () => {
    writeRaw('"a string"');
    expect(loadState(storage)).toBeNull();
    writeRaw("null");
    expect(loadState(storage)).toBeNull();
    writeRaw("[]");
    expect(loadState(storage)).toBeNull();
  });

  it("returns null for a payload written by a different schema version", () => {
    writeRaw(JSON.stringify({ version: 2, profile, targets: TARGETS, meals: [], unit: "metric" }));
    expect(loadState(storage)).toBeNull();
  });

  it("returns null when the unit system is missing or not a known system", () => {
    writeRaw(JSON.stringify({ version: 1, profile, targets: TARGETS, meals: [], unit: "stones" }));
    expect(loadState(storage)).toBeNull();
  });

  it("returns null when the profile is present but malformed", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile: { ...profile, weightKg: "eighty" },
        targets: TARGETS,
        meals: [],
        unit: "metric",
      }),
    );
    expect(loadState(storage)).toBeNull();
  });

  it("returns null when the profile carries an unknown enum value", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile: { ...profile, fitnessGoal: "get_ripped_immediately" },
        targets: TARGETS,
        meals: [],
        unit: "metric",
      }),
    );
    expect(loadState(storage)).toBeNull();
  });

  it("returns null when meals is not an array", () => {
    writeRaw(
      JSON.stringify({ version: 1, profile, targets: TARGETS, meals: {}, unit: "metric" }),
    );
    expect(loadState(storage)).toBeNull();
  });

  it("drops a malformed meal rather than throwing away the whole profile", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile,
        targets: TARGETS,
        meals: [meal, { id: "m2", nonsense: true }, { ...meal, id: "m3", items: "not-a-list" }],
        unit: "imperial",
        updatedAt: "2026-07-13T00:00:00.000Z",
      }),
    );

    const loaded = loadState(storage)!;
    expect(loaded.profile).toEqual(profile);
    expect(loaded.meals.map((m) => m.id)).toEqual(["m1"]);
  });

  it("drops a meal whose items are malformed, keeping the rest", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile,
        targets: TARGETS,
        meals: [
          { ...meal, id: "bad", items: [{ ...meal.items[0], calories: "lots" }] },
          { ...meal, id: "good" },
        ],
        unit: "imperial",
        updatedAt: "2026-07-13T00:00:00.000Z",
      }),
    );

    expect(loadState(storage)!.meals.map((m) => m.id)).toEqual(["good"]);
  });

  it("rejects non-finite numbers, which JSON.stringify writes as null", () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        profile: { ...profile, weightKg: Infinity },
        targets: TARGETS,
        meals: [],
        unit: "metric",
      }),
    );
    expect(loadState(storage)).toBeNull();
  });
});

describe("hostile environments", () => {
  it("does not throw and reports failure when the write is refused (quota, private mode)", () => {
    const refusing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("QuotaExceededError");
      },
      removeItem: () => {},
    };

    expect(() => saveState(fullState, refusing)).not.toThrow();
    expect(saveState(fullState, refusing)).toBe(false);
  });

  it("does not throw when reading is refused", () => {
    const refusing: StorageLike = {
      getItem: () => {
        throw new DOMException("SecurityError");
      },
      setItem: () => {},
      removeItem: () => {},
    };

    expect(() => loadState(refusing)).not.toThrow();
    expect(loadState(refusing)).toBeNull();
  });

  it("does not throw when clearing is refused", () => {
    const refusing: StorageLike = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {
        throw new DOMException("SecurityError");
      },
    };

    expect(() => clearState(refusing)).not.toThrow();
  });

  it("is a no-op with no storage at all, as on the server", () => {
    expect(loadState(null)).toBeNull();
    expect(saveState(fullState, null)).toBe(false);
    expect(() => clearState(null)).not.toThrow();
  });

  it("reports success on a working storage", () => {
    expect(saveState(fullState, storage)).toBe(true);
  });

  it("uses the browser's localStorage when no storage is injected", () => {
    const spy = vi.spyOn(window.localStorage.__proto__, "setItem");
    saveState(fullState);
    expect(spy).toHaveBeenCalledWith(STORAGE_KEY, expect.stringContaining('"version":1'));

    expect(loadState()).toEqual(fullState);
    clearState();
    expect(loadState()).toBeNull();
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// The session key: the volatile slice, stored separately from the durable one.
// ---------------------------------------------------------------------------

describe("session", () => {
  const session: PersistedSession = {
    entryText: "two eggs",
    entryMealType: "breakfast",
    entryWhen: "2026-07-13T08:15",
    clarifyRows: [{ text: "How were they cooked?", answer: "scrambled" }],
    draft: {
      id: null,
      originalInput: "two eggs",
      mealType: "breakfast",
      consumedAt: "2026-07-13T08:15:00.000Z",
      items: [
        {
          id: "item-1",
          name: "eggs",
          quantity: "2", // a field mid-edit holds the raw string the user typed
          unit: "large eggs",
          calories: 180,
          proteinGrams: "12",
          carbohydrateGrams: 1,
          fatGrams: 14,
          confidence: "medium",
        },
      ],
      assumptions: ["Assumed butter"],
    },
    reco: null,
    recoRefineCount: 0,
  };

  let storage: FakeStorage;

  beforeEach(() => {
    storage = new FakeStorage();
  });

  const writeRaw = (raw: string): void => storage.setItem(SESSION_KEY, raw);

  it("round-trips the entry, the clarification rows and the draft", () => {
    saveSession(session, storage);
    expect(loadSession(storage)).toEqual(session);
  });

  it("keeps a draft item's mid-edit values as the strings the user typed", () => {
    saveSession(session, storage);

    const item = loadSession(storage)!.draft!.items[0];
    expect(item.quantity).toBe("2");
    expect(item.proteinGrams).toBe("12");
  });

  it("returns null when nothing is stored", () => {
    expect(loadSession(storage)).toBeNull();
  });

  it("is written under its own key, so it cannot corrupt the meal history", () => {
    saveSession(session, storage);
    expect(SESSION_KEY).not.toBe(STORAGE_KEY);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("is all-or-nothing: a malformed draft discards the whole session", () => {
    // Half a draft is not worth reconstructing. A review screen missing some of
    // the food the user described is worse than a clean entry form.
    writeRaw(
      JSON.stringify({
        version: STORAGE_VERSION,
        ...session,
        draft: { id: null, items: "not an array" },
      }),
    );

    expect(loadSession(storage)).toBeNull();
  });

  it("discards corrupt JSON and payloads from another version", () => {
    writeRaw("}}} not json");
    expect(loadSession(storage)).toBeNull();

    writeRaw(JSON.stringify({ version: STORAGE_VERSION + 1, ...session }));
    expect(loadSession(storage)).toBeNull();
  });

  it("discards a malformed recommendation", () => {
    writeRaw(
      JSON.stringify({
        version: STORAGE_VERSION,
        ...session,
        reco: { id: "r1", title: "Bowl", estimatedNutrition: null },
      }),
    );

    expect(loadSession(storage)).toBeNull();
  });

  it("never restores transient flags, however they got in there", () => {
    // A spinner or an error banner restored from disk would describe a request
    // that is no longer running.
    writeRaw(
      JSON.stringify({
        version: STORAGE_VERSION,
        ...session,
        entryBusy: true,
        entryError: "AI is down",
      }),
    );

    const loaded = loadSession(storage) as (PersistedSession & Record<string, unknown>) | null;
    expect(loaded!.entryBusy).toBeUndefined();
    expect(loaded!.entryError).toBeUndefined();
  });

  it("reports a refused write instead of throwing", () => {
    const refusing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("QuotaExceededError");
      },
      removeItem: () => {},
    };

    expect(saveSession(session, refusing)).toBe(false);
  });

  it("does nothing on the server, where there is no storage", () => {
    expect(loadSession(null)).toBeNull();
    expect(saveSession(session, null)).toBe(false);
  });
});
