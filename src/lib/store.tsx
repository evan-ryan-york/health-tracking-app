"use client";

// The app's single source of truth, and the seam a real backend swaps into.
//
// State is persisted to localStorage (see storage.ts), so a refresh restores the
// user's profile, targets and meals. A user with nothing stored starts genuinely
// empty — no profile, no meals, no targets — and the dashboard shows the "set up
// your profile" empty state (PRD §16). The app never invents a person.
//
// Why an external store rather than useState:
//
//   Everything here depends on things that exist only in the browser — the saved
//   state, and "now" (which meals count as today, what the entry timestamp
//   defaults to). If hydration ran during render, a server with no localStorage
//   and a browser with one would disagree, and React would blow up. So the store
//   starts null, `getServerSnapshot` returns null, and the saved state is loaded
//   after mount. The first client render matches the server exactly; the data
//   arrives immediately after.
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
  hasProfileErrors,
  nowLocal,
  profileToDraft,
  remaining as remainingOf,
  rescaleItem,
  sumItems,
  validateProfileDraft,
  type ProfileErrors,
} from "./nutrition";
import {
  loadSession,
  loadState,
  saveSession,
  saveState,
  type PersistedSession,
  type PersistedState,
} from "./storage";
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
  /** Per-field errors, shown only after a save has been attempted. */
  profileErrors: ProfileErrors;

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

  // set when the browser refuses a write; the app carries on from memory
  storageError: string;
}

const USER_ID = "u1";

/** PRD §17 lists persistence failure among the errors the app has to own. */
const STORAGE_ERROR =
  "Couldn't save to this browser's storage. Your changes are here for now, but may not survive a refresh.";

/**
 * Long enough that a burst of typing is one write; short enough that a user who
 * closes the tab a moment after they stop typing keeps their work. The flush on
 * tab-hide covers the rest.
 */
const SESSION_DEBOUNCE_MS = 400;

const sessionOf = (s: MacroState): PersistedSession => ({
  entryText: s.entryText,
  entryMealType: s.entryMealType,
  entryWhen: s.entryWhen,
  clarifyRows: s.clarifyRows,
  draft: s.draft,
  reco: s.reco,
  recoRefineCount: s.recoRefineCount,
});

// Every update is immutable, so reference identity is enough to spot a change.
const persistentSliceChanged = (a: MacroState, b: MacroState): boolean =>
  a.profile !== b.profile || a.targets !== b.targets || a.meals !== b.meals || a.unit !== b.unit;

const SESSION_FIELDS = [
  "entryText",
  "entryMealType",
  "entryWhen",
  "clarifyRows",
  "draft",
  "reco",
  "recoRefineCount",
] as const satisfies readonly (keyof PersistedSession & keyof MacroState)[];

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

/** What a user with nothing saved sees: no profile, no meals, no targets. */
const EMPTY_STATE: PersistedState = {
  profile: null,
  targets: computeTargets(null),
  meals: [],
  unit: "imperial",
};

