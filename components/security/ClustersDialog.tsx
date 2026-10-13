"use client";

// BURPSUITE Phase 5 — findings that are probably one mistake made on several
// endpoints. The grouping is the platform's and needs no model; a model can be
// asked to name each group's root cause. Selecting a group hands its findings
// to the list's bulk triage.
import { useEffect } from "react";
import { Layers, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Meta, Notice } from "@/components/ops";
import { useSecurityFindingClusters } from "@/hooks/api/useSecurity";
import { aiError } from "./AiAnalysis";
import { SECURITY_DIALOG_WIDE, SeverityPill } from "./shared";

export function ClustersDialog({
  targetId,
  targetName,
  onSelect,
  onClose,
}: {
  targetId?: string;
  targetName: (id: string) => string;
  /** hand a cluster's findings to the list, for one decision on all of them */
  onSelect: (findingIds: string[]) => void;
  onClose: () => void;
}) {
  const clusters = useSecurityFindingClusters();
  const { mutate } = clusters;
  // the plain grouping costs nothing, so it is there as the dialog opens; naming causes is asked for
  useEffect(() => mutate({ targetId }), [mutate, targetId]);

  const data = clusters.data;
  const named = data?.clusters.some((c) => c.ai);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Likely duplicates</DialogTitle>
          <DialogDescription>
            Unresolved findings of the same kind on several endpoints of one target — usually one mistake, fixed in one place.
          </DialogDescription>
        </DialogHeader>

        {clusters.isPending && !data && <p className="text-xs text-fg-subtle">Grouping…</p>}
        {clusters.error && !data && <p className="text-xs text-error">{aiError(clusters.error, "Could not group the findings")}</p>}
        {data && data.clusters.length === 0 && (
          <EmptyState className="py-8" icon={<Layers />} title="No duplicates found" description={`${data.findings} unresolved finding${data.findings === 1 ? "" : "s"}, each of its own kind.`} />
        )}
        {data && data.clusters.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                <span className="tabular-nums text-foreground">{data.clustered}</span> of <span className="tabular-nums">{data.findings}</span> unresolved findings fall into{" "}
                <span className="tabular-nums text-foreground">{data.clusters.length}</span> group{data.clusters.length === 1 ? "" : "s"}.
              </p>
              <Button variant="outline" size="sm" className="h-8 text-xs" disabled={clusters.isPending} onClick={() => mutate({ targetId, explain: true })}>
                {clusters.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
                {named ? "Name the causes again" : "Name the root causes"}
              </Button>
            </div>
            {data.aiError && <Notice tone="warn">The groups below are complete, but the assistant could not name their causes: {data.aiError}</Notice>}
            <ul className="space-y-2">
              {data.clusters.map((cluster) => (
                <li key={cluster.key} className="rounded-lg border border-border bg-elev-2 p-3.5">
                  <div className="flex items-start gap-3">
                    <SeverityPill severity={cluster.severity} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-foreground">{cluster.ai?.title ?? cluster.label}</p>
                      <Meta parts={[`${cluster.count} endpoints`, targetName(cluster.targetId), cluster.ai ? cluster.label : null]} />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0 text-xs"
                      onClick={() => {
                        onSelect(cluster.findingIds);
                        onClose();
                      }}
                    >
                      Select {cluster.count}
                    </Button>
                  </div>
                  {cluster.ai && (
                    <div className="mt-2 space-y-1 text-xs">
                      <p className="text-muted-foreground">{cluster.ai.rootCause}</p>
                      <p className="text-foreground">
                        <span className="text-fg-subtle">One fix: </span>
                        {cluster.ai.fix}
                      </p>
                    </div>
                  )}
                  <p className="mt-2 truncate font-mono text-[11px] text-fg-subtle" title={cluster.endpoints.join("\n")}>
                    {cluster.endpoints.slice(0, 4).join(" · ")}
                    {cluster.count > 4 ? ` · +${cluster.count - 4} more` : ""}
                  </p>
                </li>
              ))}
            </ul>
            {data.modelName && <Meta parts={["Root causes are AI-generated", data.modelName, "the grouping itself is not"]} />}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
