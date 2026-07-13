import { Card } from "@/components/ui/Card";
import type { ReportSummary } from "@/lib/reports";
import type { NutritionTargets } from "@/lib/types";

export function SummaryTiles({
  summary,
  targets,
}: {
  summary: ReportSummary;
  targets: NutritionTargets;
}) {
  const tiles = [
    { label: "Days logged", value: `${summary.daysLogged}`, sub: "in history" },
    { label: "Avg calories", value: `${summary.avgCalories}`, sub: `target ${targets.calories}` },
    {
      label: "Avg protein",
      value: `${summary.avgProtein} g`,
      sub: `target ${targets.proteinGrams} g`,
    },
    {
      label: "Within range",
      value: `${summary.withinRange}/${summary.daysLogged}`,
      sub: "calorie days",
    },
  ];

  return (
    <dl className="mb-[22px] grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3.5">
      {tiles.map((t) => (
        <Card key={t.label} className="rounded-[15px] px-[18px] py-4">
          <dt className="text-xs text-muted-2">{t.label}</dt>
          <dd className="display-tight mt-[3px] text-[23px] font-bold">{t.value}</dd>
          <dd className="mt-0.5 text-xs text-muted-2">{t.sub}</dd>
        </Card>
      ))}
    </dl>
  );
}
