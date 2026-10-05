"use client";

// TRACKER_SYNC.md §6.2 — the mapping editor and the webhook setup, one panel for
// every tracker. What differs per provider is only the webhook's setup steps.
//
// Two rules shape the form. A status moves only where somebody mapped it — the
// default for every row is "nothing". And the webhook is never claimed to be safe
// when it is not: no signing secret reads "unverifiable", not "connected".
import { useState } from "react";
import { ArrowLeftRight, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice, Panel, StatusPill } from "@/components/ops";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { TrackerKind, TrackerStatusCategory, TrackerSyncInfo, TrackerSyncSettings } from "@/lib/api/endpoints/trackers";
import {
  useReconcileTracker,
  useRegisterTrackerWebhook,
  useSaveTrackerSync,
  useSetTrackerWebhookSecret,
  useTrackerSync,
} from "@/hooks/api/useTrackers";
import { trackerTone } from "./shared";

const NONE = "__none";
const lbl = "text-[11px] font-normal text-fg-subtle";
const words = (s: string) => s.replace(/_/g, " ");

const CATEGORY_LABEL: Record<TrackerStatusCategory, string> = { todo: "to do", in_progress: "in progress", done: "done" };

/** Where each tracker puts its webhook settings — the only provider-shaped part of this panel. */
const WEBHOOK_STEPS: Record<TrackerKind, string[]> = {
  jira: [
    "In Jira: Settings → System → WebHooks → Create a WebHook, and paste the URL above.",
    "Tick Issue: updated, deleted and Comment: created, updated, deleted. A JQL filter such as project in (OPS) keeps other projects' traffic out.",
    "Set a secret in Jira's webhook form, then paste the same value below so deliveries can be verified.",
  ],
  notion: [
    "In Notion: notion.so/profile/integrations → your integration → Webhooks → Create a subscription, and paste the URL above.",
    "Tick page.properties_updated, page.deleted, page.moved and the comment events.",
    "Notion sends a verification token here. It appears below for a few minutes — paste it back into Notion and press Verify.",
  ],
  clickup: [
    "Press Register: the subscription is created through ClickUp's API and its signing secret is stored for you.",
    "If ClickUp suspends the webhook after failed deliveries, press Register again — the old one is removed first.",
  ],
};

