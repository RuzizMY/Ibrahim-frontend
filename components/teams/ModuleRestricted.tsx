"use client";

// docs/TEAMS.md §6.5 — what a page shows instead of a raw 403 when the module is
// restricted and this member holds no grant. Used centrally: by AppLayout for the
// route's own module, and by QueryState for a `module_restricted` answer inside it.
import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { MODULE_NAMES } from "@/lib/module-routes";
import { MODULE_KEYS, type ModuleKey } from "@/lib/api/endpoints/teams";

export function ModuleRestricted({ module, className }: { module: string | null | undefined; className?: string }) {
  const name = module && (MODULE_KEYS as readonly string[]).includes(module) ? MODULE_NAMES[module as ModuleKey] : "this module";
  return (
    <EmptyState
      className={className}
      icon={<Lock />}
      title={`You don't have access to ${name}`}
      description="Ask a workspace admin or one of your team maintainers to grant your team access."
    />
  );
}
