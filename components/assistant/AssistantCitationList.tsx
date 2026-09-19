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
import { Pill } from "@/components/ops";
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
          <Pill className="max-w-72 gap-1.5 px-2 text-[11px] transition-colors duration-200 hover:border-border-strong hover:text-foreground">
            <Icon className="size-3 shrink-0 text-fg-subtle" />
            <span className="truncate">{citation.label}</span>
          </Pill>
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
