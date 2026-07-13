import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { pctOf } from "@/lib/nutrition";

export function MacroCard({
  label,
  color,
  consumed,
  target,
}: {
  label: string;
  color: string;
  consumed: number;
  target: number;
}) {
  const pct = pctOf(consumed, target);
  const over = consumed - target;
  const isOver = over > 0;

  // Status is carried by the text, not only the colour (PRD §22).
  const status = isOver ? `${over} g over target` : `${target - consumed} g remaining`;

  return (
    <Card className="rounded-[18px] px-5 py-[18px]">
      <div className="mb-3 flex items-center gap-2">
        <span
          aria-hidden
          className="size-[11px] rounded-full"
          style={{ background: color }}
        />
        <h3 className="text-[15px] font-semibold">{label}</h3>
        <span className="ml-auto text-xs text-muted-2">{pct}%</span>
      </div>

      <p className="display-tight text-2xl font-bold">
        {consumed}
        <span className="text-sm font-medium text-muted-2"> / {target} g</span>
      </p>

      <div className="mt-3">
        <ProgressBar pct={pct} color={color} label={`${label} progress`} />
      </div>

      <p
        className={`mt-2 text-[13px] font-semibold ${isOver ? "text-over" : "text-good"}`}
      >
        {status}
      </p>
    </Card>
  );
}
