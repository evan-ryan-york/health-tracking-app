# Build Plan — Macro Estimate frontend

**Audience:** a coding agent with no prior context on this project. Read this file top to bottom before writing code. Everything you need is either in this file or in the two referenced documents below.

**Goal of this plan:** build the complete **frontend** of Macro Estimate as a close visual and behavioral replica of an existing design prototype, using dummy data. User interaction with a real backend, real AI integration, and real data persistence are **explicitly out of scope** and are handled after this plan is done. Where those belong, this plan defines a clean seam and a stub.

---

## 0. Required reading and source-of-truth files

| File | What it is | How to use it |
|---|---|---|
| `docs/design-reference/macro-estimate.dc.html` | The original Claude Design prototype. A single-file working app: markup + a `<script type="text/x-dc">` block containing all logic, seed data, and math. | **The visual and behavioral source of truth.** When this plan and the prototype disagree, the prototype wins. Open it and read it. |
| `docs/PRD.md` | Product requirements. | The scope/copy source of truth. Cited below as "PRD §n". |
| `PLAN.md` (this file) | The build plan. | Execution order and architecture decisions. |

The prototype is written in a template DSL (`<sc-if>`, `<sc-for>`, `{{ binding }}`) with a `renderVals()` method that returns a view-model. **Do not try to run it.** Read it as a specification. Its `renderVals()` function (around line 839) is effectively a complete spec of every derived value on every screen — port it.

### How to open the prototype

It is ~1044 lines. Useful landmarks:

| Lines | Contents |
|---|---|
| 10–27 | Fonts + global CSS (colors, keyframe animations) |
| 31–46 | Top bar / nav |
| 50–245 | Dashboard screen |
| 247–329 | Meal review / edit screen |
| 331–443 | Profile screen |
| 445–491 | Reports screen |
| 495–497 | Footer |
| 502–524 | Component state shape |
| 526–584 | Persistence + **seed dummy data** |
| 586–611 | **Target math + item summing** |
| 613–644 | Date helpers, profile draft, unit conversion |
| 646–761 | AI calls (goal, clarify, estimate, recommend) |
| 763–836 | Meal open/edit/save/delete, profile save, nav |
| 838–1040 | `renderVals()` — the complete derived view-model |

---

## 1. Current state of the repository

A bare Next.js hello-world already exists. Do not re-scaffold it.

- Next.js **16.2.10**, App Router, `src/` directory
- React **19.2.4**
- Tailwind CSS **v4** (via `@tailwindcss/postcss` — note: v4 uses CSS-based config, **not** `tailwind.config.js`)
- TypeScript 5, strict
- ESLint 9 + `eslint-config-next`
- Import alias `@/*` → `src/*`
- Existing files: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`

Commands: `npm run dev`, `npm run build`, `npm run lint`.

Deployment target is Vercel via `npx vercel` (no git remote; there is a local-only git repo). No `vercel.json` is needed — Next.js is auto-detected.

---

## 2. Architecture decisions (already made — follow them)

1. **Real Next.js routes, not the prototype's state router.** The prototype swaps screens with an internal `route` state variable. Use App Router routes per PRD §20 instead: `/`, `/profile`, `/meals/[mealId]`, `/reports`.

2. **`/meals/new` for unsaved drafts.** The prototype's meal screen handles both a brand-new unsaved estimate (`draft.id === null`) and an existing saved meal. Routes need an id, so: `/meals/new` renders the current draft, `/meals/[mealId]` loads a saved meal into the draft. Both render the same component. Guard: if someone lands on `/meals/new` with no draft in state, redirect to `/`.

3. **Tailwind utilities, not inline styles.** The prototype uses inline `style="..."` strings everywhere. Re-express them as Tailwind classes against a theme (§3). The result should be visually near-identical but idiomatic Tailwind. Pixel-exactness is desirable; literal markup copying is not.

4. **React Context store, persisted to `localStorage`.** ~~Deliberately drop persistence — storage is a later phase.~~ **Superseded:** the storage phase has landed. See `docs/STORAGE_PLAN.md`. The context provider remains the seam a real backend swaps into.

5. **AI is stubbed behind a module boundary.** All four AI operations get real async signatures and canned responses in `src/lib/ai.ts`. Real Claude calls later replace only that file. See §7 — this is important, because the design has loading, error, and retry UI that must remain reachable.

6. **Client components.** Because state lives in a context and every screen is interactive, screens will be `"use client"`. That is fine. Keep the pure logic in `src/lib/` free of React so it stays testable.

---

## 3. Design system

Port these into Tailwind v4's `@theme` block in `src/app/globals.css`. **These exact hex values come from the prototype — do not substitute or "improve" them.**

### Colors

| Role | Hex | Notes |
|---|---|---|
| Page background | `#F6F1E7` | warm cream |
| Body text | `#2C2620` | near-black brown |
| Accent (terracotta) | `#C05A34` | primary buttons, links, calories |
| Accent dark | `#A6472A` | hard shadow under buttons, link hover |
| Card surface | `#FFFFFF` | |
| Border | `#E7DECE` | standard card/input border |
| Muted surface | `#EFE8DA` | secondary buttons, progress track, pills |
| Input surface | `#FCFAF5` | inputs on white cards |
| Table header surface | `#FAF5EC` | item grid header + totals row |
| Cream panel | `#FCF6EC` | "You said:", clarification panel, disclaimer |
| Cream panel border | `#EBDFC6` | |
| Dashed border | `#D9CEBB` | empty-state borders |
| Muted text (strong) | `#7A7166` | |
| Muted text (medium) | `#9A9081` | |
| Muted text (light) | `#A79E90` | placeholders |
| Subtle text | `#6B6255` | form labels |
| Body-secondary text | `#554E45` | |

