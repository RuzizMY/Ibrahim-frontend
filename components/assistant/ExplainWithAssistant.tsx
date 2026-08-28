"use client";

import { useCallback } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AssistantScopePanel } from "./AssistantScopePanel";
import type { AssistantScope } from "@/lib/api/endpoints/assistant";
import { useLayoutStore } from "@/lib/store";

/**
 * PLAN_9 N7 — the contextual entry point.
 *
 * Every "Explain this" on the platform opens the same drawer, with the subject it
 * was pressed on. The scope is the whole payload: the server turns it into a tool
 * subset, a retrieval pass and a first read, so a page never has to assemble a
 * prompt or hand the assistant a pre-baked description of its own data.
 */
export function useAssistantDrawer() {
  const setRightPanel = useLayoutStore((state) => state.setRightPanel);
  return useCallback(
    (scope: AssistantScope, opts?: { seed?: string; title?: string }) => {
      setRightPanel(opts?.title ?? "Ask the assistant", <AssistantScopePanel scope={scope} seed={opts?.seed} />);
    },
    [setRightPanel],
  );
}

export function ExplainWithAssistant({
  scope,
  seed,
  label = "Explain this",
  variant = "outline",
  size = "sm",
  className,
  iconOnly,
}: {
  scope: AssistantScope;
  /** the question this button is really asking — offered first in the drawer */
  seed?: string;
  label?: string;
  variant?: "outline" | "ghost" | "default";
  size?: "sm" | "default" | "icon";
  className?: string;
  /** for dense toolbars where a label would not fit */
  iconOnly?: boolean;
}) {
  const open = useAssistantDrawer();
  return (
    <Button
      variant={variant}
      size={iconOnly ? "icon" : size}
      className={className}
      title={label}
      onClick={() => open(scope, { seed })}
    >
      <Sparkles className={iconOnly ? "h-4 w-4" : "mr-1.5 h-3.5 w-3.5"} />
      {!iconOnly && label}
    </Button>
  );
}
