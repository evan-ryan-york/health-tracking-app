"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import type { ClarifyRow } from "@/lib/types";

/**
 * The one permitted round of clarification (PRD §9). Every question is optional —
 * skipping falls back to standard servings — and this round never repeats.
 */
export function ClarificationPanel({
  rows,
  busy,
  onAnswer,
  onEstimate,
  onSkip,
}: {
  rows: ClarifyRow[];
  busy: boolean;
  onAnswer: (index: number, answer: string) => void;
  onEstimate: () => void;
  onSkip: () => void;
}) {
  const baseId = useId();

  return (
    <section
      aria-label="Clarifying questions"
      className="mt-4 animate-[--animate-rise] rounded-[15px] border border-panel-line bg-panel p-[18px]"
    >
      <h3 className="mb-1 flex items-center gap-2 font-semibold">
        <span
          aria-hidden
          className="inline-flex size-[22px] items-center justify-center rounded-[7px] bg-amber text-[13px] text-white"
        >
          ?
        </span>
        A few details would sharpen the estimate
      </h3>
      <p className="mt-1 mb-3.5 text-[13px] text-muted">
        Answer what you can — skip anything and we&apos;ll use standard servings.
      </p>

      {rows.map((row, i) => {
        const id = `${baseId}-q${i}`;
        return (
          <div key={id} className="mb-3">
            <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
              {row.text}
            </label>
            <input
              id={id}
              value={row.answer}
              onChange={(e) => onAnswer(i, e.target.value)}
              placeholder="Optional"
              className="w-full rounded-field border-[1.5px] border-line bg-surface px-3 py-2.5 text-sm"
            />
          </div>
        );
      })}

      <div className="mt-1.5 flex flex-wrap gap-2.5">
        <Button onClick={onEstimate} busy={busy}>
          Estimate now
        </Button>
        <Button variant="secondary" size="sm" onClick={onSkip} disabled={busy}>
          Skip &amp; use standard servings
        </Button>
      </div>
    </section>
  );
}
