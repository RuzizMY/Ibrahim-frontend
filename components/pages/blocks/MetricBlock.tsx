"use client";

import { useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { usePageBlockContext } from "./context";

/**
 * A KPI tile. The inline content is the tile's label (so it stays searchable
 * and survives a downgrade to a paragraph); `props.label` is the fallback shown
 * as placeholder. `value` is `number | null` — null means "not measured yet",
 * which the template fixtures write.
 */
export const MetricBlock = createReactBlockSpec(
  {
    type: "metric",
    content: "inline",
    propSchema: {
      label: { default: "" },
      // optional (no default) so a stored `null` round-trips as null and an
      // absent key stays absent — a default would rewrite every fixture block
      value: { default: undefined, type: "number" },
      unit: { default: undefined, type: "string" },
    },
  },
  {
    render: function Metric({ block, editor, contentRef }) {
      const { editable } = usePageBlockContext();
      const { value, unit, label } = block.props;
      const hasValue = typeof value === "number" && Number.isFinite(value);

      // null = not editing, so the inputs show the stored props (which a
      // remote reload or undo can change underneath)
      const [draft, setDraft] = useState<string | null>(null);
      const [unitDraft, setUnitDraft] = useState<string | null>(null);

      const commitValue = () => {
        if (draft === null) return;
        const trimmed = draft.trim();
        setDraft(null);
        const next = trimmed === "" ? null : Number(trimmed);
        if (next !== null && !Number.isFinite(next)) return;
        if (next === (hasValue ? value : null)) return;
        // null is a legitimate stored value ("not measured"); the prop type says number
        editor.updateBlock(block, { props: { value: next as number } });
      };
      const commitUnit = () => {
        if (unitDraft === null) return;
        const next = unitDraft.trim();
        setUnitDraft(null);
        if (next === (unit ?? "")) return;
        editor.updateBlock(block, { props: { unit: next } });
      };

      return (
        <div className="w-full max-w-xs rounded-lg border border-border/60 bg-card px-4 py-3">
          <div className="flex items-baseline gap-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {(!Array.isArray(block.content) || block.content.length === 0) && (
              <span contentEditable={false} className="shrink-0 opacity-60">
                {label || "Metric"}
              </span>
            )}
            <div ref={contentRef} className="min-w-0 flex-1" />
          </div>
          <div contentEditable={false} className="mt-1 flex items-baseline gap-1.5">
            {editable ? (
              <>
                <input
                  value={draft ?? (hasValue ? String(value) : "")}
                  inputMode="decimal"
                  placeholder="—"
                  aria-label="Metric value"
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitValue}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  className="w-full min-w-0 bg-transparent text-3xl font-semibold tabular-nums text-foreground outline-none placeholder:text-muted-foreground/50"
                />
                <input
                  value={unitDraft ?? unit ?? ""}
                  placeholder="unit"
                  aria-label="Metric unit"
                  onChange={(e) => setUnitDraft(e.target.value)}
                  onBlur={commitUnit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  className="w-20 shrink-0 bg-transparent text-right text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/40"
                />
              </>
            ) : (
              <>
                <span className="text-3xl font-semibold tabular-nums text-foreground">
                  {hasValue ? value.toLocaleString() : "—"}
                </span>
                {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
              </>
            )}
          </div>
        </div>
      );
    },
  },
);
