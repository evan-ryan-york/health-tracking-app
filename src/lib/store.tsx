"use client";

// The app's single source of truth, and the seam a real backend swaps into.
//
// State is persisted to localStorage — see persist.ts for what is stored and
// how it is validated on the way back in. There is no server; localStorage is
// the whole backend.
//
// Why an external store rather than useState:
//
//   Everything here depends on "now" — which meals count as today, what the
//   entry timestamp defaults to. If the seed were built during render, a server
//   in UTC and a browser in another timezone could disagree about what "today"
//   is, and hydration would fail. So the store starts empty, `getServerSnapshot`
//   returns null, and state is installed after mount. The first client render
//   matches the server exactly; the data arrives immediately after.
//
//   Loading from storage has the same constraint and the same answer: it happens
//   in `init()`, from an effect. Nothing in this file may read localStorage
//   during render.
//
//   It also means async actions can read the freshest state directly via
//   getState() instead of closing over a possibly-stale render snapshot.
//
// Consumers render a skeleton while `state` is null — the same shape a real
// async load will take.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { AI_ERRORS, checkClarification, estimateMeal, interpretGoal, recommendMeal } from "./ai";
import {
  computeTargets,
  consumedOn,
  convertDraftUnits,
  draftToMetric,
  nowLocal,
  profileToDraft,
  remaining as remainingOf,
  rescaleItem,
  sumItems,
} from "./nutrition";
import { loadMeals, loadSession, saveMeals, saveSession, type PersistedSession } from "./persist";
import { createSeedState } from "./seed";
import type {
  ClarifyRow,
  DraftFoodItem,
  FoodItem,
  MealDraft,
  MealRecommendation,
  MealType,
  Meal,
  MeasurementSystem,
  NutritionTargets,
  ProfileDraft,
  TimeOfDay,
  UserProfile,
} from "./types";

export interface MacroState {
  profile: UserProfile | null;
  targets: NutritionTargets;
  meals: Meal[];
  unit: MeasurementSystem;

  // profile form draft (separate from the saved profile)
  pd: ProfileDraft;
  goalBusy: boolean;
  goalError: string;
  profileSaved: boolean;

  // meal entry
  entryText: string;
  entryMealType: MealType;
  entryWhen: string; // datetime-local string
  entryBusy: boolean;
  entryError: string;
  clarifyRows: ClarifyRow[] | null;

  // meal review
  draft: MealDraft | null;

  // recommendation
  reco: MealRecommendation | null;
  recoBusy: boolean;
  recoError: string;
  recoFeedback: string;
  recoRefineCount: number;

  // set when a write to localStorage fails; the app keeps working from memory
  storageError: string;
}

const USER_ID = "u1";

/** PRD §17 lists persistence failure as an error state the app has to own. */
const STORAGE_ERROR =
  "Couldn't save to this browser's storage. Your changes are here for now, but may not survive a refresh.";

/**
 * Long enough that a burst of typing is one write, short enough that a user who
 * closes the tab a moment after they stop typing keeps their work. The
 * visibility flush (see the provider) covers the rest.
 */
const SESSION_DEBOUNCE_MS = 400;

/** The fields of the session slice — the in-progress work that survives a reload. */
const SESSION_FIELDS = [
  "entryText",
  "entryMealType",
  "entryWhen",
  "clarifyRows",
  "draft",
  "reco",
  "recoRefineCount",
] as const satisfies readonly (keyof PersistedSession)[];

const sessionOf = (s: MacroState): PersistedSession => ({
  entryText: s.entryText,
  entryMealType: s.entryMealType,
  entryWhen: s.entryWhen,
  clarifyRows: s.clarifyRows,
  draft: s.draft,
  reco: s.reco,
  recoRefineCount: s.recoRefineCount,
});

// Every update is immutable, so identity is enough to spot a change.
const sessionChanged = (a: MacroState, b: MacroState): boolean =>
  SESSION_FIELDS.some((k) => a[k] !== b[k]);

/** A draft being created or discarded — as opposed to edited keystroke by keystroke. */
const draftAppearedOrVanished = (a: MacroState, b: MacroState): boolean =>
  (a.draft === null) !== (b.draft === null);

const newId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;