### Macro colors (used consistently on every screen)

| Macro | Hex |
|---|---|
| Calories | `#C05A34` (terracotta) |
| Protein | `#5B9E6A` (green) |
| Carbs | `#E0A43B` (amber) |
| Fat | `#9B6FB0` (purple) |

### Status colors

| Status | Hex | Where |
|---|---|---|
| Good / under target / within range | `#5B9E6A`, badge bg `#EAF3E6`, badge text `#4C8659` | |
| Over target | `#C0574A`, badge bg `#FBEEE9`, badge text `#C0574A` | |
| Below target | badge bg `#F3EEF7`, badge text `#7E5E93` | |
| Error text | `#A6472A` on bg `#FBEEE9`, border `#F0CFC2` | |
| Success button (I ate this) | `#5B9E6A`, shadow `#4C8659` | |
| "Why this fits" panel | bg `#F3F7F0`, border `#DDEAD5`, text `#43663B` | |
| Clarification "?" badge | `#E0A43B` | |
| Dark targets card | gradient `#2C2620 → #3A322A` | |
| Calorie hero card | gradient `#C05A34 → #B04E2C`, shadow `0 8px 24px rgba(192,90,52,0.22)` | |

### Typography

Both fonts are on Google Fonts. Load via `next/font/google` in `layout.tsx` and expose as CSS variables.

- **Display** — `Bricolage Grotesque`, weights 400–800, variable optical size. Used for headings, big numbers, card titles. Always paired with tight tracking: `letter-spacing: -0.02em` to `-0.025em`.
- **Body** — `Hanken Grotesk`, weights 400/500/600/700. Everything else.

### Shape and elevation

- Border radius: buttons `12px`, cards `16–20px`, inputs `10–13px`, pills `999px`, small inner elements `8px`.
- **Signature button treatment:** primary buttons have a *hard* offset shadow, not a blur: `box-shadow: 0 2px 0 #A6472A`. Preserve this — it defines the look.
- Cards: `1px solid #E7DECE` on white, no shadow.

### Animations (from prototype `<style>`)

```css
@keyframes me-spin  { to { transform: rotate(360deg); } }
@keyframes me-rise  { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes me-pulse { 0%,100% { opacity: 1; } 50% { opacity: .45; } }
```

`me-spin .7s linear infinite` drives every loading spinner. `me-rise .35–.4s ease both` animates panels appearing (clarification panel, recommendation card, empty states).

---

## 4. Type definitions

Create `src/lib/types.ts`. Copy the models from PRD §18 verbatim (`FitnessGoal`, `ActivityLevel`, `MealType`, `UserProfile`, `NutritionTargets`, `FoodItem`, `Meal`, `MealRecommendation`).

Add these app-level types:

```ts
// A meal being edited or reviewed but not yet committed.
// id === null means it is a new, never-saved estimate.
export interface MealDraft {
  id: string | null;
  originalInput: string;
  mealType: MealType;
  consumedAt: string;      // ISO
  items: FoodItem[];
  assumptions: string[];
}

export type MeasurementSystem = "imperial" | "metric";

// Consumed/remaining totals use these short keys throughout.
export interface MacroTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}
```

---

## 5. Pure logic — port verbatim from the prototype

Create `src/lib/nutrition.ts`. These functions are the substance of the app and are **already written and correct** in the prototype (lines 586–644). Port them faithfully; do not redesign the math.

### 5.1 `computeTargets(profile): NutritionTargets`

Mifflin–St Jeor BMR, then an activity multiplier, then a goal adjustment, then safety clamps.

