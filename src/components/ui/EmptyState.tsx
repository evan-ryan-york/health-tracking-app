import type { ReactNode } from "react";

/** The dashed-border empty state used for "no meals today" and "no report data". */
export function EmptyState({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-card border border-dashed border-dash-line bg-surface p-[30px] text-center text-[15px] text-muted-2 ${className}`}
    >
      {children}
    </div>
  );
}

/** A skeleton shown while the store seeds on the client. */
export function PageSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-[--animate-pulse-soft] space-y-4"
    >
      <span className="sr-only">Loading…</span>
      <div className="h-24 rounded-card-lg bg-muted-surface" aria-hidden />
      <div className="h-40 rounded-card-lg bg-muted-surface" aria-hidden />
      <div className="h-52 rounded-card-lg bg-muted-surface" aria-hidden />
    </div>
  );
}