function Editor({ connectorId, info, onRecheck }: { connectorId: string; info: TrackerSyncInfo; onRecheck: () => void }) {
  // Seeded once from the server's answer; the parent remounts this on a fresh load.
  const [s, setS] = useState<TrackerSyncSettings>(info.settings);
  const [secret, setSecret] = useState("");
  const save = useSaveTrackerSync();
  const register = useRegisterTrackerWebhook();
  const setWebhookSecret = useSetTrackerWebhookSecret();
  const reconcile = useReconcileTracker();

  const set = <K extends keyof TrackerSyncSettings>(key: K, value: TrackerSyncSettings[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const mapOut = (caseStatus: string, remote: string) =>
    setS((prev) => {
      const next = { ...prev.statusOut };
      if (remote) next[caseStatus] = remote;
      else delete next[caseStatus];
      return { ...prev, statusOut: next };
    });
  const mapIn = (remote: string, caseStatus: string) =>
    setS((prev) => {
      const next = { ...prev.statusIn };
      if (caseStatus) next[remote] = caseStatus;
      else delete next[remote];
      return { ...prev, statusIn: next };
    });

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : fail);
    }
  };

  const statusName = (id: string) => info.statuses.find((x) => x.id === id)?.name ?? id;
  const dirty = JSON.stringify(s) !== JSON.stringify(info.settings);
  const hook = info.webhook;

  return (
    <div className="space-y-5">
      {/* ── status mapping ── */}
      <section className="space-y-3">
        <div>
          <p className="text-[13px] font-medium text-foreground">Status</p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            A status moves only where you map it. Every change in the tracker is written to the case timeline either way.
          </p>
        </div>
        {info.statusesError && <Notice tone="warn">Could not read the tracker&apos;s statuses: {info.statusesError}</Notice>}
        {!info.hasDefaultTarget && (
          <Notice tone="info">
            Set a default target on this connector to pick statuses from a list. Until then, type the status name exactly as the
            tracker shows it.
          </Notice>
        )}

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="space-y-2">
            <Label className={lbl}>When the case becomes… set the record to</Label>
            {info.caseStatuses.map((cs) => (
              <div key={cs} className="flex items-center gap-2">
                <span className="w-36 shrink-0 truncate text-xs text-muted-foreground">{words(cs)}</span>
                {info.statuses.length > 0 ? (
                  <Select value={s.statusOut[cs] || NONE} onValueChange={(v) => mapOut(cs, !v || v === NONE ? "" : v)}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue>{(v: string) => (v === NONE ? "Don't send" : statusName(v))}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Don&apos;t send</SelectItem>
                      {info.statuses.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} <span className="text-fg-subtle">{CATEGORY_LABEL[r.category]}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={s.statusOut[cs] ?? ""} onChange={(e) => mapOut(cs, e.target.value)} placeholder="don't send" className="h-8 text-xs" />
                )}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label className={lbl}>When the record becomes… set the case to</Label>
            {info.statuses.length === 0 && <p className="text-xs text-fg-subtle">No statuses to list yet.</p>}
            {info.statuses.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <StatusPill status={trackerTone(r.category)} className="w-36 shrink-0 justify-center truncate">
                  {r.name.toLowerCase()}
                </StatusPill>
                <Select value={s.statusIn[r.id] || NONE} onValueChange={(v) => mapIn(r.id, !v || v === NONE ? "" : v)}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue>{(v: string) => (v === NONE ? "Timeline only" : words(v))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Timeline only</SelectItem>
                    {info.caseStatuses.map((cs) => (
                      <SelectItem key={cs} value={cs}>
                        {words(cs)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}

            <div className="space-y-1.5 border-t border-border pt-3">
              <Label className={lbl}>Any other status in the done group</Label>
              <div className="flex gap-2">
                <Select value={s.onDone} onValueChange={(v) => set("onDone", (v ?? "none") as TrackerSyncSettings["onDone"])}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue>
                      {(v: string) => ({ none: "Timeline only", resolve: "Resolve the case", waiting_customer: "Waiting on customer" })[v] ?? v}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Timeline only</SelectItem>
                    <SelectItem value="resolve">Resolve the case</SelectItem>
                    <SelectItem value="waiting_customer">Waiting on customer</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={s.onDoneFor} onValueChange={(v) => set("onDoneFor", (v ?? "incidents") as TrackerSyncSettings["onDoneFor"])}>
                  <SelectTrigger className="h-8 w-40 shrink-0 text-xs" disabled={s.onDone === "none"}>
                    <SelectValue>{(v: string) => (v === "all" ? "all cases" : "incidents only")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="incidents">incidents only</SelectItem>
                    <SelectItem value="all">all cases</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-[11px] text-fg-subtle">
                A closed record is not a confirmed fix, so the default is to note it and let a person decide. A resolved, closed or
                cancelled case is never reopened by the tracker.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── what else syncs ── */}
      <section className="space-y-2 border-t border-border pt-4">
        <p className="text-[13px] font-medium text-foreground">Comments</p>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={s.pushNotes} onChange={(e) => set("pushNotes", e.target.checked)} />
          Post internal notes as comments on linked records
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={s.pullComments} onChange={(e) => set("pullComments", e.target.checked)} />
          Bring the tracker&apos;s comments in as internal notes
        </label>
        <p className="text-[11px] text-fg-subtle">
          Customer messages never go to the tracker, and nothing from the tracker reaches the customer portal.
        </p>
      </section>

      {/* ── how changes arrive ── */}
      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-foreground">How changes arrive</p>
          {s.mode === "poll" ? (
            <StatusPill status="info">polling</StatusPill>
          ) : hook.signed ? (
            <StatusPill status="ok">signed</StatusPill>
          ) : (
            <StatusPill status="warn">unverifiable</StatusPill>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={s.mode} onValueChange={(v) => set("mode", (v ?? "webhook") as TrackerSyncSettings["mode"])}>
            <SelectTrigger className="h-8 w-64 text-xs">
              <SelectValue>{(v: string) => (v === "poll" ? "Polling only" : "Webhook, with polling as a net")}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="webhook">Webhook, with polling as a net</SelectItem>
              <SelectItem value="poll">Polling only — the tracker cannot reach this server</SelectItem>
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">check every</span>
          <Input
            type="number"
            min={2}
            max={1440}
            value={s.pollMinutes}
            onChange={(e) => set("pollMinutes", Math.max(2, Math.min(1440, Number(e.target.value) || 10)))}
            className="h-8 w-20 text-xs tabular-nums"
          />
          <span className="text-xs text-muted-foreground">minutes</span>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto gap-1.5"
            disabled={reconcile.isPending}
            onClick={async () => {
              try {
                const r = await reconcile.mutateAsync(connectorId);
                toast.success(r.events === 0 ? "Nothing changed on the linked records" : `Applied ${r.handled} of ${r.events} changes`);
              } catch (err) {
                toast.error(isApiError(err) ? err.message : "Could not sync");
              }
            }}
          >
            <RefreshCw className={reconcile.isPending ? "size-3.5 animate-spin" : "size-3.5"} />
            Sync now
          </Button>
        </div>

        {s.mode === "webhook" && (
          <div className="space-y-2">
            <CopyBlock label="Webhook URL" text={hook.url} />
            <ol className="list-decimal space-y-1 pl-4 text-[11px] text-fg-subtle">
              {WEBHOOK_STEPS[info.provider].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>

            {hook.canRegister && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={register.isPending}
                onClick={() => run(() => register.mutateAsync(connectorId), "Webhook registered and signed", "Could not register the webhook")}
              >
                {register.isPending && <Loader2 className="size-3.5 animate-spin" />}
                {hook.signed ? "Register again" : "Register for me"}
              </Button>
            )}

            {hook.hasHandshake &&
              (hook.handshakeToken ? (
                <CopyBlock label="Verification token — paste into Notion, then Verify" text={hook.handshakeToken} />
              ) : (
                !hook.signed && (
                  <div className="flex items-center gap-2">
                    <p className="text-[11px] text-fg-subtle">Waiting for Notion&apos;s verification token.</p>
                    <Button size="sm" variant="ghost" className="gap-1.5" onClick={onRecheck}>
                      <RefreshCw className="size-3.5" />
                      Check again
                    </Button>
                  </div>
                )
              ))}

            {!hook.canRegister && !hook.hasHandshake && (
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={hook.signed ? "a secret is stored — type a new one to replace it" : "the secret you set in the tracker's webhook form"}
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!secret.trim() || setWebhookSecret.isPending}
                  onClick={() =>
                    run(
                      async () => {
                        await setWebhookSecret.mutateAsync({ connectorId, secret: secret.trim() });
                        setSecret("");
                      },
                      "Webhook secret stored",
                      "Could not store the secret",
                    )
                  }
                >
                  Store secret
                </Button>
              </div>
            )}

            {!hook.signed && (
              <Notice tone="warn">
                Deliveries cannot be verified yet. They are accepted unless Support settings require signed webhooks — and a
                delivery is only ever a hint: every change is re-read from the tracker before the case is touched.
              </Notice>
            )}
          </div>
        )}
      </section>

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        {dirty && <span className="text-[11px] text-fg-subtle">Unsaved changes</span>}
        <Button
          size="sm"
          disabled={!dirty || save.isPending}
          className="gap-1.5"
          onClick={() => run(() => save.mutateAsync({ connectorId, settings: s }), "Sync settings saved", "Could not save")}
        >
          {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Save sync settings
        </Button>
      </div>
    </div>
  );
}

export function TrackerSyncPanel({ connectorId }: { connectorId: string }) {
  const sync = useTrackerSync(connectorId);
  return (
    <Panel title="Two-way sync" meta="status · comments · webhook" icon={<ArrowLeftRight />}>
      {sync.isLoading ? (
        <p className="text-xs text-fg-subtle">Loading…</p>
      ) : sync.error || !sync.data ? (
        <Notice tone="error">{isApiError(sync.error) ? sync.error.message : "Could not load the sync settings"}</Notice>
      ) : (
        // remount on every fresh answer so the form starts from what is stored
        <Editor key={sync.dataUpdatedAt} connectorId={connectorId} info={sync.data} onRecheck={() => void sync.refetch()} />
      )}
    </Panel>
  );
}
