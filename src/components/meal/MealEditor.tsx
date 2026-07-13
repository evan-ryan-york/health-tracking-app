"use client";

import Link from "next/link";
import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { DisclaimerText } from "@/components/ui/Disclaimer";
import { GRID_COLS, ItemRow, MACRO_FIELDS } from "./ItemRow";
import { ItemCardMobile } from "./ItemCardMobile";
import { sumItems, toLocalInput } from "@/lib/nutrition";
import { useMacroStore } from "@/lib/store";
import type { MealDraft, MealType } from "@/lib/types";

const MEAL_TYPES: { value: MealType; label: string }[] = [
  { value: "unspecified", label: "Unspecified" },
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "snack", label: "Snack" },
];

export function MealEditor({ draft }: { draft: MealDraft }) {
  const { updateDraft, setItem, changeQty, addItem, removeItem, saveMeal, cancelMeal, deleteMeal } =
    useMacroStore();

  const typeId = useId();
  const whenId = useId();

  const isSaved = draft.id !== null;
  const totals = sumItems(draft.items);

  return (
    <>
      <Link
        href="/"
        className="mb-3.5 inline-block text-sm text-muted hover:text-ink"
      >
        ← Back to dashboard
      </Link>

      <h1 className="display-tighter text-[28px] font-bold">
        {isSaved ? "Edit meal" : "Review your meal"}
      </h1>
      <p className="mt-1 mb-[18px] text-sm text-muted">
        Everything below is an editable estimate. Adjust anything before saving.
      </p>

      {draft.originalInput && (
        <p className="mb-4 rounded-field-lg border border-panel-line bg-panel px-[15px] py-[13px] text-sm leading-relaxed text-subtle">
          <span className="font-semibold text-quote">You said:</span>{" "}
          &ldquo;{draft.originalInput}&rdquo;
        </p>
      )}

      <div className="mb-4 flex flex-wrap gap-2.5">
        <div>
          <label htmlFor={typeId} className="sr-only">
            Meal type
          </label>
          <select
            id={typeId}
            value={draft.mealType}
            onChange={(e) => updateDraft({ mealType: e.target.value as MealType })}
            className="rounded-field border-[1.5px] border-line bg-surface px-3 py-2.5 text-sm"
          >
            {MEAL_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={whenId} className="sr-only">
            When you ate
          </label>
          <input
            id={whenId}
            type="datetime-local"
            value={toLocalInput(draft.consumedAt)}
            onChange={(e) =>
              updateDraft({ consumedAt: new Date(e.target.value).toISOString() })
            }
            className="rounded-field border-[1.5px] border-line bg-surface px-3 py-2 text-sm"
          />
        </div>
      </div>

      <section
        aria-label="Food items"
        className="overflow-hidden rounded-[18px] border border-line bg-surface"
      >
        {/* Desktop: an editable grid. */}
        <div
          aria-hidden
          className={`hidden sm:grid ${GRID_COLS} gap-2 bg-thead px-4 py-3 text-[11px] font-semibold tracking-[0.05em] text-muted-2 uppercase`}
        >
          <div>Food</div>
          <div>Qty / unit</div>
          {MACRO_FIELDS.map((f) => (
            <div key={f.key}>{f.label}</div>
          ))}
          <div />
        </div>

        <div className="hidden sm:block">
          {draft.items.map((item, i) => (
            <ItemRow
              key={item.id}
              item={item}
              index={i}
              onField={(patch) => setItem(i, patch)}
              onQty={(raw) => changeQty(i, raw)}
              onRemove={() => removeItem(i)}
            />
          ))}
        </div>

        {/* Mobile: the same items as stacked cards (PRD §21 — no wide tables). */}
        <div className="sm:hidden">
          {draft.items.map((item, i) => (
            <ItemCardMobile
              key={item.id}
              item={item}
              index={i}
              onField={(patch) => setItem(i, patch)}
              onQty={(raw) => changeQty(i, raw)}
              onRemove={() => removeItem(i)}
            />
          ))}
        </div>

        {/* Totals — recomputed live from the items above. */}
        <div
          className={`hidden sm:grid ${GRID_COLS} items-center gap-2 border-t-2 border-muted-surface bg-thead px-4 py-[13px] font-bold`}
        >
          <div className="display-tight">Total</div>
          <div />
          <div className="text-center">{totals.calories}</div>
          <div className="text-center">{totals.protein}</div>
          <div className="text-center">{totals.carbs}</div>
          <div className="text-center">{totals.fat}</div>
          <div />
        </div>

        <div className="border-t-2 border-muted-surface bg-thead px-4 py-3 sm:hidden">
          <p className="display-tight mb-2 font-bold">Total</p>
          <dl className="grid grid-cols-4 gap-2 text-center text-sm">
            {(
              [
                ["Cal", totals.calories],
                ["Protein", totals.protein],
                ["Carbs", totals.carbs],
                ["Fat", totals.fat],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] font-normal text-muted-2">{label}</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Button
        variant="secondary"
        onClick={addItem}
        className="mt-3 rounded-[10px] px-[15px] py-[9px] text-[13px]"
      >
        + Add item
      </Button>

      {draft.assumptions.length > 0 && (
        <section className="mt-[18px] rounded-[14px] border border-line bg-surface px-[17px] py-[15px]">
          <h2 className="mb-[7px] text-[13px] font-bold text-subtle">Assumptions we made</h2>
          <ul className="list-disc pl-[18px] text-sm leading-[1.7] text-muted">
            {draft.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      )}

      <DisclaimerText className="mt-4" />

      <div className="mt-[18px] flex flex-wrap gap-2.5">
        <Button onClick={saveMeal} className="px-[26px] py-[13px]">
          {isSaved ? "Save changes" : "Save meal"}
        </Button>
        <Button variant="secondary" onClick={cancelMeal} className="px-[22px] py-[13px]">
          Cancel
        </Button>
        {isSaved && (
          <Button
            variant="danger"
            onClick={deleteMeal}
            className="ml-auto px-5 py-[13px]"
          >
            Delete meal
          </Button>
        )}
      </div>
    </>
  );
}
