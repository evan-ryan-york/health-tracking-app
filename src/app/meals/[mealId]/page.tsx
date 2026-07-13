"use client";

import { useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { MealEditor } from "@/components/meal/MealEditor";
import { PageSkeleton } from "@/components/ui/EmptyState";
import { useMacroStore } from "@/lib/store";

export default function EditMealPage() {
  const { mealId } = useParams<{ mealId: string }>();
  const router = useRouter();
  const { state, openMeal } = useMacroStore();

  const meal = state?.meals.find((m) => m.id === mealId);

  // Load the meal into the draft exactly once per id. Keying off "is the draft
  // empty?" instead would re-open the meal the moment saving clears the draft,
  // resurrecting it as a stale draft on the way out.
  const openedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!state) return;

    if (!meal) {
      router.replace("/"); // unknown id — nothing to edit
      return;
    }

    if (openedRef.current !== mealId) {
      openedRef.current = mealId;
      openMeal(mealId);
    }
  }, [state, meal, mealId, openMeal, router]);

  const draft = state?.draft;
  if (!draft || draft.id !== mealId) return <PageSkeleton />;

  return <MealEditor draft={draft} />;
}
