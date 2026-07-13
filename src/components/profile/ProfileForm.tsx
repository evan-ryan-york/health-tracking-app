"use client";

import { Card, CardTitle } from "@/components/ui/Card";
import { Field, Label, SelectField } from "@/components/ui/Field";
import { useMacroStore } from "@/lib/store";
import type { MacroState } from "@/lib/store";
import type { ActivityLevel, MeasurementSystem, Sex } from "@/lib/types";

const ACTIVITY_LEVELS: { value: ActivityLevel; label: string }[] = [
  { value: "sedentary", label: "Sedentary — little exercise" },
  { value: "lightly_active", label: "Lightly active — 1–3 days/wk" },
  { value: "moderately_active", label: "Moderately active — 3–5 days/wk" },
  { value: "very_active", label: "Very active — 6–7 days/wk" },
];

const UNITS: { value: MeasurementSystem; label: string }[] = [
  { value: "metric", label: "Metric" },
  { value: "imperial", label: "Imperial" },
];

export function ProfileForm({ state }: { state: MacroState }) {
  const { setProfileDraft, setUnit } = useMacroStore();
  const { pd, unit, profileErrors } = state;

  const isImperial = unit === "imperial";

  // Imperial spreads height across two inputs, so its error lives on the group
  // rather than on a Field. Both halves point at the one message.
  const heightErrorId = "pf-height-error";
  const heightInvalid = profileErrors.height ? true : undefined;
  const heightDescribedBy = profileErrors.height ? heightErrorId : undefined;
  const heightBorder = profileErrors.height ? "border-error-text" : "border-line";

  return (
    <Card className="rounded-[18px] p-[22px]">
      <CardTitle className="mb-4">About you</CardTitle>

      <div className="mb-4">
        <Label>Measurement system</Label>
        {/* Switching converts what is already entered rather than clearing it. */}
        <div
          role="radiogroup"
          aria-label="Measurement system"
          className="inline-flex rounded-field bg-muted-surface p-[3px]"
        >
          {UNITS.map((u) => {
            const active = unit === u.value;
            return (
              <button
                key={u.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setUnit(u.value)}
                className={`cursor-pointer rounded-lg border-none px-4 py-[7px] text-[13px] font-semibold ${
                  active
                    ? "bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,.08)]"
                    : "bg-transparent text-muted"
                }`}
              >
                {u.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3.5">
        <Field
          label="Age"
          value={pd.age}
          onChange={(e) => setProfileDraft({ age: e.target.value })}
          inputMode="numeric"
          error={profileErrors.age}
        />

        <SelectField
          label="Sex (for calc)"
          value={pd.sex}
          onChange={(e) => setProfileDraft({ sex: e.target.value as Sex })}
        >
          <option value="female">Female</option>
          <option value="male">Male</option>
        </SelectField>

        <Field
          label={`Weight (${isImperial ? "lb" : "kg"})`}
          value={pd.weight}
          onChange={(e) => setProfileDraft({ weight: e.target.value })}
          inputMode="decimal"
          error={profileErrors.weight}
        />

        <div>
          <Label htmlFor={isImperial ? "pf-height-ft" : "pf-height-cm"}>
            Height ({isImperial ? "ft / in" : "cm"})
          </Label>

          {isImperial ? (
            <div className="flex gap-1.5">
              <input
                id="pf-height-ft"
                value={pd.heightFt}
                onChange={(e) => setProfileDraft({ heightFt: e.target.value })}
                inputMode="numeric"
                placeholder="ft"
                aria-label="Height, feet"
                aria-invalid={heightInvalid}
                aria-describedby={heightDescribedBy}
                className={`w-full rounded-field border-[1.5px] ${heightBorder} bg-input px-2 py-2.5 text-center text-[15px]`}
              />
              <input
                id="pf-height-in"
                value={pd.heightIn}
                onChange={(e) => setProfileDraft({ heightIn: e.target.value })}
                inputMode="numeric"
                placeholder="in"
                aria-label="Height, inches"
                aria-invalid={heightInvalid}
                aria-describedby={heightDescribedBy}
                className={`w-full rounded-field border-[1.5px] ${heightBorder} bg-input px-2 py-2.5 text-center text-[15px]`}
              />
            </div>
          ) : (
            <input
              id="pf-height-cm"
              value={pd.heightCm}
              onChange={(e) => setProfileDraft({ heightCm: e.target.value })}
              inputMode="decimal"
              aria-invalid={heightInvalid}
              aria-describedby={heightDescribedBy}
              className={`w-full rounded-field border-[1.5px] ${heightBorder} bg-input px-3 py-2.5 text-[15px]`}
            />
          )}

          {profileErrors.height && (
            <p id={heightErrorId} role="alert" className="mt-1.5 text-[13px] text-error-text">
              {profileErrors.height}
            </p>
          )}
        </div>
      </div>

      <SelectField
        label="Activity level"
        className="mt-3.5"
        value={pd.activityLevel}
        onChange={(e) => setProfileDraft({ activityLevel: e.target.value as ActivityLevel })}
      >
        {ACTIVITY_LEVELS.map((a) => (
          <option key={a.value} value={a.value}>
            {a.label}
          </option>
        ))}
      </SelectField>

      <Field
        label="Dietary preferences or exclusions"
        className="mt-3.5"
        value={pd.diet}
        onChange={(e) => setProfileDraft({ diet: e.target.value })}
        placeholder="e.g. vegetarian, no shellfish, dairy-free"
      />
    </Card>
  );
}
