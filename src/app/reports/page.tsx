"use client";

import { DayCard } from "@/components/reports/DayCard";
import { SummaryTiles } from "@/components/reports/SummaryTiles";
import { DisclaimerPanel } from "@/components/ui/Disclaimer";
import { EmptyState, PageSkeleton } from "@/components/ui/EmptyState";
import { buildReport } from "@/lib/reports";
import { useMacroStore } from "@/lib/store";

export default function ReportsPage() {
  const { state } = useMacroStore();

  if (!state) return <PageSkeleton />;

  const { days, summary } = buildReport(state.meals, state.targets, new Date());

  return (
    <>
      <h1 className="display-tighter text-[28px] font-bold">Reports</h1>
      <p className="mt-1 mb-1.5 text-sm text-muted">
        Target vs. actual by day. Neutral by design — no scores, no judgment.
      </p>
      <DisclaimerPanel className="mt-3 mb-[22px]" />

      {days.length === 0 ? (
        <EmptyState className="p-[34px]">
          Nutrition history will appear after you log meals.
        </EmptyState>
      ) : (
        <>
          <SummaryTiles summary={summary} targets={state.targets} />
          <ul className="flex flex-col gap-3.5">
            {days.map((day) => (
              <DayCard key={day.key} day={day} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