const timeOfDay = (hour: number): TimeOfDay =>
  hour < 11 ? "morning" : hour < 15 ? "midday" : hour < 18 ? "afternoon" : "evening";

const errorMessage = (e: unknown): string =>
  e instanceof Error ? e.message : AI_ERRORS.unreadable;

/** Coerce a draft item's in-progress input strings back into a saveable FoodItem. */
const toFoodItem = (it: DraftFoodItem): FoodItem => ({
  ...it,
  quantity: Number(it.quantity) || 0,
  calories: Number(it.calories) || 0,
  proteinGrams: Number(it.proteinGrams) || 0,
  carbohydrateGrams: Number(it.carbohydrateGrams) || 0,
  fatGrams: Number(it.fatGrams) || 0,
});

function createInitialState(now: Date): MacroState {
  const { profile, targets, meals } = createSeedState(now);
  const unit = profile.measurementSystem;

  return {
    profile,
    targets,
    meals,
    unit,
    pd: profileToDraft(profile, unit),
    goalBusy: false,
    goalError: "",
    profileSaved: true,
    entryText: "",
    entryMealType: "unspecified",
    entryWhen: nowLocal(),
    entryBusy: false,
    entryError: "",
    clarifyRows: null,
    draft: null,
    reco: null,
    recoBusy: false,
    recoError: "",
    recoFeedback: "",
    recoRefineCount: 0,
    storageError: "",
  };
}

/**
 * The store. Plain TypeScript — no React — so the whole thing stays unit-testable
 * and so async actions always see current state rather than a render snapshot.
 */
export class MacroStore {
  private state: MacroState | null = null;
  private listeners = new Set<() => void>();

  private navigate: (path: string) => void = () => {};

  /**
   * Inject the router. Actions navigate through this rather than importing a
   * router directly, which keeps the store free of React and framework imports.
   */
  setNavigate = (fn: (path: string) => void): void => {
    this.navigate = fn;
  };

  // ----- external-store plumbing -------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): MacroState | null => this.state;

  /** Null on the server, so the first client render matches the server HTML exactly. */
  getServerSnapshot = (): MacroState | null => null;

