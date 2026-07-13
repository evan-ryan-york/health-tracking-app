# Storage plan — dashboard/meal data in `localStorage`

Reverses PLAN §13.1 ("no persistence") for the **main app page only**. Profile
persistence is being done by another agent in a parallel worktree; §6 below is
the contract between us.

There is no Supabase and no network. `localStorage` is the whole backend.

---

## 1. What has to survive a refresh

Everything on the dashboard that isn't derived:

| State (in `MacroState`) | Why it persists |
| --- | --- |
| `meals` | The logged entries: `originalInput` (what the user said they ate), `mealType`, `consumedAt`, `items[]` (the calculated per-food values), the four `total*` fields, `assumptions`. This is the actual user data. |
| `draft` | An AI estimate that has been produced but not yet saved. Today a refresh on `/meals/new` bounces to `/` (see the comment in `src/app/meals/new/page.tsx`) and the estimate is gone. That is real data loss. |
| `entryText`, `entryMealType`, `entryWhen`, `clarifyRows` | Half-typed entry and unanswered clarification questions. PRD §17: *"Do not erase entered text after an error."* A refresh should be no more destructive than an error. |
| `reco`, `recoRefineCount` | A recommendation costs an AI call; don't throw it away on refresh. |

**Not persisted** — derived or transient: `targets` (recomputed from profile),
`consumed`/`remaining` (computed from `meals` per render), `entryBusy`,
`recoBusy`, `*Error` (an in-flight request does not survive a reload; a stale
error banner after refresh is worse than none), `profileSaved`.

**Not mine** — `profile`, `unit`, `pd`. See §6.

---

## 2. Storage keys

The prototype used one blob under `macroEstimate.v1`. Split it instead:

| Key | Owner | Payload |
| --- | --- | --- |
| `macroEstimate.v1.meals` | this branch | `{ version: 1, meals: Meal[] }` |
| `macroEstimate.v1.session` | this branch | `{ version: 1, entryText, entryMealType, entryWhen, clarifyRows, draft, reco, recoRefineCount }` |
| `macroEstimate.v1.profile` | profile agent | their business |

Three reasons for separate keys rather than one record:

1. Two agents on two worktrees write to two different keys — no merge conflict
   in the serialization code, and no chance of one branch's writer clobbering
   the other's field on save.
2. Blast radius. Corrupt session JSON drops the in-progress draft; it must not
   take the meal history down with it.
3. Different write cadences (§4). Meals write on a discrete save; session state
   writes on every keystroke and needs debouncing. Different keys, different
   policies.

Durable data (`meals`) and volatile data (`session`) are separated deliberately
— it's the same reason you don't keep the scratch pad in the filing cabinet.

---

## 3. New files

### `src/lib/storage.ts` — the browser primitive, no domain knowledge

```ts
export function readRecord<T>(key: string, parse: (raw: unknown) => T | null): T | null
export function writeRecord(key: string, value: unknown): boolean  // false on failure
export function clearRecord(key: string): void
```

Responsibilities:

- **SSR guard.** `typeof window === "undefined"` → read returns `null`, write is
  a no-op. Nothing in this module may be called during render (see §5).
- **Never throw.** Private-mode Safari throws on `setItem`; quota-exceeded
  throws; a hand-edited value throws in `JSON.parse`. All caught. A write
  failure returns `false`, which the store turns into the user-visible error
  state PRD §17 asks for.
- **Validate on read.** Anything in `localStorage` is untrusted input — it may
  be from an older build, another tab, or a user with devtools open. The `parse`
  callback returns `null` for anything it doesn't recognize, and `readRecord`
  treats `null` as "nothing stored."

Failure is reported through return values, not a global error callback (which an
earlier draft of this plan proposed). A read that fails is indistinguishable from
an empty one — the app boots clean either way, and there is nothing the user
could do about unreadable bytes. Only *write* failure is worth telling them
about, because it means the work they are doing right now may not last.

### `src/lib/persist.ts` — the domain layer (schemas + the two keys)

```ts
export function loadMeals(): Meal[] | null      // null = nothing valid stored
export function saveMeals(meals: Meal[]): void
export function loadSession(): PersistedSession | null
export function saveSession(s: PersistedSession): void
export function clearSession(): void
```

Validation rules:

- `loadMeals` validates each meal independently and **drops** the invalid ones,
  keeping the rest. Losing one bad row beats discarding a month of history.
  Every meal must have a string `id`, a parseable `consumedAt`, and an `items`
  array; the four `total*` fields are **recomputed with `sumItems()` on load**
  rather than trusted, so a hand-edited file can't desync the totals from the
  items.
- `loadSession` is all-or-nothing — a partially valid in-progress draft is not
  worth reconstructing. Anything off → return `null`, start clean.
- `version` mismatch → return `null` today (drop and reseed). The field exists
  so that a future shape change has somewhere to branch; do not write a
  migration engine now, but do write the version.

---

## 4. Wiring into `MacroStore` (`src/lib/store.tsx`)

**`init(now)` — seed vs. restore.** Today it always installs the seed. New rule:

```
const stored = loadMeals();
const state = stored
  ? { ...blank(now), meals: stored, ...(loadSession() ?? {}) }   // returning user
  : createInitialState(now);                                     // first run: seed, then saveMeals()
```

