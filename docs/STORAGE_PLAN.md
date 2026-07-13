# Storage

There is no backend. `localStorage` is the whole of it.

This started as two independent efforts — one on the profile, one on the
dashboard — that landed on the same file. What follows is the reconciled result,
not either original plan.

---

## Two keys

| Key | Holds | Written |
| --- | --- | --- |
| `macroEstimate.v1` | **Durable:** profile, targets, meals, unit system | Immediately, on every change |
| `macroEstimate.v1.session` | **Volatile:** entry text, meal type and time, clarification rows, the unsaved draft, the current recommendation | Debounced ~400ms |

Both live in `src/lib/storage.ts` and are wired into the store's existing `set()`
funnel (`src/lib/store.tsx`).

They are separate keys because they behave differently, in two ways that matter:

1. **Cadence.** The durable slice changes on a save, a delete, or a profile edit —
   discrete and rare. The session changes on every keystroke, so it is debounced;
   writing the meal history that often would be wasteful and pointless.
2. **Blast radius.** A corrupt session record costs the user a half-typed sentence.
   The same corruption in a single combined payload would cost them their meal
   history. Keeping them apart bounds the damage.

---

## What the app does on load

- **Nothing stored** → a genuinely new user. No profile, no meals, no targets; the
  dashboard shows the "set up your profile" empty state (PRD §16). **The app never
  invents a person.** `src/lib/seed.ts` is a *test fixture*, not app data — tests
  plant it in storage to stand in for a returning user (`e2e/seed.ts`,
  `store.test.tsx`).
- **Something stored** → hydrate from it, in `init()`, from an effect. Never during
  render: the server has no `localStorage`, and reading it during render would put
  the first client render out of step with the server HTML and break hydration.
  `getServerSnapshot()` returns `null` and the consumers render a skeleton.

## What the app does with bad data

Storage is world-writable — a stale payload from an older build, a half-finished
write, a user in devtools. Everything read back is treated as untrusted input, and
the recovery rule differs per key on purpose:

- **Meals: salvage.** An unreadable meal is dropped and the rest of the log
  survives. One bad row must not cost the user their history.
- **Profile: fatal.** Every target on every screen derives from it, so a malformed
  profile means there is nothing safe to show — start fresh.
- **Session: all-or-nothing.** A draft rebuilt from half a record would put the user
  on a review screen missing some of the food they described. A clean entry form is
  better.
- **Derived data is re-derived**, never trusted: targets from the profile, each
  meal's totals from its items. A change to the macro formula therefore corrects
  existing users on their next visit instead of serving stale numbers forever.
- **Transient state is never persisted.** No `entryBusy`, no `entryError`. A spinner
  or an error banner restored from disk describes a request that is no longer
  running.

## Two deliberate exceptions to the debounce

- **A draft appearing or vanishing writes immediately.** The review screen is where
  the user sits and reads, so it is the most likely page to be reloaded — and the
  draft on it is a whole AI call. A 400ms window in which a refresh loses it is not
  worth the saved write. Draft *edits* stay debounced.
- **A hidden tab flushes immediately** (`pagehide` / `visibilitychange`). Mobile
  browsers discard backgrounded tabs without warning, and a debounce timer that
  never fires would take the last few keystrokes with it.

## When the browser refuses to write

Quota exceeded, or private-mode Safari, which throws on every `setItem`. The write
functions return `false` rather than throwing; the store sets `storageError` and the
dashboard shows a dismissible `StorageBanner`. The app keeps working from memory —
a failed write must never roll back the user's edit, but they do have to be told,
or they will trust a refresh that is about to lose it (PRD §17).
