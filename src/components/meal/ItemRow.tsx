"use client";

import type { DraftFoodItem } from "@/lib/types";

/** The shared column template for the header, item rows, and totals row. */
export const GRID_COLS = "grid-cols-[2.4fr_1.1fr_0.8fr_0.8fr_0.8fr_0.8fr_34px]";

// No width here on purpose — each field sets its own. Baking `w-full` into the
// shared class collides with the qty field's fixed width and collapses the unit input.
const CELL =
  "min-w-0 rounded-lg border border-item-field bg-input px-1.5 py-[7px] text-center text-[13px]";

export const MACRO_FIELDS = [
  { key: "calories", label: "Cal" },
  { key: "proteinGrams", label: "Protein" },
  { key: "carbohydrateGrams", label: "Carbs" },
  { key: "fatGrams", label: "Fat" },
] as const;

export type MacroField = (typeof MACRO_FIELDS)[number]["key"];

/**
 * One item as a row in the desktop grid. Every cell is an editable input.
 * Inputs are labelled with the item's name so a screen reader announces
 * "chicken, Protein" rather than a bare number.
 */
export function ItemRow({
  item,
  index,
  onField,
  onQty,
  onRemove,
}: {
  item: DraftFoodItem;
  index: number;
  onField: (patch: Partial<DraftFoodItem>) => void;
  onQty: (raw: string) => void;
  onRemove: () => void;
}) {
  const named = item.name.trim() || `item ${index + 1}`;

  return (
    <div
      className={`grid ${GRID_COLS} items-center gap-2 border-t border-item-line px-4 py-2.5`}
    >
      <div>
        <input
          value={item.name}
          onChange={(e) => onField({ name: e.target.value })}
          aria-label={`Food name for item ${index + 1}`}
          className="w-full rounded-lg border border-transparent bg-input px-2 py-[7px] text-sm font-medium"
        />
        {item.preparation && (
          <p className="px-2 text-[11px] text-muted-3">{item.preparation}</p>
        )}
      </div>

      <div className="flex min-w-0 gap-1">
        <input
          value={item.quantity}
          onChange={(e) => onQty(e.target.value)}
          inputMode="decimal"
          aria-label={`Qty of ${named}`}
          className={`${CELL} w-[46px] shrink-0`}
        />
        <input
          value={item.unit}
          onChange={(e) => onField({ unit: e.target.value })}
          aria-label={`Unit for ${named}`}
          className={`${CELL} w-full flex-1 text-left text-xs`}
        />
      </div>

      {MACRO_FIELDS.map((f) => (
        <input
          key={f.key}
          value={item[f.key]}
          onChange={(e) => onField({ [f.key]: e.target.value })}
          inputMode="numeric"
          aria-label={`${f.label} for ${named}`}
          className={`${CELL} w-full`}
        />
      ))}

      <button
        type="button"
        onClick={onRemove}
        title="Remove"
        aria-label={`Remove ${named}`}
        className="size-[30px] cursor-pointer rounded-lg border-none bg-transparent text-[17px] text-remove"
      >
        ×
      </button>
    </div>
  );
}