  private emit(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Restore from storage, falling back to the seed on a first run. Idempotent,
   * so React's double-invoked effects are harmless.
   *
   * Called from an effect, never during render — this is the only place the app
   * reads localStorage, and reading it during render would reintroduce the
   * hydration mismatch the null server snapshot exists to prevent.
   */
  init(now: Date = new Date()): void {
    if (this.state) return;

    const seeded = createInitialState(now);
    const meals = loadMeals();
    const session = loadSession();

    // `null` means "nothing stored" — a first run. An empty array means the user
    // deleted every meal, and must NOT be re-seeded with the demo data they just
    // cleared. The two are not interchangeable.
    this.state = {
      ...seeded,
      ...(meals ? { meals } : {}),
      ...(session ?? {}),
    };

    // Freeze the seed on first run. Its history is built relative to "now", so
    // leaving it unwritten would let yesterday's meals follow the user around
    // the calendar on every reload.
    if (!meals && !saveMeals(this.state.meals)) {
      this.state = { ...this.state, storageError: STORAGE_ERROR };
    }

    this.emit();
  }

  private set(patch: Partial<MacroState>): void {
    const prev = this.state;
    if (!prev) return;

    let next: MacroState = { ...prev, ...patch };

    // Meals change only on a save or a delete — discrete and rare, so they are
    // written immediately. A failed write must not roll back the change: the
    // user's edit still stands in memory, they just get told it may not last.
    if (next.meals !== prev.meals && !saveMeals(next.meals)) {
      next = { ...next, storageError: STORAGE_ERROR };
    }

    this.state = next;

    // The session slice changes on every keystroke, so it is debounced — except
    // when a draft appears or disappears. That is a discrete event, and the one
    // the user is most likely to reload on top of: an estimate is a whole AI
    // call, and the review screen is where they sit and read. Waiting out a
    // debounce there would leave a window in which a refresh loses it.
    if (draftAppearedOrVanished(prev, next)) this.flushSession();
    else if (sessionChanged(prev, next)) this.queueSession();

    this.emit();
  }

  // ----- persistence --------------------------------------------------------

  private sessionTimer: ReturnType<typeof setTimeout> | null = null;

  private queueSession(): void {
    if (this.sessionTimer !== null) clearTimeout(this.sessionTimer);
    this.sessionTimer = setTimeout(this.flushSession, SESSION_DEBOUNCE_MS);
  }

  /**
   * Write any pending session state now. The provider calls this when the tab is
   * hidden — mobile browsers discard backgrounded tabs without warning, and a
   * debounce timer that never fires would take the last few keystrokes with it.
   */
  flushSession = (): void => {
    if (this.sessionTimer !== null) {
      clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
    }

    const s = this.state;
    if (!s) return;

    if (!saveSession(sessionOf(s)) && !s.storageError) {
      this.set({ storageError: STORAGE_ERROR });
    }
  };

  dismissStorageError = (): void => this.set({ storageError: "" });

  private update(fn: (s: MacroState) => Partial<MacroState>): void {
    if (!this.state) return;
    this.set(fn(this.state));
  }

  private patchDraft(fn: (d: MealDraft) => MealDraft): void {
    const d = this.state?.draft;
    if (!d) return;
    this.set({ draft: fn(d) });
  }

  // ----- meal entry ---------------------------------------------------------

  setEntryText = (v: string): void => this.set({ entryText: v });
  setEntryMealType = (v: MealType): void => this.set({ entryMealType: v });
  setEntryWhen = (v: string): void => this.set({ entryWhen: v });

  setClarifyAnswer = (index: number, answer: string): void =>
    this.update((s) => ({
      clarifyRows: s.clarifyRows?.map((r, i) => (i === index ? { ...r, answer } : r)) ?? null,
    }));

  /** Shared tail of every estimate path: call the AI, build a draft, navigate. */
  private runEstimate = async (answers: string): Promise<void> => {
    const s = this.state;
    if (!s) return;

    this.set({ entryBusy: true, entryError: "" });
    try {
      const result = await estimateMeal({
        text: s.entryText.trim(),
        clarificationAnswers: answers,
        selectedMealType: s.entryMealType,
      });

      this.set({
        entryBusy: false,
        clarifyRows: null,
        draft: {
          id: null,
          originalInput: s.entryText.trim(),
          mealType: result.mealType,
          consumedAt: new Date(s.entryWhen).toISOString(),
          items: result.items,
          assumptions: result.assumptions,
        },
      });
      this.navigate("/meals/new");
    } catch (e) {
      // Never clear entryText here (PRD §17) — the user must be able to retry.
      this.set({ entryBusy: false, entryError: errorMessage(e) });
    }
  };

  submitMeal = async (): Promise<void> => {
    const s = this.state;
    if (!s) return;

    const text = s.entryText.trim();
    if (!text) {
      this.set({ entryError: AI_ERRORS.emptyMeal });
      return;
    }

    this.set({ entryBusy: true, entryError: "", clarifyRows: null });
    try {
      const { needsClarification, questions } = await checkClarification(text);

      if (needsClarification && questions.length) {
        this.set({
          entryBusy: false,
          clarifyRows: questions.slice(0, 3).map((q) => ({ text: q, answer: "" })),
        });
        return;
      }

      await this.runEstimate("");
    } catch (e) {
      this.set({ entryBusy: false, entryError: errorMessage(e) });
    }
  };

  skipClarify = async (): Promise<void> => {
    await this.runEstimate("");
  };

  estimateWithAnswers = async (): Promise<void> => {
    const rows = this.state?.clarifyRows ?? [];
    const answers = rows
      .filter((r) => r.answer.trim())
      .map((r) => `Q: ${r.text} A: ${r.answer.trim()}`)
      .join("\n");
    await this.runEstimate(answers);
  };

  // ----- meal review / edit -------------------------------------------------

  openMeal = (id: string): void =>
    this.update((s) => {
      const m = s.meals.find((x) => x.id === id);
      if (!m) return {};
      return {
        draft: {
          id: m.id,
          originalInput: m.originalInput,
          mealType: m.mealType,
          consumedAt: m.consumedAt,
          // Copy the items — editing the draft must not touch the saved meal.
          items: m.items.map((it) => ({ ...it })),
          assumptions: [...m.assumptions],
        },
      };
    });

  updateDraft = (patch: Partial<MealDraft>): void =>
    this.patchDraft((d) => ({ ...d, ...patch }));

  setItem = (index: number, patch: Partial<DraftFoodItem>): void =>
    this.patchDraft((d) => ({
      ...d,
      items: d.items.map((it, i) => (i === index ? { ...it, ...patch } : it)),
    }));

  changeQty = (index: number, rawQuantity: string): void =>
    this.patchDraft((d) => ({
      ...d,
      items: d.items.map((it, i) => (i === index ? rescaleItem(it, rawQuantity) : it)),
    }));

  addItem = (): void =>
    this.patchDraft((d) => ({
      ...d,
      items: [
        ...d.items,
        {
          id: newId("item"),
          name: "",
          quantity: 1,
          unit: "serving",
          calories: 0,
          proteinGrams: 0,
          carbohydrateGrams: 0,
          fatGrams: 0,
          confidence: "medium",
        },
      ],
    }));

  removeItem = (index: number): void =>
    this.patchDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== index) }));

  saveMeal = (): void => {
    const d = this.state?.draft;
    if (!d) return;

    this.update((s) => {
      const items = d.items.map(toFoodItem);
      const t = sumItems(items);
      const now = new Date().toISOString();

      const base = {
        userId: USER_ID,
        originalInput: d.originalInput,
        mealType: d.mealType,
        consumedAt: d.consumedAt,
        items,
        totalCalories: t.calories,
        totalProteinGrams: t.protein,
        totalCarbohydrateGrams: t.carbs,
        totalFatGrams: t.fat,
        assumptions: d.assumptions,
        updatedAt: now,
      };

      const meals: Meal[] = d.id
        ? s.meals.map((m) => (m.id === d.id ? { ...m, ...base } : m))
        : [{ id: newId("meal"), createdAt: now, ...base }, ...s.meals];

      return {
        meals,
        draft: null,
        entryText: "",
        entryMealType: "unspecified",
        entryWhen: nowLocal(),
        entryError: "",
        clarifyRows: null,
      };
    });

    this.navigate("/");
  };

  cancelMeal = (): void => {
    this.set({ draft: null });
    this.navigate("/");
  };

  deleteMeal = (): void => {
    const d = this.state?.draft;
    if (!d?.id) return; // an unsaved draft has nothing to delete

    this.update((s) => ({ meals: s.meals.filter((m) => m.id !== d.id), draft: null }));
    this.navigate("/");
  };

  // ----- profile ------------------------------------------------------------

  setProfileDraft = (patch: Partial<ProfileDraft>): void =>
    this.update((s) => ({ pd: { ...s.pd, ...patch } }));

  setUnit = (unit: MeasurementSystem): void =>
    this.update((s) =>
      s.unit === unit ? {} : { unit, pd: convertDraftUnits(s.pd, s.unit, unit) },
    );

  interpretGoalFromText = async (): Promise<void> => {
    const s = this.state;
    if (!s) return;

    const text = s.pd.goalText.trim();
    if (!text) {
      this.set({ goalError: AI_ERRORS.emptyGoal });
      return;
    }

    this.set({ goalBusy: true, goalError: "" });
    try {
      const goal = await interpretGoal(text);
      this.update((st) => ({ pd: { ...st.pd, fitnessGoal: goal }, goalBusy: false }));
    } catch (e) {
      this.set({ goalBusy: false, goalError: errorMessage(e) });
    }
  };

  saveProfile = (): void => {
    this.update((s) => {
      const { weightKg, heightCm } = draftToMetric(s.pd, s.unit);
      const now = new Date().toISOString();

      const profile: UserProfile = {
        id: s.profile?.id ?? USER_ID,
        age: Number(s.pd.age) || 30,
        sexForCalculation: s.pd.sex,
        heightCm,
        weightKg,
        activityLevel: s.pd.activityLevel,
        fitnessGoal: s.pd.fitnessGoal,
        dietaryPreferences: s.pd.diet
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        measurementSystem: s.unit,
        timezone: "local",
        createdAt: s.profile?.createdAt ?? now,
        updatedAt: now,
      };

      return { profile, targets: computeTargets(profile), profileSaved: true };
    });

    this.navigate("/");
  };

  // ----- recommendations ----------------------------------------------------

  setRecoFeedback = (v: string): void => this.set({ recoFeedback: v });

  private doReco = async (feedback: string): Promise<void> => {
    const s = this.state;
    if (!s) return;

    this.set({ recoBusy: true, recoError: "" });
    try {
      const reco = await recommendMeal({
        remaining: remainingOf(s.targets, consumedOn(s.meals, new Date())),
        dietaryPreferences: s.profile?.dietaryPreferences ?? [],
        timeOfDay: timeOfDay(new Date().getHours()),
        previous: s.reco,
        feedback: feedback || undefined,
      });

      this.update((st) => ({
        recoBusy: false,
        reco,
        recoFeedback: "",
        recoRefineCount: feedback ? st.recoRefineCount + 1 : 0,
      }));
    } catch (e) {
      this.set({ recoBusy: false, recoError: errorMessage(e) });
    }
  };

  getReco = async (): Promise<void> => {
    await this.doReco("");
  };

  refineReco = async (): Promise<void> => {
    const feedback = this.state?.recoFeedback.trim();
    if (!feedback) return;
    await this.doReco(feedback);
  };

  dismissReco = (): void =>
    this.set({ reco: null, recoRefineCount: 0, recoFeedback: "", recoError: "" });

  /**
   * "I ate this" does NOT log the meal (PRD §14). It pre-fills the entry box so the
   * user runs a normal estimate over something they actually ate.
   */
  logReco = (): void => {
    const reco = this.state?.reco;
    if (!reco) return;

    const parts = reco.ingredients.length ? reco.ingredients.join(", ") : reco.title;
    this.set({
      entryText: `${reco.title} — ${parts}`,
      entryMealType: "unspecified",
      reco: null,
      recoRefineCount: 0,
      recoFeedback: "",
    });
    this.navigate("/");
  };
}

