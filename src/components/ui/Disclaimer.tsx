/** PRD §23. Required on profile, meal review, and reports. */
export const DISCLAIMER =
  "Nutrition values, daily targets, and meal recommendations are estimates for general wellness purposes. They are not medical advice and may not be appropriate for people with medical conditions, eating disorders, pregnancy, or specialized dietary needs.";

/** The boxed cream variant, used on Profile and Reports. */
export function DisclaimerPanel({ className = "" }: { className?: string }) {
  return (
    <p
      className={`rounded-xl border border-panel-line bg-panel px-[15px] py-3 text-[13px] leading-relaxed text-panel-text ${className}`}
    >
      {DISCLAIMER}
    </p>
  );
}

/** The quiet inline variant, used at the foot of the meal review screen. */
export function DisclaimerText({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs leading-relaxed text-muted-3 ${className}`}>{DISCLAIMER}</p>
  );
}
