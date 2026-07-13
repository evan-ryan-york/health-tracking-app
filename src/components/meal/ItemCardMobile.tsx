"use client";

import { useId } from "react";
import { MACRO_FIELDS } from "./ItemRow";
import type { DraftFoodItem } from "@/lib/types";

const CELL =
  "w-full rounded-lg border border-item-field bg-input px-2 py-2 text-sm text-center";

/**
 * The mobile variant of an item. The desktop grid has a hard 620px minimum, and
 * PRD §21 says not to ship a horizontally scrolling table — so below `sm` each
 * item becomes a stacked card instead.
 */
export function ItemCardMobile({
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
  const baseId = useId();
  const named = item.name.trim() || `item ${index + 1}`;

  return (
    <div className="border-t border-item-line p-4">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <label htmlFor={`${baseId}-name`} className="sr-only">
            Food name for item {index + 1}
          </label>
          <input
            id={`${baseId}-name`}
            value={item.name}
            onChange={(e) => onField({ name: e.target.value })}
            className="w-full rounded-lg border border-item-field bg-input px-2 py-2 text-sm font-medium"
          />
          {item.preparation && (
            <p className="mt-1 px-1 text-[11px] text-muted-3">{item.preparation}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${named}`}
          className="size-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent text-[17px] text-remove"
        >
          ×
        </button>
      </div>

      {/* The visible labels are terse ("Qty", "Cal"), which in a stacked card leaves a
          screen reader with no idea which food they belong to. The sr-only suffix
          names the item, so the accessible name matches the desktop grid's exactly. */}
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor={`${baseId}-qty`} className="mb-1 block text-[11px] text-muted-2">
            Qty<span className="sr-only"> of {named}</span>
          </label>
          <input
            id={`${baseId}-qty`}
            value={item.quantity}
            onChange={(e) => onQty(e.target.value)}
            inputMode="decimal"
            className={CELL}
          />
        </div>

        <div>
          <label htmlFor={`${baseId}-unit`} className="mb-1 block text-[11px] text-muted-2">
            Unit<span className="sr-only"> for {named}</span>
          </label>
          <input
            id={`${baseId}-unit`}
            value={item.unit}
            onChange={(e) => onField({ unit: e.target.value })}
            className={CELL}
          />
        </div>

        {MACRO_FIELDS.map((f) => (
          <div key={f.key}>
            <label
              htmlFor={`${baseId}-${f.key}`}
              className="mb-1 block text-[11px] text-muted-2"
            >
              {f.label}
              <span className="sr-only"> for {named}</span>
            </label>
            <input
              id={`${baseId}-${f.key}`}
              value={item[f.key]}
              onChange={(e) => onField({ [f.key]: e.target.value })}
              inputMode="numeric"
              className={CELL}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
