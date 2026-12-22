"use client";

// CSV + "Open in Sheet" pair for the result grids. The rows are pulled through
// `getResult` at click time, so a grid that repaints on every keystroke does not
// rebuild an export payload it may never use.

import { Download, Grid3x3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { downloadCsv, openInSheet, type ResultSet } from "@/lib/sheet-export";

export function ResultExportButtons({
  getResult,
  disabled,
  compact,
  className,
}: {
  /** Null / no rows → the click is a no-op with an explanatory toast. */
  getResult: () => ResultSet | null;
  disabled?: boolean;
  /** h-6 buttons for the dense table strips (ES Discover). */
  compact?: boolean;
  className?: string;
}) {
  const h = compact ? "h-6" : "h-7";

  const resolve = (): ResultSet | null => {
    const set = getResult();
    if (!set || set.rows.length === 0 || set.fields.length === 0) {
      toast.info("Nothing to export — this view has no rows.");
      return null;
    }
    return set;
  };

  return (
    <div className={`flex items-center gap-1 ${className ?? ""}`}>
      <Button
        variant="ghost"
        size="sm"
        className={`${h} px-2 text-xs gap-1 shrink-0 text-muted-foreground hover:text-foreground`}
        disabled={disabled}
        onClick={() => {
          const set = resolve();
          if (set) downloadCsv(set);
        }}
        title="Download these rows as CSV (opens in Excel)"
      >
        <Download className="size-3.5 text-fg-subtle" />
        CSV
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={`${h} px-2 text-xs gap-1 shrink-0 text-muted-foreground hover:text-foreground`}
        disabled={disabled}
        onClick={() => {
          const set = resolve();
          if (!set) return;
          try {
            openInSheet(set);
          } catch {
            toast.error("Result too large to open in a sheet — export CSV instead.");
          }
        }}
        title="Open these rows in a spreadsheet with formulas"
      >
        <Grid3x3 className="size-3.5 text-fg-subtle" />
        Sheet
      </Button>
    </div>
  );
}
