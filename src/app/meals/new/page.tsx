"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { MealEditor } from "@/components/meal/MealEditor";
import { PageSkeleton } from "@/components/ui/EmptyState";
import { useMacroStore } from "@/lib/store";

/**
 * The review screen for a brand-new, never-saved estimate. Reachable only by
 * running an estimate — landing here directly (or after a refresh, which wipes
 * the in-memory draft) sends the user back to the dashboard.
 */
export default function NewMealPage() {
  const router = useRouter();
  const { state } = useMacroStore();

  const draft = state?.draft;
  // A draft with an id belongs to /meals/[mealId], not here.
  const isNewDraft = draft != null && draft.id === null;

  useEffect(() => {
    if (state && !isNewDraft) router.replace("/");
  }, [state, isNewDraft, router]);

  if (!draft || !isNewDraft) return <PageSkeleton />;

  return <MealEditor draft={draft} />;
}
