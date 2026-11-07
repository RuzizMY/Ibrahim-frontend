"use client";

// docs/CI.md — what to DO about a job, beside the evidence: open a support case
// for it (and, through the case, a Jira / Notion / ClickUp record), or alert on
// it. A CI issue is a case the way an incident is, so the tracker flow, owner,
// SLA and workflows are the shipped ones — this component never talks to a
// tracker itself.

import { useState } from "react";
import Link from "next/link";
import { BellPlus, LifeBuoy } from "lucide-react";
import { toast } from "@/components/api/toast";
import { Notice } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CiAlertRuleSheet } from "@/components/alerts/CiAlertRuleSheet";
import { useOpenCiJobCase } from "@/hooks/api/useCi";
import { useTrackerConnectors } from "@/hooks/api/useTrackers";
import { isApiError } from "@/lib/api";
import type { CiJobRow } from "@/lib/api/endpoints/ci";

const NO_TRACKER = "__none__";

export function JobActions({ row, canWrite }: { row: CiJobRow; canWrite: boolean }) {
  const open = useOpenCiJobCase();
  const trackers = useTrackerConnectors().data?.items ?? [];
  const [note, setNote] = useState("");
  const [tracker, setTracker] = useState(NO_TRACKER);
  const [opened, setOpened] = useState(row.openCase);
  const [alertOpen, setAlertOpen] = useState(false);
  const picked = trackers.find((t) => t.id === tracker);

  async function openCase() {
    try {
      const res = await open.mutateAsync({
        projectId: row.projectId,
        jobId: row.jobId,
        note: note.trim(),
        ...(picked ? { tracker: { connectorId: picked.id } } : {}),
      });
      setOpened(res.case);
      if (res.trackerError) toast.error(`Case SUP-${res.case.number} opened, but ${picked?.label ?? "the tracker"} refused: ${res.trackerError}`);
      else if (res.tracker) toast.success(`Case SUP-${res.case.number} opened and sent to ${picked?.label}${res.tracker.link.key ? ` as ${res.tracker.link.key}` : ""}`);
      else toast.success(res.created ? `Case SUP-${res.case.number} opened` : `SUP-${res.case.number} is already open for this job`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not open a case");
    }
  }

  return (
    <div className="space-y-3 px-4 pb-4 text-sm">
      <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <LifeBuoy className="size-4" /> Track this as an issue
        </div>
        {opened ? (
          <p className="text-xs text-muted-foreground">
            <Link href={`/support/cases/${opened.id}`} className="font-medium text-info hover:underline">
              SUP-{opened.number}
            </Link>{" "}
            is open for this job ({opened.status}). Send it to Jira, Notion or ClickUp from the case.
          </p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              Opens a support case with this job&apos;s health and reasons, so it has an owner and a timeline. One open case
              per job — asking again returns it.
            </p>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything to add (optional)"
              className="min-h-16 text-xs"
              disabled={!canWrite}
            />
            {trackers.length > 0 && (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Also create a record in</Label>
                <Select value={tracker} onValueChange={(v) => setTracker(v ?? NO_TRACKER)}>
                  <SelectTrigger size="sm" className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TRACKER} className="text-xs">
                      No tracker
                    </SelectItem>
                    {trackers.map((t) => (
                      <SelectItem key={t.id} value={t.id} className="text-xs">
                        {t.label} · {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {picked && !picked.defaultTarget && (
                  <Notice tone="warn">
                    {picked.name} has no default project or list. The case still opens; pick where the record goes from the case page.
                  </Notice>
                )}
              </div>
            )}
            <Button size="sm" variant="outline" disabled={!canWrite || open.isPending} onClick={openCase}>
              {open.isPending ? "Opening…" : "Open a case"}
            </Button>
          </>
        )}
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <BellPlus className="size-4" /> Alert on this job
        </div>
        <p className="text-xs text-muted-foreground">
          Notify a channel, page on-call or open an incident when this job turns broken or flaky, fails, or gets slower.
        </p>
        <Button size="sm" variant="outline" disabled={!canWrite} onClick={() => setAlertOpen(true)}>
          New alert rule
        </Button>
      </div>
      {alertOpen && (
        <CiAlertRuleSheet open onOpenChange={setAlertOpen} rule={null} preset={{ projectId: row.projectId, jobId: row.jobId, jobName: row.jobName }} />
      )}
    </div>
  );
}