```
bmr = 10*weightKg + 6.25*heightCm - 5*age + (sex === 'male' ? 5 : -161)

activityFactor:
  sedentary          1.2
  lightly_active     1.375
  moderately_active  1.55
  very_active        1.725
  (fallback 1.375)

tdee = bmr * activityFactor

defaults:  cals = tdee,  proteinPerKg = 1.6,  fatPct = 0.28

goal adjustments:
  lose_weight_gradually    → cals = tdee - 450;  proteinPerKg = 1.8
  gain_muscle_gradually    → cals = tdee + 250;  proteinPerKg = 2.0;  fatPct = 0.27
  improve_general_fitness  → cals = tdee;        proteinPerKg = 1.7;  fatPct = 0.27
  maintain_weight          → defaults

SAFETY CLAMPS (PRD §6 — must never produce extreme deficits/surpluses):
  floor = (sex === 'male') ? 1500 : 1200
  cals = max(cals, floor, tdee - 750)
  cals = min(cals, tdee + 500)

protein = round(proteinPerKg * weightKg)
fat     = round((cals * fatPct) / 9)
carbs   = max(0, round((cals - protein*4 - fat*9) / 4))
calories = round(cals / 10) * 10        // rounded to nearest 10

If profile is null → return all zeros.
```

### 5.2 `sumItems(items): MacroTotals`

Sum `calories`, `proteinGrams`, `carbohydrateGrams`, `fatGrams` across items, coercing each with `Number(x) || 0` (inputs are strings while being edited). Returns `{calories, protein, carbs, fat}`.

### 5.3 Quantity rescaling — `changeQty`

**This is a specific behavior the design has and it must be preserved** (PRD §10: "Changing a quantity should recalculate totals when possible").

When the user edits an item's quantity from `oldQ` to `newQ`:

```
if (oldQ > 0 && !isNaN(newQ) && newQ >= 0):
    f = newQ / oldQ
    calories, proteinGrams, carbohydrateGrams, fatGrams  each  → round(value * f)
else:
    only the quantity string changes; macros untouched
```

Keep the raw string the user typed in `quantity` so the input stays controlled and editable mid-typing.

### 5.4 Unit conversion

```
weight:  lb → kg   × 0.453592          kg → lb   ÷ 0.453592
height:  (ft*12 + in) × 2.54 = cm      cm ÷ 2.54 = total inches → ft = floor(/12), in = round(remainder)

draftToMetric() rounds: weightKg to 1 decimal, heightCm to integer.
```

Switching the metric/imperial toggle must **convert the values currently in the form**, not clear them (prototype `setUnit`, line 820).

### 5.5 Date helpers

- `nowLocal()` → `YYYY-MM-DDTHH:mm` for `<input type="datetime-local">` (local time, zero-padded).
- `toLocalInput(iso)` → same format from an ISO string.
- `sameDay(iso, refDate)` → compares local year+month+date.

### 5.6 Derived dashboard values

- `consumedToday()` — sum totals of meals where `sameDay(consumedAt, now)`.
- `remaining()` — `target − consumed` per macro (may go negative; the UI decides how to phrase it).
- `clampPct(x)` → `max(0, min(100, x))` — used for bar widths only. The **displayed** percentage is unclamped (can exceed 100%).

---

## 6. Seed / dummy data

Create `src/lib/seed.ts`. This is the exact dummy data from the prototype (lines 542–583). Use it verbatim — screenshots and expectations depend on it.

### Profile

```ts
{
  id: 'u1',
  age: 34,
  sexForCalculation: 'male',
  heightCm: 178,
  weightKg: 80,
  activityLevel: 'moderately_active',
  fitnessGoal: 'gain_muscle_gradually',
  dietaryPreferences: ['no shellfish'],
  measurementSystem: 'imperial',
  timezone: 'local',
  createdAt: <now ISO>,
  updatedAt: <now ISO>,
}
```

Targets are **not hardcoded** — derive them with `computeTargets(profile)`.

### Today's meals

Two meals, dated today. Meal totals are derived via `sumItems`, not hardcoded.

**Breakfast — today 08:15**
Original input: `"Two scrambled eggs, toast with butter, and a large coffee with milk"`
Assumptions: `["Assumed whole milk in coffee", "Assumed 1 tsp butter for eggs"]`

| name | qty | unit | preparation | cal | protein | carbs | fat | confidence |
|---|---|---|---|---|---|---|---|---|
| scrambled eggs | 2 | large eggs | cooked with ~1 tsp butter | 180 | 12 | 1 | 14 | medium |
| toast with butter | 1 | slice | buttered | 150 | 4 | 17 | 7 | medium |
| coffee with milk | 1 | large | — | 40 | 2 | 3 | 2 | high |

**Lunch — today 12:45**
Original input: `"Chicken burrito bowl with rice, black beans, cheese, salsa, and guacamole"`
Assumptions: `["Assumed standard fast-casual portions"]`

