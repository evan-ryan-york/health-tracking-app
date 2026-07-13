import { clampPct } from "@/lib/nutrition";

/**
 * A progress bar. The width is clamped to 0..100 so an over-target day cannot
 * overflow its track, but callers still display the true, unclamped percentage
 * as text — the number must not lie just because the bar is full.
 */
export function ProgressBar({
  pct,
  color,
  height = 8,
  trackClassName = "bg-muted-surface",
  label,
}: {
  pct: number;
  /** A CSS color for the fill — usually a macro token. */
  color: string;
  height?: number;
  trackClassName?: string;
  /** Accessible name. Omit to hide the bar from assistive tech (when text nearby says the same). */
  label?: string;
}) {
  const width = clampPct(pct);

  const a11y = label
    ? ({
        role: "progressbar" as const,
        "aria-label": label,
        "aria-valuenow": width,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
      })
    : { "aria-hidden": true as const };

  return (
    <div
      {...a11y}
      className={`overflow-hidden rounded-full ${trackClassName}`}
      style={{ height }}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${width}%`, background: color }}
      />
    </div>
  );
}
