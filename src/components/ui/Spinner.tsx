/**
 * The inline loading spinner that sits inside a busy button.
 * Decorative — the button's label already announces the busy state.
 */
export function Spinner({
  size = 14,
  tone = "onAccent",
}: {
  size?: number;
  tone?: "onAccent" | "onLight";
}) {
  const border =
    tone === "onAccent"
      ? "border-white/40 border-t-white"
      : "border-ink/25 border-t-ink";

  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-[--animate-spin-fast] rounded-full border-2 ${border} align-[-2px]`}
      style={{ width: size, height: size }}
    />
  );
}