| name | qty | unit | preparation | cal | protein | carbs | fat | confidence |
|---|---|---|---|---|---|---|---|---|
| white rice | 1 | cup | — | 200 | 4 | 44 | 1 | medium |
| black beans | 0.5 | cup | — | 110 | 7 | 20 | 1 | high |
| grilled chicken | 4 | oz | grilled | 180 | 35 | 0 | 4 | medium |
| cheese | 30 | g | — | 110 | 7 | 1 | 9 | medium |
| salsa | 2 | tbsp | — | 20 | 1 | 4 | 0 | high |
| guacamole | 2 | tbsp | — | 120 | 1 | 6 | 11 | medium |

### History (so Reports has content)

Four prior days, each a single rolled-up meal at 19:00, `mealType: 'unspecified'`, `originalInput: 'Logged meals'`, one item named `"Day total"` (qty 1, unit `day`):

| days ago | calories | protein | carbs | fat |
|---|---|---|---|---|
| 1 | 2810 | 152 | 340 | 96 |
| 2 | 2540 | 138 | 300 | 82 |
| 3 | 3050 | 171 | 372 | 101 |
| 4 | 2200 | 120 | 250 | 70 |

> **Determinism note:** the prototype generates ids with `Math.random()`. Prefer stable ids in the seed (`m1`, `m2`, `h1`…) so routes like `/meals/m1` are reproducible across reloads. Use a `crypto.randomUUID()`-based helper for *newly created* items/meals at runtime. Beware hydration mismatches: do not generate random ids or read `new Date()` during render — do it in event handlers or an effect.

---

## 7. The AI seam (stubs)

Create `src/lib/ai.ts`. Export four `async` functions matching the prototype's four AI operations (lines 646–761). Each must:

- return a `Promise` of a **validated, typed** object,
- take an artificial delay (~600–1200ms) so loading states are visible and testable,
- be individually forceable into an error, so the error + retry UI (PRD §17) is reachable.

```ts
export async function interpretGoal(text: string): Promise<FitnessGoal>;

export async function checkClarification(mealText: string):
  Promise<{ needsClarification: boolean; questions: string[] }>;   // max 3 questions

export async function estimateMeal(input: {
  text: string;
  clarificationAnswers: string;   // "" when skipped
  selectedMealType: MealType;
}): Promise<{ mealType: MealType; items: FoodItem[]; assumptions: string[] }>;

export async function recommendMeal(input: {
  remaining: MacroTotals;
  dietaryPreferences: string[];
  timeOfDay: 'morning' | 'midday' | 'afternoon' | 'evening';
  previous?: MealRecommendation | null;
  feedback?: string;              // present ⇒ this is a refinement
}): Promise<MealRecommendation>;
```

**Stub behavior:**

- `interpretGoal` — keyword-match the text (`lose`/`lighter` → `lose_weight_gradually`, `muscle`/`gain`/`bulk` → `gain_muscle_gradually`, `cardio`/`fitness`/`endurance` → `improve_general_fitness`, else `maintain_weight`).
- `checkClarification` — return `needsClarification: true` with 2–3 plausible questions when the text is vague (no numbers, or contains hedges like "about", "some", "a bit"), otherwise `false`. This must be easy to trigger, because the clarification panel is a major piece of UI. The three example questions from PRD §9 are good canned content.
- `estimateMeal` — return a canned multi-item estimate. Simplest honest approach: return the breakfast seed items when the text mentions eggs, the burrito-bowl items when it mentions burrito/bowl/chicken, and otherwise a generic 2–3 item estimate. Include `assumptions`.
- `recommendMeal` — return a canned recommendation. When `feedback` is present, return a *visibly different* one (e.g. swap to a salmon dish if feedback mentions salmon, a vegetarian dish if it mentions vegetarian) so refinement is demonstrably working. Fill `rationale` referencing the remaining macros passed in.

Add a dev-only way to force failures — e.g. `estimateMeal` throws if the input text contains the literal token `FAILTEST` — so the error/retry path can be exercised. Note it in a comment.

Also keep the prototype's user-facing error strings, which are already good:
- `'The AI response could not be read. Please retry.'`
- `'The AI returned an unexpected format. Please retry.'`
- `'The estimate came back incomplete. Please retry.'`
- `'Describe what you ate first.'` (empty meal input)
- `'Type a goal first, or pick one below.'` (empty goal input)

---

## 8. State store

Create `src/lib/store.tsx` — a `"use client"` React Context provider `MacroStoreProvider` + a `useMacroStore()` hook. Mount the provider in `src/app/layout.tsx` so all routes share it.

**State** (mirrors prototype lines 506–523):