function createInitialState(now: Date, saved: PersistedState | null): MacroState {
  const { profile, targets, meals, unit } = saved ?? EMPTY_STATE;

  return {
    profile,
    targets,
    meals,
    unit,
    pd: profileToDraft(profile, unit),
    goalBusy: false,
    goalError: "",
    profileSaved: profile !== null,
    profileErrors: {},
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
   * Load the saved state, or start empty. Idempotent, so React's double-invoked
   * effects are harmless. Must run after mount — never during render.
   */
  init(now: Date = new Date()): void {
    if (this.state) return;

    this.state = {
      ...createInitialState(now, loadState()),
      // The in-progress work, if any. Restoring it separately is what lets a
      // refresh on the review screen keep an estimate the user has not saved yet.
      ...(loadSession() ?? {}),
    };

    this.emit();
  }

  /**
   * Every mutation funnels through here, which makes this the one place that has
   * to write to storage. The two slices are compared separately because they are
   * written on different schedules — see below.
   */
  private set(patch: Partial<MacroState>): void {
    if (!this.state) return;

    const before = this.state;
    this.state = { ...before, ...patch };

    // The durable slice changes only on a save, a delete or a profile edit:
    // discrete, rare, written at once.
    if (persistentSliceChanged(before, this.state)) this.persist(this.state);

    // The session slice changes on every keystroke, so it is debounced — except
    // when a draft appears or vanishes. That is a discrete event, and the one
    // users are most likely to reload on top of: an estimate is a whole AI call,
    // and the review screen is where they sit and read it. Waiting out a debounce
    // there would leave a window in which a refresh loses it.
    if (draftAppearedOrVanished(before, this.state)) this.flushSession();
    else if (sessionChanged(before, this.state)) this.queueSession();

    this.emit();
  }

  /**
   * A refused write (quota, private mode) is not fatal — the app keeps working
   * from memory — but the user has to be told, or they will trust a refresh that
   * is about to lose their meal (PRD §17).
   */
  private persist(s: MacroState): void {
    const ok = saveState({ profile: s.profile, targets: s.targets, meals: s.meals, unit: s.unit });
    if (!ok && this.state) this.state = { ...this.state, storageError: STORAGE_ERROR };
  }

  private sessionTimer: ReturnType<typeof setTimeout> | null = null;

  private queueSession(): void {
    if (this.sessionTimer !== null) clearTimeout(this.sessionTimer);
    this.sessionTimer = setTimeout(this.flushSession, SESSION_DEBOUNCE_MS);
  }

  /**
   * Write any pending session state now. The provider also calls this when the
   * tab is hidden: mobile browsers discard backgrounded tabs without warning, and
   * a debounce timer that never fires would take the last few keystrokes with it.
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

  /**
   * Errors appear on the first failed save, not while the user is still filling
   * the form in — but once they are showing, they track every edit, so a field
   * stops complaining the moment it is corrected.
   */
  private revalidate(pd: ProfileDraft, unit: MeasurementSystem, showing: boolean): ProfileErrors {
    return showing ? validateProfileDraft(pd, unit) : {};
  }

  setProfileDraft = (patch: Partial<ProfileDraft>): void =>
    this.update((s) => {
      const pd = { ...s.pd, ...patch };
      return {
        pd,
        profileErrors: this.revalidate(pd, s.unit, hasProfileErrors(s.profileErrors)),
      };
    });

  setUnit = (unit: MeasurementSystem): void =>
    this.update((s) => {
      if (s.unit === unit) return {};
      const pd = convertDraftUnits(s.pd, s.unit, unit);
      return {
        unit,
        pd,
        // The bounds describe the same person, but the message must be in the
        // units on screen — so re-run the check against the new system.
        profileErrors: this.revalidate(pd, unit, hasProfileErrors(s.profileErrors)),
      };
    });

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
    const s0 = this.state;
    if (!s0) return;

    // Guard the formula's inputs. Mifflin-St Jeor will happily take a blank form
    // as a 0 kg person and hand back a floor-clamped target that looks entirely
    // legitimate on the dashboard, so nothing may reach it unvalidated.
    const errors = validateProfileDraft(s0.pd, s0.unit);
    if (hasProfileErrors(errors)) {
      this.set({ profileErrors: errors });
      return;
    }

    this.update((s) => {
      const { weightKg, heightCm } = draftToMetric(s.pd, s.unit);
      const now = new Date().toISOString();

      const profile: UserProfile = {
        id: s.profile?.id ?? USER_ID,
        age: Number(s.pd.age),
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

      return {
        profile,
        targets: computeTargets(profile),
        profileSaved: true,
        profileErrors: {},
      };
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

/** What components see: the current state (null until seeded) plus every action. */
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

  // Seed after mount — never during render. See the note at the top of the file.
  useEffect(() => {
    store.init();
  }, [store]);

  // A backgrounded tab can be killed without further notice, so write any
  // debounced work before it goes away. `pagehide` is the signal that actually
  // fires on mobile Safari, where `beforeunload` often does not.
  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === "hidden") store.flushSession();
    };

    window.addEventListener("pagehide", store.flushSession);
    document.addEventListener("visibilitychange", flushIfHidden);
    return () => {
      window.removeEventListener("pagehide", store.flushSession);
      document.removeEventListener("visibilitychange", flushIfHidden);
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
