import { MACRO_COLORS } from "@/lib/format";
import type { NutritionTargets } from "@/lib/types";

/**
 * The dark targets card. It recomputes from the *unsaved* form values, so the
 * numbers move as the user types.
 *
 * `targets` is null until the form holds enough of a person to compute from.
 * Showing zeros — or worse, numbers derived from stand-in values — would read as
 * a real answer, so the card asks for what it is missing instead.
 */
export function TargetsPreview({ targets }: { targets: NutritionTargets | null }) {
  const rows = targets && [
    { label: "Calories", value: targets.calories, unit: "kcal", color: MACRO_COLORS.calories },
    { label: "Protein", value: targets.proteinGrams, unit: "g", color: MACRO_COLORS.protein },
    { label: "Carbs", value: targets.carbohydrateGrams, unit: "g", color: MACRO_COLORS.carbs },
    { label: "Fat", value: targets.fatGrams, unit: "g", color: MACRO_COLORS.fat },
  ];

  return (
    <section
      aria-label="Estimated daily targets"
      aria-live="polite"
      className="rounded-[18px] bg-linear-[135deg,var(--color-ink),#3A322A] p-[22px] text-white"
    >
      <h2 className="display-tight mb-[3px] text-[17px] font-bold">Estimated daily targets</h2>
      <p className="mb-4 text-xs text-white/60">General estimates — may not suit every person.</p>

      {rows ? (
        <dl className="grid grid-cols-2 gap-3.5">
          {rows.map((r) => (
            <div key={r.label}>
              <dt className="flex items-center gap-1.5 text-xs text-white/[0.62]">
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ background: r.color }}
                />
                {r.label}
              </dt>
              <dd className="display-tight mt-0.5 text-[28px] font-bold">
                {r.value}
                <span className="text-[13px] font-medium text-white/55"> {r.unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rounded-[11px] border border-dashed border-white/25 px-4 py-6 text-center text-sm text-white/70">
          Enter your age, weight and height to see your estimated targets.
        </p>
      )}
    </section>
  );
}