```ts
{
  profile: UserProfile | null;
  targets: NutritionTargets;
  meals: Meal[];
  unit: MeasurementSystem;

  // profile form draft (separate from the saved profile)
  pd: ProfileDraft;              // age, sex, weight, heightCm, heightFt, heightIn, activityLevel, fitnessGoal, goalText, diet
  goalBusy: boolean;
  goalError: string;
  profileSaved: boolean;

  // meal entry
  entryText: string;
  entryMealType: MealType;
  entryWhen: string;             // datetime-local string
  entryBusy: boolean;
  entryError: string;
  clarifyRows: { text: string; answer: string }[] | null;

  // meal review
  draft: MealDraft | null;

  // recommendation
  reco: MealRecommendation | null;
  recoBusy: boolean;
  recoError: string;
  recoFeedback: string;
  recoRefineCount: number;
}
```

**Actions** (port from prototype lines 661–830):

`submitMeal` · `skipClarify` · `estimateWithAnswers` · `runEstimate(answers)` · `interpretGoal` · `getReco` · `refineReco` · `dismissReco` · `logReco` · `openMeal(id)` · `updateDraft(patch)` · `setItem(i, patch)` · `changeQty(i, val)` · `addItem` · `removeItem(i)` · `saveMeal` · `cancelMeal` · `deleteMeal` · `saveProfile` · `setUnit(unit)`

Behaviors worth calling out explicitly, because they are easy to miss:

- **`submitMeal`** first calls `checkClarification`. If clarification is needed → populate `clarifyRows` and stay on the dashboard. If not → go straight to `runEstimate('')`.
- **`runEstimate`** builds a `MealDraft` (id `null`) and navigates to `/meals/new`. Meal type: the user's explicit selection wins; if `unspecified`, use the AI's inferred type.
- **`saveMeal`** recomputes totals from items via `sumItems`, coerces all string inputs back to numbers, then either updates the existing meal (`draft.id` set) or **prepends** a new one. Then clears the draft and the entry form and returns to `/`.
- **`logReco`** does *not* log the meal. It pre-fills `entryText` with `"<title> — <ingredients joined>"`, clears the recommendation, and returns the user to the dashboard so they can run a normal estimate. (PRD §14: recommendations are never auto-logged.)
- **On error**, never clear `entryText` (PRD §17). Set `entryError` and leave the input intact.
- **`saveProfile`** recomputes `targets` from the new profile immediately.

Navigation from the store: since routing is now real, either have actions return a target path and let the component `router.push`, or inject `useRouter` into the provider. Either is fine; be consistent.

---

## 9. Screen specifications

Copy is exact. All strings below appear verbatim in the prototype and/or PRD.

### 9.0 Shell (all pages)

- **Header**, sticky, `z-40`, background `rgba(246,241,231,0.88)` + `backdrop-filter: blur(10px)`, bottom border `#E7DECE`. Max width `1120px`, centered.
  - Logo: 34×34 rounded-`11px` terracotta square with hard shadow, containing a 15×15 circle outlined 3px in the cream background color. Wordmark **"Macro Estimate"** in Bricolage 700/20px. Clicking it goes to `/`.
  - Nav right-aligned: **Dashboard · Reports · Profile**. Active item: background `#2C2620`, white text. Inactive: transparent, `#7A7166`. Both `8px 15px`, radius `10px`, weight 600.
- **Main**: max width `1120px`, padding `26px 22px 80px`.
- **Footer**, top border, centered, 12px `#A79E90`:
  > Macro Estimate · All nutrition values, targets, and recommendations are estimates for general wellness only — not medical advice.
- **The disclaimer** (PRD §23), used on profile / meal review / reports:
  > Nutrition values, daily targets, and meal recommendations are estimates for general wellness purposes. They are not medical advice and may not be appropriate for people with medical conditions, eating disorders, pregnancy, or specialized dietary needs.

### 9.1 Dashboard — `/`

**Empty state (no profile):** white card, centered. Heading "Welcome — let's get set up". Body: "Set up your profile to calculate estimated daily nutrition targets." Button "Set up profile" → `/profile`.

**With profile:**

1. **Header row** — greeting (`Good morning` <12h, `Good afternoon` <18h, else `Good evening`) in Bricolage 30px/700; date below as e.g. "Monday, July 13" (`weekday: 'long', month: 'long', day: 'numeric'`). Right: a pill "Goal: Gain muscle gradually" on `#EFE8DA`.

2. **Calorie hero** — terracotta gradient card.
   - Eyebrow: `Calories remaining` — but the word flips to `Calories over` when over target.
   - Huge number (Bricolage 52px): `"{n} left"` normally, `"{n} over"` when consumed > target.
   - Sub: `"{consumed} of {target} kcal consumed"`.
   - Right: `{pct}%` (Bricolage 34px) + "of target". Percentage is **unclamped**.
   - Full-width progress bar, white fill on 25%-white track, width = `clampPct(pct)`.

3. **Three macro cards** (Protein / Carbs / Fat), responsive grid `repeat(auto-fit, minmax(190px, 1fr))`. Each: color dot + label + right-aligned `{pct}%`; big `{consumed} / {target} g`; a bar in the macro color; and a status line — `"{n} g remaining"` in green, or `"{n} g over target"` in red when over. **Text, not just color** (PRD §22).

