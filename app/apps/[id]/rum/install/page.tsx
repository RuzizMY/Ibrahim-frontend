"use client";

// docs/ANALYTICS.md R2 — Real users → Install: the `rum_` key(s), the origins each accepts,
// the snippet to paste, the query-string allow-list, and this application's limits with
// the last seven days of usage beside them.
//
// The key is PUBLIC (it sits in page source), so it is shown in full and never masked —
// what protects ingest is the origin allow-list, checked server-side. Rotation is: create
// a new key, ship the snippet, revoke the old one. Limits have no edit control on purpose:
// operators set them (R0, the O2 reasoning).
//
// R4: Session replay — off until an admin turns it on (a legal decision only the site owner
// can make, §7.6). Rates, unmasking and who may watch are admin-only and audited server-side;
// everyone else sees the settings read-only.

import { use, useState } from "react";
import { KeyRound, Plus, ShieldCheck, Video } from "lucide-react";
import { toast } from "@/components/api/toast";
import { EmptyState, KpiRow, KpiTile, LedgerCard, ledgerRow, Meta, Notice, Panel, Pill, StatusPill, confirmAction } from "@/components/ops";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { RumPage, RumReadError, fmtCount } from "@/components/rum/shared";
import {
  useCreateRumKey,
  useRevokeRumKey,
  useRumSetup,
  useUpdateRumKey,
  useUpdateRumReplay,
  useUpdateRumSettings,
} from "@/hooks/api/useRum";
import { useAuthStore } from "@/lib/auth-store";
import { useApplication } from "@/hooks/api/useApplications";
import { apiErrorText } from "@/lib/api/errors";
import type { RumKey, RumReplaySettings, RumReplayViewerRole, RumSetup } from "@/lib/api/endpoints/rum";
import { relativeTime } from "@/lib/infra-format";

