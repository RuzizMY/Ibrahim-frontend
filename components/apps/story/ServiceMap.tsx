"use client";

// docs/APPS.md "relationship map" — a small, readable service map, not a cloud
// topology: the path a request takes to this application, and what it calls.
// Each node is one health state and one fact, and opens its specialist module
// already scoped. The path is a row (it wraps on a phone); dependencies hang off
// the application node because they are a fan-out, not a step.

import { ArrowRight, Boxes, Globe, Network, Server, Share2, Shield, Users } from "lucide-react";
import { Frame, Meta, StatusDot } from "@/components/ops";
import { Evidence } from "@/components/apps/story/Evidence";
import type { ServiceMapNode } from "@/lib/api/endpoints/applications";
import type { LinkContext } from "@/lib/app-context";
import { cn } from "@/lib/utils";

const ICON: Record<ServiceMapNode["kind"], typeof Globe> = {
  visitor: Users,
  edge: Shield,
  hostname: Globe,
  router: Network,
  app: Server,
  workload: Boxes,
  cluster: Boxes,
  dependency: Share2,
};

/** Walk the edges from the visitor so the row reads in request order. */
function pathOf(nodes: ServiceMapNode[], edges: { from: string; to: string }[]): ServiceMapNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: ServiceMapNode[] = [];
  let at: string | undefined = "visitor";
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    const node = byId.get(at);
    if (node) out.push(node);
    at = edges.find((e) => e.from === at && byId.get(e.to)?.kind !== "dependency" && byId.get(e.to)?.kind !== "workload")?.to;
  }
  return out;
}

export function ServiceMap({
  nodes,
  edges,
  ctx,
}: {
  nodes: ServiceMapNode[];
  edges: { from: string; to: string }[];
  ctx: LinkContext;
}) {
  const path = pathOf(nodes, edges);
  const below = nodes.filter((n) => n.kind === "workload" || n.kind === "dependency");

  return (
    <Frame crumbs={["Service map"]} right={<Meta parts={["how a request reaches it, and what it calls"]} />}>
      <div className="space-y-3 rounded-lg border border-border bg-card p-4 surface-highlight">
        <div className="flex flex-wrap items-center gap-2">
          {path.map((n, i) => (
            <div key={n.id} className="flex items-center gap-2">
              {i > 0 && <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" />}
              <MapCard node={n} ctx={ctx} emphasis={n.kind === "app"} />
            </div>
          ))}
        </div>
        {below.length > 0 && (
          <div className="border-t border-border pt-3">
            <div className="mb-2 text-[11px] text-fg-subtle">Runs as · calls</div>
            <div className="flex flex-wrap gap-2">
              {below.map((n) => (
                <MapCard key={n.id} node={n} ctx={ctx} />
              ))}
            </div>
          </div>
        )}
      </div>
    </Frame>
  );
}

function MapCard({ node, ctx, emphasis }: { node: ServiceMapNode; ctx: LinkContext; emphasis?: boolean }) {
  const Icon = ICON[node.kind];
  return (
    <Evidence
      link={node.link}
      ctx={ctx}
      className={cn(
        "flex min-w-0 max-w-[220px] flex-col gap-0.5 rounded-md border border-border bg-elev-2 px-2.5 py-1.5 hover:no-underline hover:border-border-strong",
        emphasis && "bg-elev-3",
      )}
    >
      <span className="flex items-center gap-1.5 text-xs text-foreground">
        <Icon className="size-3.5 shrink-0 text-fg-subtle" />
        <span className="truncate">{node.label}</span>
        <StatusDot status={node.tone} className="ml-auto" />
      </span>
      <span className="truncate text-[11px] tabular-nums text-fg-subtle">{node.fact}</span>
    </Evidence>
  );
}
