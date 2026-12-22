"use client";

// docs/CI.md — the two things CI health stores because a person decided them:
// what a runner minute costs, and which jobs may be retried without asking —
// plus which pipelines comment on their pull requests. Workspace-wide, so it
// lives in /settings → CI (was the Settings tab of /ci). The automatic retries
// that actually ran are activity, not a setting: `CiRetriesPanel` on the Jobs tab.

import { useEffect, useState } from "react";
import { DollarSign, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "@/components/api/toast";
import { Notice, Panel, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCiAutoRetries, useCiPolicies, useCiSettings, useRemoveCiPolicy, useUpdateCiSettings } from "@/hooks/api/useCi";
import { useActorRole } from "@/components/teams/shared";
import { isApiError } from "@/lib/api";
import type { CiWindowQuery } from "@/lib/api/endpoints/ci";
import { PrCommentsPanel } from "./PrCommentsPanel";
import { timeAgo } from "./shared";

export function CiSettingsPanel() {
  const role = useActorRole();
  const isAdmin = role === "admin" || role === "owner";
  const canWrite = isAdmin || role === "editor";
  const settings = useCiSettings();
  const update = useUpdateCiSettings();
  const policies = useCiPolicies();
  const remove = useRemoveCiPolicy();
  const [rate, setRate] = useState("");
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    if (!settings.data) return;
    /* eslint-disable react-hooks/set-state-in-effect -- form hydration from the server */
    setRate(settings.data.costPerMinute ? String(settings.data.costPerMinute) : "");
    setCurrency(settings.data.currency);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [settings.data]);

  const save = async (body: Parameters<typeof update.mutateAsync>[0]) => {
    try {
      await update.mutateAsync(body);
      toast.success("Saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save");
    }
  };

  const shown = policies.data?.items ?? [];

  return (
    <div className="@container w-full p-3 sm:p-4">
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Runner cost" description="Every cost figure is runner minutes × this rate." icon={<DollarSign />}>
        <div className="space-y-3">
          {!settings.data?.costPerMinute && (
            <Notice tone="info">No rate set — costs read “—”, never as free.</Notice>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="ci-rate">Cost per runner minute</Label>
              <Input
                id="ci-rate"
                type="number"
                min={0}
                step="0.001"
                placeholder="0.008"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="w-40"
                disabled={!isAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ci-currency">Currency</Label>
              <Input
                id="ci-currency"
                value={currency}
                maxLength={3}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="w-20"
                disabled={!isAdmin}
              />
            </div>
            <Button
              disabled={!isAdmin || update.isPending || !/^[A-Z]{3}$/.test(currency)}
              onClick={() => save({ costPerMinute: rate ? Number(rate) : 0, currency })}
            >
              Save
            </Button>
          </div>
          {!isAdmin && <p className="text-xs text-muted-foreground">Only a workspace admin can change the rate.</p>}
        </div>
      </Panel>

      <Panel title="Automatic retry" description="Off by default. Approve jobs one at a time from the Jobs tab." icon={<RotateCcw />}>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elev-2 px-3 py-2">
            <div className="text-sm">
              <div className="font-medium text-foreground">Retry approved flaky jobs</div>
              <div className="text-xs text-muted-foreground">
                Never for {policies.data?.neverRetried.join(", ") ?? "shipping or gating steps"}.
              </div>
            </div>
            <Button
              size="sm"
              variant={settings.data?.autoRetryEnabled ? "outline" : "default"}
              disabled={!isAdmin || update.isPending}
              onClick={() => save({ autoRetryEnabled: !settings.data?.autoRetryEnabled })}
            >
              {settings.data?.autoRetryEnabled ? "Turn off" : "Turn on"}
            </Button>
          </div>
          {shown.length === 0 ? (
            <p className="text-xs text-muted-foreground">No job is approved. Open a flaky job on the Jobs tab to approve it.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {shown.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{p.jobId}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{p.applicationName ?? p.projectName}</span>
                  </span>
                  <Pill className="font-normal">{p.autoRetry ? `×${p.maxRetries} per commit` : "off"}</Pill>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${p.jobId}`}
                    disabled={!canWrite || remove.isPending}
                    onClick={() => remove.mutate({ projectId: p.projectId, jobId: p.jobId })}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <PrCommentsPanel canWrite={canWrite} />
    </div>
    </div>
  );
}

/** Automatic retries that ran in the window — activity, shown on the Jobs tab. */
export function CiRetriesPanel({ q }: { q: CiWindowQuery }) {
  const retries = useCiAutoRetries(q);
  const items = retries.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <Panel title="Automatic retries in this window">
      <ul className="space-y-2">
        {items.map((r) => (
          <li key={r.id} className="text-xs">
            <span className="font-medium text-foreground">{r.applicationName ?? r.projectName}</span>
            <span className="ml-2 font-mono text-muted-foreground">{r.commitSha.slice(0, 7)}</span>
            <span className="ml-2 text-muted-foreground">{timeAgo(r.createdAt)}</span>
            <div className="text-muted-foreground">{r.reason}</div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
