import type { CollectionColumn, CollectionColumns } from "@arcanum/core";
import { type ReactNode, useState } from "react";

const LABELS: Record<CollectionColumn, string> = {
  name: "Card name",
  quantity: "Quantity",
  set: "Set",
  collectorNumber: "Collector number",
  finish: "Foil",
  condition: "Condition",
  language: "Language",
  binder: "Binder",
  binderType: "Binder type",
  purchasePrice: "Purchase price",
  purchaseCurrency: "Currency",
  scryfallId: "Scryfall ID",
  misprint: "Misprint",
  altered: "Altered",
  signed: "Signed",
  proxy: "Proxy",
};

const short = (text: string) =>
  text.length > 30 ? `${text.slice(0, 29)}…` : text;

/** Lets the player say what each column of their file holds. */
export function ColumnChoices({
  value: { hasHeader, at },
  firstRows: [first = [], second = []],
  open: startOpen,
  onChange,
  children,
}: {
  value: CollectionColumns;
  firstRows: string[][];
  open: boolean;
  onChange: (columns: CollectionColumns) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const options = first.map((cell, index) => {
    const name = (hasHeader && cell.trim()) || `Column ${index + 1}`;
    const example = (hasHeader ? second : first)[index]?.trim();
    return short(name) + (example ? ` (${short(example)})` : "");
  });
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Columns</summary>
      <label>
        <input
          type="checkbox"
          checked={hasHeader}
          onChange={(event) =>
            onChange({ hasHeader: event.target.checked, at })
          }
        />
        The first row has column names
      </label>
      <div className="columns">
        {(Object.entries(LABELS) as [CollectionColumn, string][]).map(
          ([column, label]) => (
            <label key={column}>
              {label}
              <select
                value={at[column] ?? ""}
                onChange={({ target }) => {
                  const { [column]: _old, ...rest } = at;
                  onChange({
                    hasHeader,
                    at:
                      target.value === ""
                        ? rest
                        : { ...rest, [column]: Number(target.value) },
                  });
                }}
              >
                <option value="">Not in this file</option>
                {options.map((option, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are known by their position
                  <option key={index} value={index}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ),
        )}
      </div>
      {children}
    </details>
  );
}
