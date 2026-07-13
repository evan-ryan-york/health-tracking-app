"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useMacroStore } from "@/lib/store";
import type { MacroState } from "@/lib/store";
import type { MealType } from "@/lib/types";
import { ClarificationPanel } from "./ClarificationPanel";

const MEAL_TYPES: { value: MealType; label: string }[] = [
  { value: "unspecified", label: "Auto-detect meal" },
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "snack", label: "Snack" },
];

export function MealEntry({ state }: { state: MacroState }) {
  const {
    setEntryText,
    setEntryMealType,
    setEntryWhen,
    setClarifyAnswer,
    submitMeal,
    skipClarify,
    estimateWithAnswers,
  } = useMacroStore();

  const textId = useId();
  const typeId = useId();
  const whenId = useId();
  const errorId = useId();

  const { entryText, entryMealType, entryWhen, entryBusy, entryError, clarifyRows } = state;

  return (
    <Card className="mt-2 p-[22px]">
      <h2 className="display-tight mb-1 text-[19px] font-bold">What did you eat?</h2>
      <label htmlFor={textId} className="mb-3.5 block text-sm text-muted">
        Describe it naturally — we&apos;ll estimate the rest.
      </label>

      <textarea
        id={textId}
        rows={3}
        value={entryText}
        onChange={(e) => setEntryText(e.target.value)}
        aria-invalid={entryError ? true : undefined}
        aria-describedby={entryError ? errorId : undefined}
        placeholder="e.g. Two scrambled eggs, toast with butter, and a large coffee with milk"
        className="w-full resize-y rounded-field-lg border-[1.5px] border-line bg-input px-[15px] py-3.5 text-[15px] leading-[1.45] text-ink"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <label htmlFor={typeId} className="sr-only">
          Meal type
        </label>
        <select
          id={typeId}
          value={entryMealType}
          onChange={(e) => setEntryMealType(e.target.value as MealType)}
          className="rounded-field border-[1.5px] border-line bg-input px-3 py-2.5 text-sm text-ink"
        >
          {MEAL_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <label htmlFor={whenId} className="sr-only">
          When you ate
        </label>
        <input
          id={whenId}
          type="datetime-local"
          value={entryWhen}
          onChange={(e) => setEntryWhen(e.target.value)}
          className="rounded-field border-[1.5px] border-line bg-input px-3 py-2 text-sm text-ink"
        />

        <Button onClick={submitMeal} busy={entryBusy}>
          {entryBusy ? "Thinking…" : "Estimate meal"}
        </Button>
      </div>

      {entryError && (
        <div
          id={errorId}
          role="alert"
          className="mt-3 rounded-[11px] border border-error-line bg-error-bg px-3.5 py-[11px] text-sm text-error-text"
        >
          {entryError}{" "}
          <button
            type="button"
            onClick={submitMeal}
            className="cursor-pointer border-none bg-transparent px-1 font-bold text-error-text underline"
          >
            Retry
          </button>
        </div>
      )}

      {clarifyRows && clarifyRows.length > 0 && (
        <ClarificationPanel
          rows={clarifyRows}
          busy={entryBusy}
          onAnswer={setClarifyAnswer}
          onEstimate={estimateWithAnswers}
          onSkip={skipClarify}
        />
      )}
    </Card>
  );
}