4. **Meal entry card** — "What did you eat?" / "Describe it naturally — we'll estimate the rest."
   - `<textarea rows=3>`, placeholder: `e.g. Two scrambled eggs, toast with butter, and a large coffee with milk`
   - `<select>`: Auto-detect meal / Breakfast / Lunch / Dinner / Snack (values `unspecified|breakfast|lunch|dinner|snack`)
   - `<input type="datetime-local">`, default now
   - Primary button: `Estimate meal` → `Thinking…` + spinner while busy, disabled while busy.
   - **Error row** (when set): `role="alert"`, pink panel, message + an underlined **Retry** button that re-runs `submitMeal`.
   - **Clarification panel** (when questions returned): cream panel, `me-rise` animation. Amber `?` badge + "A few details would sharpen the estimate". Sub: "Answer what you can — skip anything and we'll use standard servings." Then one labeled text input per question (placeholder `Optional`). Two buttons: primary **Estimate now**, secondary **Skip & use standard servings**.

5. **Recommendation block**
   - When none: dark button `Recommend my next meal` → `Finding a good fit…` + spinner while busy.
   - When present: white card with eyebrow "SUGGESTED NEXT MEAL" (terracotta, uppercase, tracked), title, `×` dismiss button, description, a 4-up macro grid on `#FCF6EC` tiles (Calories/Protein/Carbs/Fat, each value colored by macro), an optional "Suggested portions" `<ul>`, a green "Why this fits:" panel with the rationale, and a refine row: label "Not quite right? Tell us in your own words.", an input (placeholder `e.g. I have salmon in the fridge, or make it vegetarian`), a terracotta **Refine** button, and a green **I ate this →** button. When refined at least once, show "Refined {n}× · based on your feedback".

6. **Today's meals** — heading "Today's meals". Empty: dashed card, "Describe your first meal or snack to begin tracking today." Otherwise a card per meal, **newest first**, clickable → `/meals/{id}`. Each shows an emoji icon (breakfast 🍳, lunch 🥗, dinner 🍽️, snack 🍎, unspecified 🍴), `"{Type} · {h:mm AM}"` (capitalized; `unspecified` renders as "Meal"), a summary of the first 3 item names joined with `, ` plus `…` if more, and right-aligned `{cal} kcal` with `P {p} · C {c} · F {f}` beneath.

### 9.2 Meal review / edit — `/meals/new` and `/meals/[mealId]`

- Back link: `← Back to dashboard`.
- Heading: `Review your meal` for a new draft, `Edit meal` for a saved one.
- Sub: "Everything below is an editable estimate. Adjust anything before saving."
- **"You said:"** cream panel quoting `originalInput` (omit when empty).
- Meal-type `<select>` (Unspecified/Breakfast/Lunch/Dinner/Snack) + `datetime-local` input.
- **Item grid** — white card. Columns `2.4fr 1.1fr 0.8fr 0.8fr 0.8fr 0.8fr 34px`; headers: Food / Qty / unit / Cal / Protein / Carbs / Fat / (blank).
  - Every cell is an editable input. Food name is a borderless input; below it, the `preparation` text in 11px `#A79E90` when present.
  - Qty is a narrow (46px) input + a unit text input beside it. **Editing qty rescales that row's macros** (§5.3).
  - Cal/Protein/Carbs/Fat are centered numeric inputs.
  - Last column: an `×` remove button.
  - **Totals row** at the bottom on `#FAF5EC`, bold, recomputed live from the items.
- `+ Add item` button below the card — appends a blank item (`name: ''`, qty 1, unit `serving`, all macros 0).
- **"Assumptions we made"** card listing `assumptions` (omit the card when there are none).
- Disclaimer text.
- Buttons: primary **Save meal** / **Save changes**; secondary **Cancel**; and, only for already-saved meals, a right-aligned outlined **Delete meal**.

> **Mobile:** the grid has a hard `min-width: 620px` in the prototype. Do **not** ship a horizontally scrolling table (PRD §21 says avoid wide tables). Below `sm`, render each item as a **stacked card** — name on its own row, then a 2-column grid of labeled qty/unit/cal/protein/carbs/fat fields, with the remove button in the card's top-right.

### 9.3 Profile — `/profile`

Heading "Your profile" / "Used to estimate your daily targets. We only ask for what's needed." / disclaimer panel.

Two-column responsive grid (`repeat(auto-fit, minmax(280px, 1fr))`), collapsing to one column on mobile.

