"use client";

import { createContext, useContext, type ComponentProps } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";

/**
 * Every rule editor draws its own drawer, so it can be opened on its own (edit a
 * rule, "Alert on this search"). Inside the New alert rule drawer it is step 2 of
 * the SAME drawer instead: this context tells the editor's frame to render inline
 * rather than open a second sheet over the first.
 */
const EmbeddedRuleSheet = createContext(false);

export function EmbeddedRuleSheetProvider({ children }: { children: React.ReactNode }) {
  return <EmbeddedRuleSheet.Provider value={true}>{children}</EmbeddedRuleSheet.Provider>;
}

export function useRuleSheetEmbedded(): boolean {
  return useContext(EmbeddedRuleSheet);
}

/** `Sheet`, or nothing when the editor already sits inside a drawer. */
export function RuleSheet(props: ComponentProps<typeof Sheet>) {
  const embedded = useRuleSheetEmbedded();
  if (embedded) return <>{props.children}</>;
  return <Sheet {...props} />;
}

/** `SheetContent`, or the same column laid out inline in the host drawer. */
export function RuleSheetContent({ children, ...props }: ComponentProps<typeof SheetContent>) {
  const embedded = useRuleSheetEmbedded();
  if (embedded) return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
  return <SheetContent {...props}>{children}</SheetContent>;
}