- First run seeds *and immediately persists*, so the demo history stops moving
  relative to "today" the moment the user first opens the app. That's correct:
  once persisted it's their data, not a rolling fixture.
- An empty-but-present `meals: []` (user deleted everything) must restore as
  `[]`, **not** re-seed. `loadMeals()` returning `[]` vs `null` is the whole
  distinction — don't collapse them with `?.length`.
- Still called from the existing mount effect, so `getServerSnapshot()` stays
  `null` and the hydration contract in the file's header comment is untouched.

**Writes.** Centralize in `set()` — no persistence calls sprinkled through the
actions:

```
private set(patch) {
  const prev = this.state; ...
  if (next.meals !== prev.meals) saveMeals(next.meals);          // immediate
  if (sessionSliceChanged(prev, next)) this.queueSession(next);  // debounced ~400ms
  this.emit();
}
```

- Meals change only on `saveMeal` / `deleteMeal` — discrete, low-frequency,
  write immediately. Reference comparison is enough because every update is
  immutable.
- The session slice changes on every keystroke in the entry box and every macro
  field in the editor. Debounce ~400ms via `setTimeout`, and flush on
  `visibilitychange` → `hidden` (`pagehide` is the reliable mobile signal) so a
  tab closed mid-typing doesn't lose the last keystrokes.
- **One exception, added during implementation:** a draft *appearing or
  vanishing* skips the debounce and writes immediately. The review screen is the
  most likely page to be reloaded — it's where the user sits and reads — and the
  draft on it is a whole AI call. A 400ms window in which a refresh loses that
  estimate is not worth the saved write. Draft *edits* stay debounced.
- `saveMeal()` already clears the entry fields and the draft; the same `set()`
  call therefore writes the new meal and empties the session record. No extra
  code.
- On a persistence failure, set a new `storageError: string` on `MacroState`
  and render a dismissible banner on the dashboard. The app keeps working from
  memory — a failed write must never block a save.

---

## 5. Rules that must not be broken

1. **No `localStorage` access during render or in `getServerSnapshot()`.** It is
   read exactly once, in `init()`, from the mount effect. Reading it during
   render reintroduces the hydration mismatch the store was built to avoid.
2. **`init()` stays idempotent** (`if (this.state) return`) — React's
   double-invoked effects in StrictMode must not double-seed or double-write.
3. **Nothing in `src/lib/` outside `storage.ts` touches `window`.** Keeps
   `nutrition.ts` / `reports.ts` / `seed.ts` pure and unit-testable.

---

## 6. Contract with the profile agent

I do not touch `profile`, `unit`, `pd`, `saveProfile`, or `setUnit`. They do not
touch `meals`, `draft`, or the entry fields.

The two conflict points, and how they're handled:

- **`store.tsx` `init()`** — both branches must edit it. My version restores
  meals + session and falls back to the seed; theirs restores the profile.
  Whoever merges second folds the other's load call into the same function.
  Keeping the loaders as separate top-level functions (`loadMeals()`,
  `loadProfile()`) makes that a two-line merge instead of a rewrite.
- **`storage.ts`** — I'm creating it as a generic, domain-free primitive
  precisely so they can import it for `macroEstimate.v1.profile` without
  changing it. If they've already written an equivalent, I adopt theirs and
  delete mine.

One coupling to flag: `targets` is derived from `profile`. If a restored profile
differs from the seed profile, `targets` must be recomputed via
`computeTargets()` at load, not persisted. That's their call to make, but the
dashboard's progress bars read it, so it needs to happen in `init()` before the
first `emit()`.

---

## 7. Tests

Extend `src/lib/store.test.tsx` (jsdom already provides `localStorage`; add a
`localStorage.clear()` to `beforeEach`):

- First run with empty storage seeds, and writes the seed to
  `macroEstimate.v1.meals`.
- A store constructed over pre-populated storage restores those meals and does
  **not** seed.
- Stored `meals: []` stays empty — no reseed.
- `saveMeal` → new store instance → the meal is still there (the actual
  refresh-survives assertion).
- `deleteMeal` → new store instance → it's gone.
- Corrupt JSON, and a valid array with one malformed meal: the app boots, and in
  the second case the good meals survive.
- Totals are recomputed on load: store a meal whose `totalCalories` disagrees
  with its items; assert the loaded meal's total matches `sumItems()`.
- A draft survives a reload (simulating the `/meals/new` refresh case).
- `writeRecord` failing (stub `setItem` to throw) sets `storageError` and leaves
  the in-memory state correct.
- `getServerSnapshot()` still returns `null` and `renderToStaticMarkup` still
  produces the skeleton, **with storage populated** — the existing hydration
  test, re-run against a non-empty store.

New unit test `src/lib/persist.test.ts` for the validators in isolation.

E2E (`e2e/acceptance.spec.ts`): log a meal → reload → it's still on the
dashboard and the calorie ring still counts it.

---

## 8. Order of work

1. `storage.ts` + `persist.ts` with validators, and `persist.test.ts`.
2. `init()` — restore-or-seed, plus the store tests for it.
3. Write-on-mutation for `meals` in `set()`.
4. Debounced session slice + `pagehide` flush.
5. `storageError` state + dashboard banner.
6. E2E reload assertion.

Steps 1–3 are the whole user-visible win; 4–5 can land separately if we want to
merge early.