**Left card — "About you"**
- Measurement system: a segmented Metric / Imperial toggle on an `#EFE8DA` track; the active segment is white with a soft shadow. **Switching converts the entered values** (§5.4).
- 2×2 grid: **Age** (numeric) · **Sex (for calc)** (Female/Male) · **Weight ({lb|kg})** · **Height ({ft / in|cm})** — height renders as a single cm input in metric, or two side-by-side ft/in inputs in imperial.
- **Activity level** select, with these exact labels:
  - `Sedentary — little exercise`
  - `Lightly active — 1–3 days/wk`
  - `Moderately active — 3–5 days/wk`
  - `Very active — 6–7 days/wk`
- **Dietary preferences or exclusions** — free text, placeholder `e.g. vegetarian, no shellfish, dairy-free`. Split on commas into `string[]` on save.

**Right column**
- **"Your goal"** card. Sub: "Describe it in your own words — we'll map it to a structured goal you can correct." A text input (placeholder `e.g. I want to lose about ten pounds without feeling exhausted`) + an **Interpret** button (spinner while busy). Error line below when set.
  Then "Interpreted goal — correct if needed": four radio-style option buttons (Maintain weight / Lose weight gradually / Gain muscle gradually / Improve general fitness). Selected: terracotta border, `#FBF1EB` background, filled dot. `interpretGoal` selects one of these; the user can override by clicking. (PRD §5.)
- **"Estimated daily targets"** — dark gradient card. Sub: "General estimates — may not suit every person." A 2×2 grid of Calories / Protein / Carbs / Fat, each with a colored dot, label, and a big Bricolage value + unit. **This recomputes live from the unsaved form values**, not the saved profile — see `livePreviewProfile()` (prototype line 641), which falls back to age 30 / 70kg / 170cm for blank fields.
- Primary button: **Create profile & see targets** (first time) or **Save profile** (subsequent). Saving recomputes targets and returns to `/`.

### 9.4 Reports — `/reports`

Heading "Reports" / "Target vs. actual by day. Neutral by design — no scores, no judgment." / disclaimer panel.

Empty state: dashed card, "Nutrition history will appear after you log meals."

**Summary tiles** (4, responsive `minmax(140px, 1fr)`):
| Label | Value | Sub |
|---|---|---|
| Days logged | `{n}` | in history |
| Avg calories | `{avg}` | `target {n}` |
| Avg protein | `{avg} g` | `target {n} g` |
| Within range | `{k}/{n}` | calorie days |

**Per-day cards**, newest first. Group all meals by local calendar day and sum them.

- Date label: `"Today · Jul 13"` for today, else `"Sun, Jul 12"` (`weekday: 'short', month: 'short', day: 'numeric'`).
- Status badge, computed from **calories only**, where "within" means `|consumed − target| / target ≤ 0.10`:
  - `Within target range` — green (`#EAF3E6` / `#4C8659`)
  - `Above target` — red (`#FBEEE9` / `#C0574A`)
  - `Below target` — purple (`#F3EEF7` / `#7E5E93`)
  - `No target set` — grey, when target is 0
- Four macro rows (Calories/Protein/Carbs/Fat), each with a colored dot + label, a thin progress bar (clamped), `{consumed} / {target} {unit}`, and a **variance line**:
  - within 10% → `Within range` (green)
  - over → `+{n} {unit} above` (red)
  - under → `{-n} {unit} below` (grey — note the value is already negative, so it reads e.g. `-320 kcal below`)
  - target 0 → `No target`

> PRD §15 also asks for a date selector / range. The prototype does not have one. Ship the prototype's card list as-is; add a simple "last 7 / 14 / 30 days" filter only if it comes for free. Flag it as a known gap rather than inventing UI that isn't in the design.

---

## 10. Proposed file layout

```
src/
  app/
    layout.tsx              # fonts, <MacroStoreProvider>, Header, Footer
    globals.css             # Tailwind v4 @theme with the tokens from §3
    page.tsx                # Dashboard
    profile/page.tsx
    reports/page.tsx
    meals/
      new/page.tsx          # renders draft; redirects to / if no draft
      [mealId]/page.tsx     # loads meal into draft, then renders
  components/
    layout/Header.tsx
    layout/Footer.tsx
    ui/Button.tsx           # primary | secondary | dark | success | danger, with the hard shadow
    ui/Card.tsx
    ui/Field.tsx            # label + input + error wiring (a11y)
    ui/Spinner.tsx
    ui/ProgressBar.tsx
    ui/Disclaimer.tsx
    ui/EmptyState.tsx
    dashboard/CalorieHero.tsx
    dashboard/MacroCard.tsx
    dashboard/MealEntry.tsx
    dashboard/ClarificationPanel.tsx
    dashboard/RecommendationCard.tsx
    dashboard/TodayMeals.tsx
    meal/MealEditor.tsx
    meal/ItemRow.tsx        # desktop grid row
    meal/ItemCardMobile.tsx # stacked mobile variant
    profile/ProfileForm.tsx
    profile/GoalPicker.tsx
    profile/TargetsPreview.tsx
    reports/SummaryTiles.tsx
    reports/DayCard.tsx
  lib/
    types.ts                # §4
    nutrition.ts            # §5 — pure, no React
    seed.ts                 # §6
    ai.ts                   # §7 — stubs
    store.tsx               # §8 — context provider
    format.ts               # date/number formatting helpers
```

