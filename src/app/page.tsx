"use client";

import Link from "next/link";
import { CalorieHero } from "@/components/dashboard/CalorieHero";
import { MacroCard } from "@/components/dashboard/MacroCard";
import { MealEntry } from "@/components/dashboard/MealEntry";
import { RecommendationBlock } from "@/components/dashboard/RecommendationCard";
import { TodayMeals } from "@/components/dashboard/TodayMeals";
import { Card } from "@/components/ui/Card";
import { PageSkeleton } from "@/components/ui/EmptyState";
import { StorageBanner } from "@/components/ui/StorageBanner";
import { GOAL_LABELS, MACRO_COLORS, greeting, longDate } from "@/lib/format";
import { consumedOn } from "@/lib/nutrition";
import { useMacroStore } from "@/lib/store";

export default function DashboardPage() {
  const { state, dismissStorageError } = useMacroStore();

  if (!state) return <PageSkeleton />;

  const { profile, targets, meals } = state;

  if (!profile) {
    return (
      <Card className="animate-[--animate-rise-slow] px-8 py-11 text-center">
        <h1 className="display-tight mb-2.5 text-[26px] font-bold">
          Welcome — let&apos;s get set up
        </h1>
        <p className="mx-auto mb-[22px] max-w-[460px] text-base text-muted">
          Set up your profile to calculate estimated daily nutrition targets.
        </p>
        <Link
          href="/profile"
          className="inline-block cursor-pointer rounded-btn bg-accent px-[26px] py-[13px] text-[15px] font-semibold text-white shadow-[0_2px_0_var(--color-accent-dark)] hover:text-white"
        >
          Set up profile
        </Link>
      </Card>
    );
  }

  // Safe to read the clock here: this branch only ever renders on the client,
  // after the store has seeded (see the SSR note in store.tsx).
  const now = new Date();
  const consumed = consumedOn(meals, now);

  const todayMeals = meals
    .filter((m) => new Date(m.consumedAt).toDateString() === now.toDateString())
    .sort((a, b) => new Date(b.consumedAt).getTime() - new Date(a.consumedAt).getTime());

  const macros = [
    {
      label: "Protein",
      color: MACRO_COLORS.protein,
      consumed: consumed.protein,
      target: targets.proteinGrams,
    },
    {
      label: "Carbs",
      color: MACRO_COLORS.carbs,
      consumed: consumed.carbs,
      target: targets.carbohydrateGrams,
    },
    { label: "Fat", color: MACRO_COLORS.fat, consumed: consumed.fat, target: targets.fatGrams },
  ];

  return (
    <>
      <StorageBanner message={state.storageError} onDismiss={dismissStorageError} />

      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="display-tighter text-[30px] font-bold">{greeting(now.getHours())}</h1>
          <p className="text-[15px] text-muted">{longDate(now)}</p>
        </div>
        <p className="rounded-full bg-muted-surface px-3 py-1.5 text-[13px] text-muted-2">
          Goal: {GOAL_LABELS[profile.fitnessGoal]}
        </p>
      </div>

      <div className="my-5 grid grid-cols-1 gap-4">
        <CalorieHero consumed={consumed.calories} target={targets.calories} />

        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4">
          {macros.map((m) => (
            <MacroCard key={m.label} {...m} />
          ))}
        </div>
      </div>

      <MealEntry state={state} />
      <RecommendationBlock state={state} />
      <TodayMeals meals={todayMeals} />
    </>
  );
}
