import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { MEAL_ICONS, mealSummary, mealTypeLabel, timeOfDayLabel } from "@/lib/format";
import type { Meal } from "@/lib/types";

export function TodayMeals({ meals }: { meals: Meal[] }) {
  return (
    <section className="mt-[26px]">
      <h2 className="display-tight mb-3 text-[19px] font-bold">Today&apos;s meals</h2>

      {meals.length === 0 ? (
        <EmptyState>Describe your first meal or snack to begin tracking today.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {meals.map((meal) => (
            <li key={meal.id}>
              <Link
                href={`/meals/${meal.id}`}
                className="block rounded-card border border-line bg-surface px-[18px] py-4 text-ink transition-colors hover:border-accent hover:text-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-[11px]">
                    <span aria-hidden className="text-xl">
                      {MEAL_ICONS[meal.mealType]}
                    </span>
                    <div>
                      <p className="text-[15px] font-semibold">
                        {mealTypeLabel(meal.mealType)} · {timeOfDayLabel(meal.consumedAt)}
                      </p>
                      <p className="text-[13px] text-muted-2">
                        {mealSummary(meal.items.map((i) => i.name))}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="display-tight text-lg font-bold">
                      {meal.totalCalories}{" "}
                      <span className="text-xs font-medium text-muted-2">kcal</span>
                    </p>
                    <p className="text-xs text-muted-2">
                      P {meal.totalProteinGrams} · C {meal.totalCarbohydrateGrams} · F{" "}
                      {meal.totalFatGrams}
                    </p>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
