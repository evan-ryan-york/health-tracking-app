"use client";

import { Button } from "@/components/ui/Button";
import { Card, CardTitle } from "@/components/ui/Card";
import { GOAL_KEYS, GOAL_LABELS } from "@/lib/format";
import { useMacroStore } from "@/lib/store";
import type { MacroState } from "@/lib/store";
import type { FitnessGoal } from "@/lib/types";

/**
 * PRD §5: the user describes the goal in their own words, the AI maps it to one
 * of four structured goals, and the interpretation is always correctable.
 */
export function GoalPicker({ state }: { state: MacroState }) {
  const { setProfileDraft, interpretGoalFromText } = useMacroStore();
  const { pd, goalBusy, goalError } = state;

  const select = (goal: FitnessGoal) => setProfileDraft({ fitnessGoal: goal });

  return (
    <Card className="rounded-[18px] p-[22px]">
      <CardTitle className="mb-[5px]">Your goal</CardTitle>
      <label htmlFor="goal-text" className="mb-3.5 block text-[13px] text-muted-2">
        Describe it in your own words — we&apos;ll map it to a structured goal you can correct.
      </label>

      <div className="flex flex-wrap gap-2">
        <input
          id="goal-text"
          value={pd.goalText}
          onChange={(e) => setProfileDraft({ goalText: e.target.value })}
          aria-invalid={goalError ? true : undefined}
          aria-describedby={goalError ? "goal-error" : undefined}
          placeholder="e.g. I want to lose about ten pounds without feeling exhausted"
          className="min-w-[200px] flex-1 rounded-field border-[1.5px] border-line bg-input px-3 py-2.5 text-sm"
        />
        <Button size="sm" onClick={interpretGoalFromText} busy={goalBusy}>
          Interpret
        </Button>
      </div>

      {goalError && (
        <p id="goal-error" role="alert" className="mt-2.5 text-[13px] text-error-text">
          {goalError}
        </p>
      )}

      <fieldset className="mt-4 border-none">
        <legend className="mb-2 text-[13px] font-semibold text-subtle">
          Interpreted goal <span className="font-normal text-muted-3">— correct if needed</span>
        </legend>

        {/* role=radio requires an owning radiogroup for the roles to be valid. */}
        <div role="radiogroup" aria-label="Interpreted goal" className="flex flex-col gap-2">
          {GOAL_KEYS.map((key) => {
            const selected = pd.fitnessGoal === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => select(key)}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[11px] border-[1.5px] px-[13px] py-[11px] text-left text-sm font-medium text-ink ${
                  selected ? "border-accent bg-[#FBF1EB]" : "border-line bg-surface"
                }`}
              >
                <span
                  aria-hidden
                  className={`inline-flex size-4 items-center justify-center rounded-full border-2 ${
                    selected ? "border-accent" : "border-dash-line"
                  }`}
                >
                  {selected && <span className="size-2 rounded-full bg-accent" />}
                </span>
                {GOAL_LABELS[key]}
              </button>
            );
          })}
        </div>
      </fieldset>
    </Card>
  );
}
