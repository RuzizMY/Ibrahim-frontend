"use client";

// NOTION.md §8 — publish a case as a postmortem page. One way: nothing on the page
// syncs back. The dialog shows exactly what will be written BEFORE anything leaves
// Ibrahim, because a Notion page is shared wider than the case it came from.
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { CasePostmortemState } from "@/lib/api/endpoints/trackers";
import { useCasePostmortem, usePostmortemPreview, usePublishPostmortem } from "@/hooks/api/useTrackers";
import { timeAgo } from "@/components/support/shared";

function PostmortemDialog({
  open,
  onOpenChange,
  caseId,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  state: CasePostmortemState;
}) {
  // a connector that already holds this case's page comes first: re-publish is the likely intent
  const publishedOn = state.published[0]?.connectorId;
  const [connectorId, setConnectorId] = useState(publishedOn ?? state.connectors.find((c) => c.configured)?.id ?? state.connectors[0]?.id ?? "");
  const preview = usePostmortemPreview(caseId, connectorId, open);
  const publish = usePublishPostmortem();

  const existing = state.published.find((p) => p.connectorId === connectorId);
  const connector = state.connectors.find((c) => c.id === connectorId);

  const submit = async () => {
    try {
      const res = await publish.mutateAsync({ caseId, connectorId });
      toast.success(
        res.republished
          ? res.keptHumanBlocks > 0
            ? "Re-published — what people added in Notion was kept"
            : "Postmortem re-published"
          : "Postmortem published",
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not publish the postmortem");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existing ? "Re-publish postmortem" : "Publish postmortem"}</DialogTitle>
          <DialogDescription>
            {existing
              ? "Replaces what Ibrahim wrote on the page. Anything people added in Notion is kept."
              : "Writes this case up as a Notion page. The customer conversation, request details and screenshots are never included."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {state.connectors.length > 1 && (
            <div className="space-y-1.5">
              <Label>Notion workspace</Label>
              <Select value={connectorId} onValueChange={(v) => setConnectorId(v ?? "")}>
                <SelectTrigger className="w-full text-sm">
                  <SelectValue>{(v: string) => state.connectors.find((c) => c.id === v)?.name ?? "Pick one"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {state.connectors.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} {!c.configured && <span className="text-fg-subtle">no destination set</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {connector && !connector.configured && (
            <Notice tone="warn">
              {connector.name} has no postmortem destination.{" "}
              <Link href="/settings?tab=trackers" className="underline underline-offset-2">
                Set a parent page or database
              </Link>{" "}
              on the connector first.
            </Notice>
          )}

          {preview.isLoading ? (
            <p className="text-xs text-fg-subtle">Building the preview…</p>
          ) : preview.error ? (
            <Notice tone="error">{isApiError(preview.error) ? preview.error.message : "Could not build the preview"}</Notice>
          ) : preview.data ? (
            <>
              <p className="text-[11px] text-fg-subtle">
                {preview.data.options.includeInternalNotes ? "Includes internal notes" : "No internal notes"} ·{" "}
                {preview.data.options.includeCustomerName ? "names the customer" : "customer not named"} · root cause left for the team
              </p>
              <div className="rounded-md border border-border bg-elev-2">
                <p className="border-b border-border px-3 py-2 text-xs font-medium text-foreground">{preview.data.title}</p>
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
                  {preview.data.markdown}
                </pre>
              </div>
            </>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!connector?.configured || !preview.data || publish.isPending} className="gap-1.5">
            {publish.isPending && <Loader2 className="size-3.5 animate-spin" />}
            {existing ? "Re-publish" : "Publish to Notion"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The case card's postmortem line. Renders nothing until a Notion connector exists. */
export function PostmortemRow({ caseId }: { caseId: string }) {
  const state = useCasePostmortem(caseId);
  const [open, setOpen] = useState(false);
  const data = state.data;
  if (!data || (data.connectors.length === 0 && data.published.length === 0)) return null;

  return (
    <div className="mt-3 space-y-1.5 border-t border-border pt-3">
      {data.published.map((p) => (
        <div key={p.id} className="flex items-center gap-2 text-xs">
          <FileText className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
          <a href={p.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-foreground hover:underline" title={p.title}>
            Postmortem
          </a>
          <span className="shrink-0 text-[11px] text-fg-subtle">
            {p.publishedAt ? `published ${timeAgo(p.publishedAt)}` : "published"}
            {p.version > 1 ? ` · v${p.version}` : ""}
          </span>
          <a href={p.url} target="_blank" rel="noreferrer" className="shrink-0 text-fg-subtle hover:text-foreground" title={`Open in ${p.connectorName}`}>
            <ExternalLink className="size-3" />
          </a>
        </div>
      ))}
      {data.connectors.length > 0 && (
        <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" onClick={() => setOpen(true)}>
          <FileText className="size-3.5" />
          {data.published.length > 0 ? "Re-publish postmortem" : "Publish postmortem"}
        </Button>
      )}
      {/* mounted only while open, so the preview is built from the case as it is now */}
      {open && <PostmortemDialog open onOpenChange={setOpen} caseId={caseId} state={data} />}
    </div>
  );
}