const lines = (s: string) =>
  s
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Create a key, or edit an existing key's origins. */
function KeyDialog({
  appId,
  editing,
  open,
  onClose,
}: {
  appId: string;
  editing: RumKey | null;
  open: boolean;
  onClose: () => void;
}) {
  const create = useCreateRumKey(appId);
  const update = useUpdateRumKey(appId);
  const [name, setName] = useState(editing?.name ?? "Browser");
  const [origins, setOrigins] = useState((editing?.origins ?? []).join("\n"));
  const pending = create.isPending || update.isPending;

  async function save() {
    const list = lines(origins);
    if (!list.length) return toast.error("Name at least one origin, e.g. https://shop.example.com");
    try {
      if (editing) await update.mutateAsync({ keyId: editing.id, name, origins: list });
      else await create.mutateAsync({ name, origins: list });
      toast.success(editing ? "Origins saved" : "Key created");
      onClose();
    } catch (err) {
      toast.error(apiErrorText(err, "Could not save the key"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit allowed origins" : "Create a browser key"}</DialogTitle>
          <DialogDescription>
            The key will be readable by anyone in your page source. What stops it being used elsewhere is this list: a
            browser on any other origin is refused.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rum-key-name">Name</Label>
            <Input id="rum-key-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rum-key-origins">Allowed origins — one per line</Label>
            <Textarea
              id="rum-key-origins"
              rows={4}
              value={origins}
              onChange={(e) => setOrigins(e.target.value)}
              placeholder={"https://shop.example.com\nhttps://*.example.com\nhttp://localhost:3000"}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Scheme, host and port. <code className="font-mono">https://*.example.com</code> admits one label
              (<code className="font-mono">a.example.com</code>), not the apex and not deeper names.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={pending}>
            {editing ? "Save origins" : "Create key"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Snippet({ setup, keyValue }: { setup: RumSetup; keyValue: string }) {
  const app = useApplication(setup.applicationId).data;
  const src = typeof window === "undefined" ? "/rum/rum.js" : `${window.location.origin}/rum/rum.js`;
  const env = app?.environments?.find((e) => e.slot === "production")?.slot ?? "production";
  const tag = [
    `<script src="${src}" defer`,
    `  data-key="${keyValue}"`,
    `  data-endpoint="${setup.ingestEndpoint}"`,
    `  data-env="${env}"`,
    `  data-version="YOUR_RELEASE_VERSION"></script>`,
  ].join("\n");
  const init = [
    `<script src="${src}"></script>`,
    `<script>`,
    `  Rum.init({`,
    `    key: "${keyValue}",`,
    `    endpoint: "${setup.ingestEndpoint}",`,
    `    env: "${env}",`,
    `    version: "YOUR_RELEASE_VERSION",`,
    `    sampleRate: 1,`,
    `    // your own API: a traceparent header is added to these requests only`,
    `    traceOrigins: ["https://api.example.com"],`,
    `  });`,
    `  // after sign-in, so support can find this person's sessions:`,
    `  // Rum.identify(user.id);`,
    `</script>`,
  ].join("\n");
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-sm">Paste into every page&apos;s <code className="font-mono text-xs">&lt;head&gt;</code>:</p>
        <CopyBlock text={tag} />
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
          Configure in code instead (trace headers, identify)
        </summary>
        <div className="mt-2 space-y-2">
          <CopyBlock text={init} />
          <p className="text-xs text-muted-foreground">
            A <code className="font-mono">traceparent</code> header is only added to requests to{" "}
            <code className="font-mono">traceOrigins</code>. That API&apos;s CORS must allow the{" "}
            <code className="font-mono">traceparent</code> request header, or the browser will block those calls.
          </p>
        </div>
      </details>
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
          Connect sessions to deployments, backend traces and support cases
        </summary>
        <div className="mt-2 space-y-3 text-xs text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Deployments.</span> Set{" "}
            <code className="font-mono">data-version</code> to the commit the build came from — Ibrahim&apos;s build
            steps have it as <code className="font-mono">$IBRAHIM_SHA</code> — or to the release version. Real users&apos;
            versions are matched to deployments by that string or by commit sha, never guessed.
          </p>
          <p>
            <span className="font-medium text-foreground">The page&apos;s own backend trace.</span> A browser cannot send
            a <code className="font-mono">traceparent</code> on a page load, so the server that renders the HTML names its
            trace in a response header instead. rum.js reads it and puts it on the page view and its Web Vitals:
          </p>
          <CopyBlock text={SERVER_TIMING_EXAMPLE} />
          <p>
            <span className="font-medium text-foreground">Support cases.</span> When the Ibrahim support widget runs on
            the same page, a problem report links its case to this session automatically.
          </p>
        </div>
      </details>
    </div>
  );
}

const SERVER_TIMING_EXAMPLE = [
  `# the response header, from the server that renders the page:`,
  `Server-Timing: traceparent;desc="00-<trace id>-<span id>-01"`,
  ``,
  `// Node + OpenTelemetry, after the HTTP instrumentation has started the span:`,
  `const { trace } = require("@opentelemetry/api");`,
  `app.use((req, res, next) => {`,
  `  const sc = trace.getActiveSpan()?.spanContext();`,
  `  if (sc) res.setHeader("Server-Timing", \`traceparent;desc="00-\${sc.traceId}-\${sc.spanId}-01"\`);`,
  `  next();`,
  `});`,
].join("\n");

function AllowList({ appId, setup }: { appId: string; setup: RumSetup }) {
  const save = useUpdateRumSettings(appId);
  const current = setup.settings.queryAllowList;
  const [text, setText] = useState((current ?? setup.settings.defaultQueryAllowList).join("\n"));
  async function submit(list: string[] | null) {
    try {
      const res = await save.mutateAsync(list);
      setText((res.queryAllowList ?? res.defaultQueryAllowList).join("\n"));
      toast.success("Query allow-list saved");
    } catch (err) {
      toast.error(apiErrorText(err, "Could not save the allow-list"));
    }
  }
  return (
    <Panel
      title="Query strings kept"
      meta={<Pill>{current ? "custom" : "default"}</Pill>}
      description="Every query-string value on a page or request URL is dropped unless its key is listed here, so ?email= or ?token= never reach storage. A trailing * matches a prefix."
    >
      <div className="space-y-3">
        <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" />
        <div className="flex gap-2">
          <Button size="sm" onClick={() => submit(lines(text))} disabled={save.isPending}>
            Save
          </Button>
          {current && (
            <Button size="sm" variant="outline" onClick={() => submit(null)} disabled={save.isPending}>
              Back to default ({setup.settings.defaultQueryAllowList.join(", ")})
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

function fmtBytes(n: number | null | undefined): string {
  if (n == null) return "no limit";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

const pct = (r: number) => String(Math.round(r * 1000) / 10);

const REPLAY_SNIPPET = [
  `<!-- shown as written in a recording (only if "Allow unmasking" is on) -->`,
  `<h1 data-rum-unmask>Order history</h1>`,
  ``,
  `<!-- recorded as an empty box of the same size -->`,
  `<div data-rum-block>…</div>`,
  ``,
  `<!-- a page that must never be recorded -->`,
  `<script src="…/rum.js" data-replay="off" …></script>`,
].join("\n");

function useIsAdmin(): boolean {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  const role = workspaces.find((w) => w.id === activeId)?.role;
  return role === "admin" || role === "owner";
}

function ReplaySettingsPanel({ appId, setup, replay }: { appId: string; setup: RumSetup; replay: RumReplaySettings }) {
  const isAdmin = useIsAdmin();
  const save = useUpdateRumReplay(appId);
  const [full, setFull] = useState(pct(replay.sampleRate));
  const [onError, setOnError] = useState(pct(replay.onErrorSampleRate));
  const [allowUnmask, setAllowUnmask] = useState(replay.allowUnmask);
  const [viewerRole, setViewerRole] = useState<RumReplayViewerRole>(replay.viewerRole);
  const today = setup.usage[0];
  const locked = !isAdmin || save.isPending;

  const rate = (v: string) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : null;
  };

  async function submit(body: Parameters<typeof save.mutateAsync>[0], done: string) {
    try {
      await save.mutateAsync(body);
      toast.success(done);
    } catch (err) {
      toast.error(apiErrorText(err, "Could not save the replay settings"));
    }
  }

  async function toggle() {
    if (!replay.enabled) {
      const ok = await confirmAction({
        title: "Turn on session replay?",
        description:
          "Sampled visitors' sessions will be recorded — masked in their browser, but recorded. Whether you need their consent is your decision as the site owner.",
        confirmLabel: "Turn on replay",
      });
      if (!ok) return;
    }
    await submit({ enabled: !replay.enabled }, replay.enabled ? "Session replay turned off" : "Session replay turned on");
  }

  function saveRates() {
    const f = rate(full);
    const e = rate(onError);
    if (f == null || e == null) return toast.error("Rates are percentages from 0 to 100");
    void submit({ sampleRate: f, onErrorSampleRate: e, allowUnmask, viewerRole }, "Replay settings saved");
  }

  return (
    <Panel
      title="Session replay"
      meta={
        <StatusPill status={replay.enabled ? "ok" : "neutral"}>{replay.enabled ? "on" : "off"}</StatusPill>
      }
      description="Records how a page looked and changed, to watch beside a session's timeline. Every text node and input value is masked in the visitor's browser before anything leaves it; media, canvas and iframes are recorded as empty boxes. No network bodies, no console, no keystrokes."
    >
      <div className="space-y-4">
        {!replay.storageAvailable && (
          <Notice tone="error">This deployment has no object storage (S3_*), so recordings cannot be kept. Replay cannot be turned on here.</Notice>
        )}
        {!isAdmin && <Notice tone="info">Only a workspace admin can change these settings.</Notice>}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant={replay.enabled ? "outline" : "default"}
            onClick={toggle}
            disabled={locked || (!replay.enabled && !replay.storageAvailable)}
          >
            <Video /> {replay.enabled ? "Turn off" : "Turn on"}
          </Button>
          <span className="text-xs text-muted-foreground">
            Turning it off stops new recordings within a minute. Recordings are kept {replay.retentionDays} days.
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rp-full">Whole sessions recorded (%)</Label>
            <Input id="rp-full" inputMode="decimal" value={full} onChange={(e) => setFull(e.target.value)} disabled={locked} />
            <p className="text-xs text-muted-foreground">Of sessions already sampled by rum.js. Default 0.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-err">Recorded when an error happens (%)</Label>
            <Input id="rp-err" inputMode="decimal" value={onError} onChange={(e) => setOnError(e.target.value)} disabled={locked} />
            <p className="text-xs text-muted-foreground">
              Of the rest: the browser keeps the last minute in memory and uploads it only on an error, then records the
              rest of that session. Default 10.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Who may watch recordings</Label>
            <Select value={viewerRole} onValueChange={(v) => setViewerRole(v === "editor" ? "editor" : "admin")} disabled={locked}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Admins only</SelectItem>
                <SelectItem value="editor">Editors and admins</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Every viewing is audited. API tokens need the view:replay scope.</p>
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--brand)]"
                checked={allowUnmask}
                onChange={(e) => setAllowUnmask(e.target.checked)}
                disabled={locked}
              />
              Allow unmasking
            </Label>
            <p className="text-xs text-muted-foreground">
              Lets the page show regions marked <code className="font-mono">data-rum-unmask</code> as written. Passwords,
              card fields and one-time codes stay masked regardless. Off by default.
            </p>
          </div>
        </div>
        {isAdmin && (
          <Button size="sm" onClick={saveRates} disabled={save.isPending}>
            Save
          </Button>
        )}

        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Marking up your pages</summary>
          <div className="mt-2">
            <CopyBlock text={REPLAY_SNIPPET} />
          </div>
        </details>

        <KpiRow className="md:grid-cols-4">
          <KpiTile
            label="Recorded sessions today"
            value={fmtCount(today?.replaySessions ?? 0)}
            hint={replay.limits.sessionsPerDay.value ? `of ${fmtCount(replay.limits.sessionsPerDay.value)} a day` : "no daily limit"}
          />
          <KpiTile
            label="Recorded today"
            value={fmtBytes(today?.replayBytes ?? 0)}
            hint={`of ${fmtBytes(replay.limits.bytesPerDay.value)} a day`}
          />
          <KpiTile label="Longest recording" value={`${Math.round(replay.limits.sessionMaxMs / 60_000)} min`} hint="then it stops and says so" />
          <KpiTile label="Largest recording" value={fmtBytes(replay.limits.sessionMaxBytes)} hint="per session, compressed" />
        </KpiRow>
      </div>
    </Panel>
  );
}

function Usage({ setup }: { setup: RumSetup }) {
  const today = setup.usage[0];
  const perDay = setup.limits.eventsPerDay.value;
  const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce<number>((n, v) => n + (v ?? 0), 0);
  return (
    <>
      <KpiRow className="md:grid-cols-4">
        <KpiTile
          label="Events today"
          value={fmtCount(today?.events ?? 0)}
          hint={perDay ? `of ${fmtCount(perDay)} a day` : "no daily limit"}
          status={perDay && today && today.events > perDay ? "warn" : undefined}
        />
        <KpiTile
          label="Rate limit"
          value={setup.limits.eventsPerSecond.value ? fmtCount(setup.limits.eventsPerSecond.value) : "none"}
          unit={setup.limits.eventsPerSecond.value ? "events/s" : undefined}
          hint={setup.limits.eventsPerSecond.source === "application" ? "set for this application" : "platform default"}
        />
        <KpiTile
          label="Enforcement"
          value={setup.limits.enforced ? "on" : "counting only"}
          hint={setup.limits.enforced ? "over-limit batches are refused" : "over-limit batches are admitted and counted"}
        />
        <KpiTile label="Kept for" value={setup.retention ?? "forever"} hint="then deleted from storage" />
      </KpiRow>
      <LedgerCard title="Last 7 days" description="Counted at ingest, before storage. Limits are set by the platform operator." empty={setup.usage.length === 0}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground [&>th]:px-4 [&>th]:py-2 [&>th]:font-medium">
                <th>Day (UTC)</th>
                <th className="text-right">Accepted</th>
                <th className="text-right">Bots (not stored)</th>
                <th className="text-right">Invalid</th>
                <th className="text-right">Duplicates</th>
                <th className="text-right">Refused</th>
                <th className="text-right">Would refuse</th>
              </tr>
            </thead>
            <tbody>
              {setup.usage.map((d) => (
                <tr key={d.day} className={ledgerRow}>
                  <td className="tabular-nums">{d.day}</td>
                  <td className="text-right tabular-nums">{fmtCount(d.events)}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{fmtCount(d.bots)}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{fmtCount(d.invalid)}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{fmtCount(d.duplicates)}</td>
                  <td className="text-right tabular-nums">
                    {sum(d.refused) ? <StatusPill status="error">{fmtCount(sum(d.refused))}</StatusPill> : "0"}
                  </td>
                  <td className="text-right tabular-nums">
                    {sum(d.wouldRefuse) ? <StatusPill status="warn">{fmtCount(sum(d.wouldRefuse))}</StatusPill> : "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LedgerCard>
    </>
  );
}

export default function RumInstallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useRumSetup(id);
  const revoke = useRevokeRumKey(id);
  const [dialog, setDialog] = useState<{ open: boolean; editing: RumKey | null }>({ open: false, editing: null });
  const setup = q.data;
  const keys = setup?.keys ?? [];
  const active = keys.filter((k) => !k.revokedAt);

  async function onRevoke(k: RumKey) {
    if (
      !(await confirmAction({
        title: `Revoke key "${k.name}"?`,
        description: `Pages still carrying ${k.key.slice(0, 10)}… stop reporting within 30 seconds.`,
        confirmLabel: "Revoke key",
        tone: "danger",
      }))
    )
      return;
    try {
      await revoke.mutateAsync(k.id);
      toast.success("Key revoked");
    } catch (err) {
      toast.error(apiErrorText(err, "Could not revoke the key"));
    }
  }

  return (
    <RumPage
      appId={id}
      title="Install"
      filters={false}
      tabs={false}
      description="Add rum.js to the application's pages. It records page views, errors, Web Vitals and slow requests per browser tab — nothing persistent: no cookie, no localStorage, no cross-visit id."
    >
      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : !setup ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {!setup.storeAvailable && (
            <Notice tone="error">
              This deployment has no platform Elasticsearch, so events would be refused at ingest. Real-user monitoring cannot run here yet.
            </Notice>
          )}

          <Notice tone="info" icon={<ShieldCheck className="size-4" />}>
            If your visitors must consent before analytics run (GDPR / ePrivacy), load this script only after they do. rum.js
            keeps no identifier past the tab, and scrubs emails, tokens and card numbers — but whether you need consent is
            your decision as the site owner.
          </Notice>

          <LedgerCard
            title="Browser keys"
            empty={keys.length === 0}
            description="Public by design. Rotate by creating a new key, shipping the snippet, then revoking the old one."
            action={
              <Button size="sm" onClick={() => setDialog({ open: true, editing: null })}>
                <Plus /> New key
              </Button>
            }
          >
            {keys.length === 0 ? (
              <EmptyState
                icon={<KeyRound />}
                title="No key yet"
                description="Create a key bound to the origins your application is served from."
                action={
                  <Button size="sm" className="cta" onClick={() => setDialog({ open: true, editing: null })}>
                    <Plus /> Create a key
                  </Button>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground [&>th]:px-4 [&>th]:py-2 [&>th]:font-medium">
                      <th>Name</th>
                      <th>Key</th>
                      <th>Allowed origins</th>
                      <th>Created</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((k) => (
                      <tr key={k.id} className={ledgerRow}>
                        <td className="whitespace-nowrap">
                          {k.name}{" "}
                          {k.revokedAt && <StatusPill status="neutral">revoked</StatusPill>}
                        </td>
                        <td className="font-mono text-xs">{k.key}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {k.origins.map((o) => (
                              <Pill key={o}>{o}</Pill>
                            ))}
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-xs text-muted-foreground">{relativeTime(k.revokedAt ?? k.createdAt)}</td>
                        <td className="whitespace-nowrap text-right">
                          {!k.revokedAt && (
                            <div className="flex justify-end gap-2">
                              <Button size="sm" variant="outline" onClick={() => setDialog({ open: true, editing: k })}>
                                Origins
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => onRevoke(k)} disabled={revoke.isPending}>
                                Revoke
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </LedgerCard>

          {active[0] && (
            <Panel title="Snippet" meta={<Meta parts={[active[0].name, "ingest " + new URL(setup.ingestEndpoint).host]} />}>
              <Snippet setup={setup} keyValue={active[0].key} />
            </Panel>
          )}

          <AllowList key={(setup.settings.queryAllowList ?? []).join(",")} appId={id} setup={setup} />

          {setup.replay && (
            <ReplaySettingsPanel
              key={[setup.replay.sampleRate, setup.replay.onErrorSampleRate, setup.replay.allowUnmask, setup.replay.viewerRole].join("|")}
              appId={id}
              setup={setup}
              replay={setup.replay}
            />
          )}

          <Usage setup={setup} />
        </>
      )}

      {dialog.open && (
        <KeyDialog
          appId={id}
          editing={dialog.editing}
          open={dialog.open}
          onClose={() => setDialog({ open: false, editing: null })}
        />
      )}
    </RumPage>
  );
}
