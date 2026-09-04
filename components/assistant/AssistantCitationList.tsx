"use client";

import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  Database,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  ShieldCheck,
  ScrollText,
  Waypoints,
} from "lucide-react";
import type { AssistantCitation } from "@/lib/api/endpoints/assistant";

/** Each citation opens the page the claim came from — the answer stays checkable. */
const ICONS = {
  log: ScrollText,
  trace: Waypoints,
  metric: Activity,
  alert: AlertTriangle,
  dashboard: LayoutDashboard,
  datasource: Database,
  model: BrainCircuit,
  document: FileText,
  case: LifeBuoy,
  audit: ShieldCheck,
} as const;

export function AssistantCitationList({ citations }: { citations: AssistantCitation[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {citations.map((citation, index) => {
        const Icon = ICONS[citation.kind] ?? FileText;
        const body = (
          <span className="inline-flex max-w-72 items-center gap-1.5 rounded-md border border-border/60 px-2 py-1 text-[11px] hover:bg-muted/50">
            <Icon className="h-3 w-3 shrink-0 text-muted-foreground" />
            <span className="truncate">{citation.label}</span>
          </span>
        );
        return citation.href ? (
          <Link key={`${citation.kind}-${citation.resourceId ?? index}`} href={citation.href} title={citation.excerpt}>
            {body}
          </Link>
        ) : (
          <span key={`${citation.kind}-${index}`} title={citation.excerpt}>
            {body}
          </span>
        );
      })}
    </div>
  );
}
