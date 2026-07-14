"use client";

import { Card, CardTitle } from "@/components/ui/Card";
import { GOAL_KEYS, GOAL_LABELS } from "@/lib/format";
import { useMacroStore } from "@/lib/store";
import type { MacroState } from "@/lib/store";
import type { FitnessGoal } from "@/lib/types";

/**
 * Pick one of the four supported goals.
 *
 * PRD §5 permits ("may") a natural-language goal that the AI maps to one of
 * these four. That round trip was removed: with only four possible answers, a
 * model call could never do more than a click, and it could not honour a goal
 * like "lose weight quickly" anyway — every goal here is deliberately gradual
 * (PRD §6 forbids extreme deficits), so asking for words then quietly
 * substituting a slower goal misled more than it helped.
 */
export function GoalPicker({ state }: { state: MacroState }) {
  const { setProfileDraft } = useMacroStore();
  const { pd } = state;

  const select = (goal: FitnessGoal) => setProfileDraft({ fitnessGoal: goal });

  return (
    <Card className="rounded-[18px] p-[22px]">
      <CardTitle className="mb-[5px]">Your goal</CardTitle>
      <p className="mb-3.5 text-[13px] text-muted-2">
        Targets are estimated from this. Every goal is a gradual one — we don&apos;t plan
        rapid weight change.
      </p>

      {/* role=radio requires an owning radiogroup for the roles to be valid. */}
      <div role="radiogroup" aria-label="Your goal" className="flex flex-col gap-2">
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
    </Card>
  );
}
