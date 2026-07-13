import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { ReportDay, ReportRow } from "@/lib/reports";

const VARIANCE_TONE: Record<ReportRow["varianceTone"], string> = {
  good: "text-good",
  over: "text-over",
  muted: "text-muted-2",
};

export function DayCard({ day }: { day: ReportDay }) {
  return (
    <Card as="li" className="rounded-card px-5 py-[18px]">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="display-tight text-base font-bold">{day.dateLabel}</h2>
        {/* The badge carries text, not just colour (PRD §22). */}
        <span
          className={`rounded-full px-[11px] py-1 text-xs font-semibold ${day.status.badgeClass}`}
        >
          {day.status.label}
        </span>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
        {day.rows.map((row) => (
          <div key={row.label}>
            <p className="mb-[5px] flex items-center gap-1.5 text-xs text-muted-2">
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ background: row.color }}
              />
              {row.label}
            </p>

            <div className="mb-[5px]">
              <ProgressBar pct={row.barPct} color={row.color} height={7} />
            </div>

            <p className="text-[13px]">
              <span className="font-bold">{row.consumed}</span>
              <span className="text-muted-2">
                {" "}
                / {row.target} {row.unit}
              </span>
            </p>
            <p className={`text-xs font-semibold ${VARIANCE_TONE[row.varianceTone]}`}>
              {row.varianceLabel}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
