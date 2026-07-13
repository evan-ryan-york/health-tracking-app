"use client";

import { GoalPicker } from "@/components/profile/GoalPicker";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { TargetsPreview } from "@/components/profile/TargetsPreview";
import { Button } from "@/components/ui/Button";
import { DisclaimerPanel } from "@/components/ui/Disclaimer";
import { PageSkeleton } from "@/components/ui/EmptyState";
import { computeTargets, livePreviewProfile } from "@/lib/nutrition";
import { useMacroStore } from "@/lib/store";

export default function ProfilePage() {
  const { state, saveProfile } = useMacroStore();

  if (!state) return <PageSkeleton />;

  // The preview tracks the form, not the saved profile, so the targets move as
  // the user types. An incomplete form previews as null — there is no honest
  // target to show until we know who we are computing for.
  const preview = livePreviewProfile(state.pd, state.unit);
  const previewTargets = preview && computeTargets(preview);

  return (
    <>
      <h1 className="display-tighter text-[28px] font-bold">Your profile</h1>
      <p className="mt-1 mb-1.5 text-sm text-muted">
        Used to estimate your daily targets. We only ask for what&apos;s needed.
      </p>
      <DisclaimerPanel className="mt-3 mb-[22px]" />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] items-start gap-[22px]">
        <ProfileForm state={state} />

        <div className="flex flex-col gap-[22px]">
          <GoalPicker state={state} />
          <TargetsPreview targets={previewTargets} />
          <Button onClick={saveProfile} className="w-full py-3.5">
            {state.profileSaved ? "Save profile" : "Create profile & see targets"}
          </Button>
        </div>
      </div>
    </>
  );
}