/** What components see: the current state (null until loaded) plus every action. */
export type MacroStoreValue = { state: MacroState | null } & Omit<
  MacroStore,
  "subscribe" | "getSnapshot" | "getServerSnapshot" | "init" | "setNavigate" | "flushSession"
>;

const StoreContext = createContext<MacroStoreValue | null>(null);

export function MacroStoreProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [store] = useState(() => new MacroStore());

  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  // Actions navigate through the store, so inject the router into it. Wiring this
  // in an effect (not during render) keeps render pure.
  const navigate = useCallback((path: string) => router.push(path), [router]);
  useEffect(() => {
    store.setNavigate(navigate);
  }, [store, navigate]);

  // Load after mount — never during render. See the note at the top of the file.
  useEffect(() => {
    store.init();
  }, [store]);

  // A backgrounded tab can be killed without further notice, so write any
  // debounced work before it goes away. `pagehide` is the reliable signal on
  // mobile Safari, where `beforeunload` often never fires.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") store.flushSession();
    };

    window.addEventListener("pagehide", store.flushSession);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", store.flushSession);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [store]);

  // Actions are bound instance methods, so they are stable for the store's lifetime.
  const value = useMemo<MacroStoreValue>(
    () => ({
      state,
      setEntryText: store.setEntryText,
      setEntryMealType: store.setEntryMealType,
      setEntryWhen: store.setEntryWhen,
      setClarifyAnswer: store.setClarifyAnswer,
      submitMeal: store.submitMeal,
      skipClarify: store.skipClarify,
      estimateWithAnswers: store.estimateWithAnswers,
      openMeal: store.openMeal,
      updateDraft: store.updateDraft,
      setItem: store.setItem,
      changeQty: store.changeQty,
      addItem: store.addItem,
      removeItem: store.removeItem,
      saveMeal: store.saveMeal,
      cancelMeal: store.cancelMeal,
      deleteMeal: store.deleteMeal,
      setProfileDraft: store.setProfileDraft,
      setUnit: store.setUnit,
      interpretGoalFromText: store.interpretGoalFromText,
      saveProfile: store.saveProfile,
      setRecoFeedback: store.setRecoFeedback,
      getReco: store.getReco,
      refineReco: store.refineReco,
      dismissReco: store.dismissReco,
      logReco: store.logReco,
      dismissStorageError: store.dismissStorageError,
    }),
    [state, store],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useMacroStore(): MacroStoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useMacroStore must be used inside a MacroStoreProvider");
  return ctx;
}
