import { clampPct, pctOf } from "@/lib/nutrition";

export function CalorieHero({ consumed, target }: { consumed: number; target: number }) {
  const pct = pctOf(consumed, target); // unclamped — the number must tell the truth
  const over = consumed - target;
  const isOver = over > 0;

  return (
    <section
      aria-label="Calories"
      className="rounded-card-lg bg-linear-[135deg,var(--color-cal),#B04E2C] px-7 py-[26px] text-white shadow-[0_8px_24px_rgba(192,90,52,0.22)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h2 className="text-[13px] tracking-[0.08em] uppercase opacity-[0.82]">
            Calories {isOver ? "over" : "remaining"}
          </h2>
          <p className="display-tight mt-1.5 text-[52px] leading-none font-bold">
            {isOver ? `${over} over` : `${target - consumed} left`}
          </p>
          <p className="mt-1.5 text-sm opacity-85">
            {consumed} of {target} kcal consumed
          </p>
        </div>

        <div className="min-w-[120px] text-right">
          <p className="display-tight text-[34px] font-bold">{pct}%</p>
          <p className="text-[13px] opacity-[0.82]">of target</p>
        </div>
      </div>

      <div className="mt-[18px] h-[9px] overflow-hidden rounded-full bg-white/25">
        <div
          className="h-full rounded-full bg-white"
          style={{ width: `${clampPct(pct)}%` }}
        />
      </div>
    </section>
  );
}
