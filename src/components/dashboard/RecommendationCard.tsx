"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { MACRO_COLORS } from "@/lib/format";
import { useMacroStore } from "@/lib/store";
import type { MacroState } from "@/lib/store";

export function RecommendationBlock({ state }: { state: MacroState }) {
  const { getReco, refineReco, dismissReco, logReco, setRecoFeedback } = useMacroStore();
  const feedbackId = useId();
  const errorId = useId();

  const { reco, recoBusy, recoError, recoFeedback, recoRefineCount } = state;

  if (!reco) {
    return (
      <div className="mt-5">
        <Button variant="dark" onClick={getReco} busy={recoBusy} className="px-6 py-[13px]">
          {recoBusy ? "Finding a good fit…" : "Recommend my next meal"}
        </Button>
        {recoError && (
          <div
            role="alert"
            className="mt-3 rounded-[11px] border border-error-line bg-error-bg px-3.5 py-[11px] text-sm text-error-text"
          >
            {recoError}{" "}
            <button
              type="button"
              onClick={getReco}
              className="cursor-pointer border-none bg-transparent px-1 font-bold text-error-text underline"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    );
  }

  const macros = [
    { label: "Calories", value: `${reco.estimatedNutrition.calories} kcal`, color: MACRO_COLORS.calories },
    { label: "Protein", value: `${reco.estimatedNutrition.proteinGrams} g`, color: MACRO_COLORS.protein },
    { label: "Carbs", value: `${reco.estimatedNutrition.carbohydrateGrams} g`, color: MACRO_COLORS.carbs },
    { label: "Fat", value: `${reco.estimatedNutrition.fatGrams} g`, color: MACRO_COLORS.fat },
  ];

  return (
    <div className="mt-5">
      <Card className="animate-[--animate-rise] p-[22px]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-[0.08em] text-accent uppercase">
              Suggested next meal
            </p>
            <h2 className="display-tight mt-[3px] text-[22px] font-bold">{reco.title}</h2>
          </div>
          <button
            type="button"
            onClick={dismissReco}
            aria-label="Dismiss recommendation"
            className="size-[30px] cursor-pointer rounded-[9px] border border-line bg-transparent text-base text-muted-2"
          >
            ×
          </button>
        </div>

        <p className="my-2.5 mb-3.5 text-[15px] leading-relaxed text-body-2">{reco.description}</p>

        <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5">
          {macros.map((m) => (
            <div key={m.label} className="rounded-xl bg-panel px-[13px] py-[11px]">
              <p className="text-xs text-muted-2">{m.label}</p>
              <p
                className="display-tight text-[19px] font-bold"
                style={{ color: m.color }}
              >
                {m.value}
              </p>
            </div>
          ))}
        </div>

        {reco.portions.length > 0 && (
          <div className="mb-3">
            <h3 className="mb-1.5 text-[13px] font-semibold text-subtle">Suggested portions</h3>
            <ul className="list-disc pl-[18px] text-sm leading-[1.7] text-body-2">
              {reco.portions.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="rounded-xl border border-why-line bg-why-bg px-3.5 py-3 text-sm leading-relaxed text-why-text">
          <strong className="font-bold">Why this fits:</strong> {reco.rationale}
        </p>

        <div className="mt-4 border-t border-muted-surface pt-3.5">
          <label htmlFor={feedbackId} className="mb-[7px] block text-[13px] font-semibold text-subtle">
            Not quite right? Tell us in your own words.
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={feedbackId}
              value={recoFeedback}
              onChange={(e) => setRecoFeedback(e.target.value)}
              aria-describedby={recoError ? errorId : undefined}
              placeholder="e.g. I have salmon in the fridge, or make it vegetarian"
              className="min-w-[220px] flex-1 rounded-[11px] border-[1.5px] border-line bg-input px-[13px] py-[11px] text-sm"
            />
            <Button size="sm" onClick={refineReco} busy={recoBusy}>
              Refine
            </Button>
            {/* Does not log anything — it pre-fills the entry box (PRD §14). */}
            <Button variant="success" size="sm" onClick={logReco} disabled={recoBusy}>
              I ate this →
            </Button>
          </div>

          {recoError && (
            <p id={errorId} role="alert" className="mt-2.5 text-[13px] text-error-text">
              {recoError}
            </p>
          )}

          {recoRefineCount > 0 && (
            <p className="mt-2.5 text-xs text-muted-2">
              Refined {recoRefineCount}× · based on your feedback
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
