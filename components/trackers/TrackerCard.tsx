"use client";

// TRACKER_SYNC.md §6.2 — the case's tracker card: every linked record as a row,
// plus Create and Link. The rows render the SNAPSHOT the server stored, so the card
// draws without calling the tracker; Refresh is the one action that does.
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Link2, Plus, RefreshCw, Ticket, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice, Panel, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { TrackerLink } from "@/lib/api/endpoints/trackers";
import {
  useCaseTrackerLinks,
  useRefreshTrackerLink,
  useTrackerConnectors,
  useUnlinkTrackerRecord,
} from "@/hooks/api/useTrackers";
import { timeAgo } from "@/components/support/shared";
import { RECORD_NOUN, recordNoun, TrackerMark, TrackerStatusPill } from "./shared";
import { CreateRecordDialog, LinkRecordDialog } from "./TrackerDialogs";
import { PostmortemRow } from "@/components/support/PostmortemDialog";

function LinkRow({ caseId, link }: { caseId: string; link: TrackerLink }) {
  const refresh = useRefreshTrackerLink();
  const unlink = useUnlinkTrackerRecord();

  const onRefresh = async () => {
    try {
      const res = await refresh.mutateAsync({ caseId, linkId: link.id });
      if (res.lastError) toast.error(res.lastError.message);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not refresh");
    }
  };
  const onUnlink = async () => {
    const name = link.key ?? link.title;
    if (
      !(await confirmAction({
        title: `Unlink ${name} from this case?`,
        description: `The ${RECORD_NOUN[link.provider] ?? "record"} in ${link.connectorName || "the tracker"} is not changed.`,
        confirmLabel: "Unlink",
      }))
    )
      return;
    try {
      await unlink.mutateAsync({ caseId, linkId: link.id });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not unlink");
    }
  };

  return (
    <div className="group rounded-md px-1 py-1.5 transition-colors hover:bg-elev-3">
      <div className="flex items-center gap-2">
        <TrackerMark provider={link.provider} />
        {/* a Notion row may have no display key — then the title is the link */}
        {link.key ? (
          <>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-xs font-medium tabular-nums text-foreground hover:underline"
              title={`Open in ${link.connectorName}`}
            >
              {link.key}
            </a>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={link.title}>
              {link.title}
            </span>
          </>
        ) : (
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate text-xs font-medium text-foreground hover:underline"
            title={link.title}
          >
            {link.title || "record"}
          </a>
        )}
        <TrackerStatusPill status={link.status} category={link.statusCategory} />
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2 pl-5.5">
        <span className="truncate text-[11px] text-fg-subtle">
          {[
            link.connectorName,
            link.container?.name,
            link.origin === "created" ? "created here" : "linked",
            link.syncedAt ? `read ${timeAgo(link.syncedAt)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
          <Button variant="ghost" size="icon" className="size-6" title="Refresh from the tracker" onClick={onRefresh} disabled={refresh.isPending}>
            <RefreshCw className={refresh.isPending ? "size-3 animate-spin" : "size-3"} />
          </Button>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle hover:text-foreground"
            title="Open"
          >
            <ExternalLink className="size-3" />
          </a>
          <Button variant="ghost" size="icon" className="size-6" title="Unlink" onClick={onUnlink} disabled={unlink.isPending}>
            <Unlink className="size-3" />
          </Button>
        </span>
      </div>
      {(link.missing || link.lastError) && (
        <Notice tone="warn" className="mt-1">
          {link.missing ? "The tracker no longer shows this record to the connected account. " : ""}
          {link.lastError?.message}
        </Notice>
      )}
    </div>
  );
}

export function TrackerCard({ caseId, caseTitle }: { caseId: string; caseTitle: string }) {
  const connectors = useTrackerConnectors();
  const links = useCaseTrackerLinks(caseId);
  const [dialog, setDialog] = useState<null | "create" | "link">(null);

  const items = links.data?.items ?? [];
  const available = connectors.data?.items ?? [];
  const noun = recordNoun(available.map((c) => c.provider));

  return (
    <Panel title="Trackers" icon={<Ticket />} meta={items.length > 0 ? `${items.length} linked` : undefined}>
      <div className="space-y-3">
        {items.length > 0 ? (
          <div className="-mx-1">
            {items.map((l) => (
              <LinkRow key={l.id} caseId={caseId} link={l} />
            ))}
          </div>
        ) : available.length > 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Open {noun === "issue" ? "an issue" : `a ${noun}`} for the engineering side of this case, or link one that already exists.
          </p>
        ) : null}

        {connectors.isSuccess && available.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            No tracker is connected.{" "}
            <Link href="/settings?tab=trackers" className="text-foreground underline-offset-2 hover:underline">
              Connect Jira, Notion or ClickUp in Settings
            </Link>{" "}
            to open records from cases.
          </p>
        ) : (
          available.length > 0 && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={() => setDialog("create")}>
                <Plus className="size-3.5" />
                Create {noun}
              </Button>
              <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={() => setDialog("link")}>
                <Link2 className="size-3.5" />
                Link existing
              </Button>
            </div>
          )
        )}
      </div>

      <PostmortemRow caseId={caseId} />

      {/* mounted only while open: each opening starts fresh from the connector defaults */}
      {dialog === "create" && (
        <CreateRecordDialog
          open
          onOpenChange={(o) => setDialog(o ? "create" : null)}
          caseId={caseId}
          caseTitle={caseTitle}
          connectors={available}
        />
      )}
      {dialog === "link" && (
        <LinkRecordDialog open onOpenChange={(o) => setDialog(o ? "link" : null)} caseId={caseId} connectors={available} />
      )}
    </Panel>
  );
}