---

## 11. Execution order

Work in these phases and verify at each checkpoint.

**Phase 0 — Foundation**
Fonts in `layout.tsx` via `next/font/google`; `@theme` tokens + keyframes in `globals.css`; `Header` / `Footer` shell; the four routes as stubs.
*Check:* every route renders the shell; nav highlights the active route; fonts visibly load.

**Phase 1 — Logic and data**
`types.ts`, `nutrition.ts`, `seed.ts`. No UI.
*Check:* `computeTargets(seedProfile)` — the 80kg / 178cm / 34yo male, moderately active, gaining muscle — must return **exactly**:

```
{ calories: 2960, proteinGrams: 160, carbohydrateGrams: 379, fatGrams: 89 }
```

(intermediate values: BMR 1747.5, TDEE 2708.6). These figures are verified against the prototype's formula. If your port returns anything else, the math is wrong — fix it before building UI on top of it.

**Phase 2 — Store + AI stubs**
`ai.ts`, `store.tsx`; mount the provider.
*Check:* seed data is readable from any route via `useMacroStore()`.

**Phase 3 — Dashboard** (PRD Phase 1)
All of §9.1, including both empty states, the clarification panel, and the error/retry row.
*Check:* the full loop — type a meal → clarification appears → answer or skip → land on the review screen.

**Phase 4 — Meal review/edit** (PRD Phase 1–2)
§9.2, both routes, plus the mobile stacked variant.
*Check:* editing a quantity rescales that row's macros and the totals row; save returns to the dashboard with the totals updated; delete removes the meal.

**Phase 5 — Profile** (PRD Phase 1)
§9.3, including the live targets preview and unit conversion.
*Check:* toggling metric/imperial converts values rather than clearing them; the dark card updates as you type; saving changes the dashboard's targets.

**Phase 6 — Reports** (PRD Phase 2)
§9.4.
*Check:* five day-cards appear from the seed (today + four history days) with correct status badges.

**Phase 7 — Recommendations** (PRD Phase 3)
§9.1 item 5.
*Check:* generate → refine with "make it vegetarian" → a visibly different recommendation → "I ate this →" pre-fills the entry box and does **not** log anything.

**Phase 8 — Responsive + a11y pass**
Test at 375px and 1280px. Then: keyboard-only traversal of the whole loop; visible focus rings on every control; every input has an associated `<label>`; errors use `role="alert"` and `aria-describedby`; no status is conveyed by color alone.

**Phase 9 — Verify**
`npm run lint` and `npm run build` must both pass clean. Then drive the app in a browser and walk the full acceptance list (PRD §25, items 1–14, excluding anything that requires real AI or persistence).

---

## 12. Definition of done

- [ ] All four screens match the prototype closely in layout, color, type, and copy.
- [ ] Every empty state from PRD §16 renders.
- [ ] The clarification round appears, is answerable, and is skippable — and never asks twice.
- [ ] Meal estimates are fully editable; quantity edits rescale macros; totals recompute live.
- [ ] Meals can be saved, edited, and deleted, and daily totals + reports update immediately.
- [ ] Targets recompute from the profile and are clamped to the safety floors.
- [ ] Recommendations can be generated and refined, and are never auto-logged.
- [ ] Reports show target vs. actual per day in neutral language.
- [ ] Disclaimer appears on profile, meal review, and reports (PRD §23) and in the footer.
- [ ] Works at 375px wide with no horizontal page scroll.
- [ ] `npm run build` and `npm run lint` pass.
- [ ] No real AI calls, no network calls, no persistence — all behind the `ai.ts` / `store.tsx` seams.

---

## 13. Known gaps / deliberate omissions

Carry these forward rather than silently solving them:

1. ~~**No persistence.** State resets on refresh.~~ **Closed.** The profile, meals and in-progress work all persist to `localStorage` (`src/lib/storage.ts`, `docs/STORAGE_PLAN.md`). The seed is now a test fixture: a new user starts empty (PRD §16) rather than being handed someone else's numbers.
2. **No real AI.** `ai.ts` returns canned data. Its function signatures are the contract for the real implementation.
3. **No date range selector on Reports.** PRD §15 asks for one; the design has none. Deferred.
4. **`userId` is hardcoded** to `'u1'`. There is no auth and no multi-user support (PRD §24 puts that out of scope).
5. **Reports "within range" uses a ±10% band on calories only** for the day badge. That threshold comes from the prototype, not the PRD.
