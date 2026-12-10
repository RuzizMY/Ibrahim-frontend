"use client";

// Cloud overview (docs/CLOUD.md "One-glance Cloud overview") — four questions
// in five seconds: is the platform healthy, what needs attention, what costs
// are changing, what should we do next. Plain language first, evidence second:
// every finding reads as a sentence and opens into the ids, regions and
// numbers it was built from. A source that could not be read is said to be
// missing, never drawn as zero.

import { useState } from "react";
import {
  Activity,
  Check,
  EyeOff,
  RotateCcw,
  UserPlus,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Loader2,
  PiggyBank,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import {
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  Notice,
  Panel,
  StatusDot,
  StatusPill,
  type Status,
} from "@/components/ops";
import { CLOUD_PROVIDERS, fmtMoney } from "@/components/cloud/shared";
import { useCloudOverview, useRefreshCloudOverview, useSetCloudReview } from "@/hooks/api/useCloud";
import { useMembers } from "@/hooks/api/useWorkspaces";
import type {
  CloudAccountOverview,
  CloudFilter,
  CloudFindingArea,
  CloudOverviewFinding,
  CloudReviewInput,
} from "@/lib/api/endpoints/cloud";
import { relativeTime } from "@/lib/infra-format";
import { useAuthStore, useWorkspaceSlug } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

export type CloudTabTarget = "architecture" | "resources" | "costs" | "compare";

const AREA_LABEL: Record<CloudFindingArea, string> = {
  reliability: "reliability",
  cost: "cost",
  optimisation: "optimisation",
  freshness: "freshness",
  connection: "connection",
};

/** Where a finding's "see more" goes — the tab that holds its evidence. */
const AREA_TARGET: Record<CloudFindingArea, CloudTabTarget> = {
  reliability: "architecture",
  cost: "costs",
  optimisation: "compare",
  freshness: "resources",
  connection: "resources",
};

const AREA_ACTION: Record<CloudFindingArea, string> = {
  reliability: "See where it sits",
  cost: "Understand the change",
  optimisation: "Compare options",
  freshness: "See the account",
  connection: "See the account",
};

const severityTone = (s: CloudOverviewFinding["severity"]): Status =>
  s === "error" ? "error" : s === "warn" ? "warn" : "info";

const providerLabel = (p: string) => CLOUD_PROVIDERS.find((x) => x.key === p)?.label ?? p;

export function CloudOverview({
  filter,
  onNavigate,
  onConnect,
}: {
  filter: CloudFilter;
  onNavigate: (tab: CloudTabTarget, accountId?: string) => void;
  onConnect: () => void;
}) {
  const workspaceSlug = useWorkspaceSlug();
  const q = useCloudOverview(filter);
  const refresh = useRefreshCloudOverview(filter);
  const [showDismissed, setShowDismissed] = useState(false);
  const data = q.data;
  const shown = data?.accounts.reduce((s, a) => s + a.inventory.total, 0) ?? 0;
  const unfiltered = data?.accounts.reduce((s, a) => s + a.inventory.unfilteredTotal, 0) ?? 0;

  const headlineTone: Status =
    data?.headline.state === "healthy"
      ? "ok"
      : data?.headline.state === "attention"
        ? data.findings.some((f) => f.severity === "error")
          ? "error"
          : "warn"
        : "neutral";
  const headlineWord =
    data?.headline.state === "healthy"
      ? "Healthy"
      : data?.headline.state === "attention"
        ? "Needs attention"
        : data?.headline.state === "unknown"
          ? "Unknown"
          : "Not connected";

  // The oldest inventory read is the honest freshness figure for the page.
  const reads = (data?.accounts ?? []).map((a) => a.inventory.readAt).filter((x): x is string => !!x);
  const oldestRead = reads.sort()[0] ?? null;
  const unreadable = (data?.accounts ?? []).filter((a) => a.inventory.state === "error").length;
  const primarySpend = data?.spend[0];

  return (
    <QueryState
      isLoading={q.isLoading}
      isError={q.isError}
      error={q.error}
      isEmpty={!!data && data.accounts.length === 0}
      emptyIcon={Cloud}
      emptyTitle="No cloud account connected"
      emptyText="Connect AWS, Azure, Google Cloud, DigitalOcean, Linode, Hetzner or Vultr to see health, spend and what to optimise."
      emptyAction={
        <Button size="sm" onClick={onConnect}>
          Connect account
        </Button>
      }
      onRetry={() => q.refetch()}
    >
      {data && (
        <div className="space-y-4">
          <Frame
            crumbs={[workspaceSlug, "cloud", "Overview"]}
            right={
              <div className="flex items-center gap-2">
                <Meta
                  parts={[
                    `generated ${relativeTime(data.generatedAt)}`,
                    `${data.accounts.length} accounts`,
                    shown === unfiltered ? `${shown} resources` : `${shown} of ${unfiltered} resources match`,
                  ]}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={refresh.isPending}
                  onClick={() => refresh.mutate()}
                >
                  {refresh.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  Re-read accounts
                </Button>
              </div>
            }
          >
            <Panel>
              <div className="flex items-start gap-3">
                <StatusDot status={headlineTone} className="mt-2" />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-foreground">Cloud health: {headlineWord}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{data.headline.text}</p>
                </div>
              </div>
            </Panel>

            <KpiRow>
              <KpiTile
                label="Reliability"
                status={data.counts.reliability > 0 ? "error" : "ok"}
                value={data.counts.reliability}
                hint={data.counts.reliability > 0 ? "resources need attention" : "nothing failing"}
              />
              <KpiTile
                label="Spend this month"
                status={data.counts.cost > 0 ? "warn" : primarySpend ? "ok" : "neutral"}
                value={primarySpend ? fmtMoney(primarySpend.total, primarySpend.currency) : "—"}
                hint={
                  primarySpend
                    ? primarySpend.forecast != null
                      ? `forecast ${fmtMoney(primarySpend.forecast, primarySpend.currency)}`
                      : "no forecast from the provider"
                    : "spend could not be read"
                }
              />
              <KpiTile
                label="Optimisation"
                status={data.counts.optimisation > 0 ? "warn" : "ok"}
                value={data.counts.optimisation}
                hint={data.counts.optimisation > 0 ? "leads to review" : "nothing flagged"}
              />
              <KpiTile
                label="Data freshness"
                status={unreadable > 0 ? "error" : data.counts.freshness > 0 ? "warn" : "ok"}
                value={oldestRead ? relativeTime(oldestRead) : "—"}
                hint={unreadable > 0 ? `${unreadable} account${unreadable === 1 ? "" : "s"} unreadable` : "oldest inventory read"}
              />
            </KpiRow>
            <PortfolioRollup accounts={data.accounts} />
          </Frame>

          <Frame
            crumbs={["What needs attention"]}
            right={
              <div className="flex items-center gap-2">
                <Meta parts={[`${data.findings.length} findings`]} />
                {data.dismissed.length > 0 && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowDismissed((v) => !v)}>
                    <EyeOff className="size-3.5" />
                    {showDismissed ? "Hide" : "Show"} {data.dismissed.length} dismissed
                  </Button>
                )}
              </div>
            }
            bodyClassName="space-y-0 p-0 sm:p-0"
          >
            {data.findings.length === 0 ? (
              <div className="px-4 py-6 text-sm text-muted-foreground">
                Nothing needs attention. Every resource that reported a status reports a normal one.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {data.findings.map((f) => (
                  <FindingRow key={f.fingerprint} finding={f} onNavigate={onNavigate} />
                ))}
              </ul>
            )}
            {showDismissed && data.dismissed.length > 0 && (
              <ul className="divide-y divide-border border-t border-border opacity-70">
                {data.dismissed.map((f) => (
                  <FindingRow key={f.fingerprint} finding={f} onNavigate={onNavigate} />
                ))}
              </ul>
            )}
          </Frame>

          <Frame crumbs={["Accounts"]} bodyClassName="space-y-0 p-0 sm:p-0">
            <div className="divide-y divide-border">
              {data.accounts.map((a) => (
                <AccountLine key={a.id} account={a} onNavigate={onNavigate} />
              ))}
            </div>
          </Frame>
        </div>
      )}
    </QueryState>
  );
}

/** Provider and currency stay as separate groups: converting or summing them
 * here would turn an exchange-rate assumption into a financial statement. */
function PortfolioRollup({ accounts }: { accounts: CloudAccountOverview[] }) {
  const groups = new Map<string, { provider: string; currency: string; total: number; forecast: number | null; accounts: number }>();
  for (const account of accounts) {
    if (account.cost.total == null || !account.cost.currency) continue;
    const key = `${account.provider}:${account.cost.currency}`;
    const current = groups.get(key) ?? { provider: account.provider, currency: account.cost.currency, total: 0, forecast: 0, accounts: 0 };
    current.total += account.cost.total;
    current.accounts++;
    current.forecast = current.forecast == null || account.cost.forecast == null ? null : current.forecast + account.cost.forecast;
    groups.set(key, current);
  }
  const rows = [...groups.values()];
  if (rows.length === 0) return null;
  return (
    <Panel title="Cloud portfolio" description="Provider-billed spend by provider and currency. Currencies are never combined.">
      <div className="divide-y divide-border rounded-md border border-border bg-card">
        {rows.map((row) => (
          <div key={`${row.provider}:${row.currency}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-2 text-xs">
            <div className="min-w-0"><span className="font-medium text-foreground">{providerLabel(row.provider)}</span><span className="ml-1.5 text-muted-foreground">{row.accounts} account{row.accounts === 1 ? "" : "s"}</span></div>
            <span className="tabular-nums text-foreground">{fmtMoney(row.total, row.currency)}</span>
            <span className="min-w-[86px] text-right tabular-nums text-muted-foreground">{row.forecast == null ? "forecast —" : `forecast ${fmtMoney(row.forecast, row.currency)}`}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function FindingRow({
  finding: f,
  onNavigate,
}: {
  finding: CloudOverviewFinding;
  onNavigate: (tab: CloudTabTarget, accountId?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-3 py-2.5 sm:px-4">
      <div className="flex items-start gap-3">
        <StatusDot status={severityTone(f.severity)} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground">{f.title}</p>
          {f.detail && <p className="mt-0.5 text-xs text-muted-foreground">{f.detail}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <StatusPill status="neutral">{AREA_LABEL[f.area]}</StatusPill>
            <span>
              {f.accountName} · {providerLabel(f.provider)}
            </span>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="inline-flex items-center gap-0.5 hover:text-foreground"
            >
              {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Evidence
            </button>
          </div>
          {open && (
            <div className="mt-2 rounded-md border border-border bg-elev-2 px-3 py-2 text-xs">
              <ul className="space-y-0.5 font-mono text-[11px] text-foreground">
                {f.evidence.map((e, i) => (
                  <li key={i} className="break-all">
                    {e}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-muted-foreground">
                Source: {f.source} · observed {relativeTime(f.observedAt)}
                {f.resourceId && <> · resource {f.resourceId}</>}
              </p>
            </div>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 text-xs"
          onClick={() => onNavigate(AREA_TARGET[f.area], f.accountId)}
        >
          {AREA_ACTION[f.area]}
        </Button>
      </div>
      <ReviewControls finding={f} />
    </li>
  );
}

const SNOOZES: Array<{ value: string; label: string; days?: number }> = [
  { value: "7", label: "for 7 days", days: 7 },
  { value: "30", label: "for 30 days", days: 30 },
  { value: "90", label: "for 90 days", days: 90 },
  { value: "forever", label: "for good" },
];

/**
 * Approve · assign · dismiss. The decision is stored against the finding's
 * fingerprint, so it survives the overview being recomputed; a dismissal with
 * a snooze comes back on its own when the snooze ends.
 */
function ReviewControls({ finding: f }: { finding: CloudOverviewFinding }) {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId) ?? "";
  const members = useMembers(workspaceId).data?.items ?? [];
  const set = useSetCloudReview();
  const r = f.review;
  const [scheduledFor, setScheduledFor] = useState("");
  const [realizedSaving, setRealizedSaving] = useState("");
  const nameOf = (id: string | null) => members.find((m) => m.userId === id)?.name ?? "someone";
  const send = (body: Omit<CloudReviewInput, "kind" | "title" | "accountId" | "resourceId">) =>
    set.mutate({
      fingerprint: f.fingerprint,
      body: { ...body, kind: f.area, title: f.title, accountId: f.accountId, resourceId: f.resourceId },
    });
  const reviewed = r && r.state !== "open";
  const lifecycleLabel = r?.state === "scheduled"
    ? `scheduled ${r.scheduledFor ? new Date(r.scheduledFor).toLocaleString() : ""}`
    : r?.state === "implemented"
      ? "implemented — verify on a later bill"
      : r?.state === "verified"
        ? r.realizedMonthlySaving != null ? `verified ${fmtMoney(r.realizedMonthlySaving, r.savingCurrency ?? f.currency ?? "USD")}/mo` : "verified"
        : null;

  return (
    <div className="mt-2 ml-5 flex flex-wrap items-center gap-1.5 text-xs">
      {reviewed && (
        <StatusPill status={r.state === "dismissed" ? "neutral" : r.state === "approved" ? "ok" : "info"}>
          {r.state === "assigned"
            ? `assigned to ${nameOf(r.assigneeId)}`
            : r.state === "dismissed"
              ? r.snoozedUntil
                ? `dismissed until ${new Date(r.snoozedUntil).toLocaleDateString()}`
                : "dismissed"
              : lifecycleLabel ?? "approved"}
        </StatusPill>
      )}
      {reviewed && r.decidedAt && (
        <span className="text-muted-foreground">
          by {nameOf(r.decidedBy)} · {relativeTime(r.decidedAt)}
          {r.note && <> · “{r.note}”</>}
        </span>
      )}
      <span className="ml-auto flex flex-wrap items-center gap-1">
        {set.isPending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        {(!r || r.state === "open") && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => send({ state: "approved" })}>
            <Check className="size-3.5" /> Approve
          </Button>
        )}
        {(r?.state === "approved" || r?.state === "assigned") && (
          <span className="flex items-center gap-1">
            <input aria-label="Scheduled time" type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className="h-6 rounded border border-input bg-card px-1 text-[11px]" />
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" disabled={!scheduledFor} onClick={() => send({ state: "scheduled", scheduledFor: new Date(scheduledFor).toISOString(), estimatedMonthlySaving: f.estimatedMonthlySaving, savingCurrency: f.currency })}>
              Schedule
            </Button>
          </span>
        )}
        {r?.state === "scheduled" && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => send({ state: "implemented" })}>Mark implemented</Button>
        )}
        {r?.state === "implemented" && (f.currency || r.savingCurrency) && (
          <span className="flex items-center gap-1">
            <input aria-label="Realized monthly saving" inputMode="decimal" value={realizedSaving} onChange={(e) => setRealizedSaving(e.target.value.replace(/[^\d.]/g, ""))} placeholder="RM/mo" className="h-6 w-16 rounded border border-input bg-card px-1 text-[11px]" />
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" disabled={!realizedSaving} onClick={() => send({ state: "verified", realizedMonthlySaving: Number(realizedSaving), savingCurrency: r.savingCurrency ?? f.currency ?? undefined })}>Verify saving</Button>
          </span>
        )}
        <Select
          value={null}
          onValueChange={(v) => v && send({ state: "assigned", assigneeId: v })}
        >
          <SelectTrigger className="h-6 w-auto gap-1 border-0 bg-transparent px-1.5 text-xs shadow-none">
            <UserPlus className="size-3.5" />
            <SelectValue placeholder="Assign" />
          </SelectTrigger>
          <SelectContent>
            {members.map((m) => (
              <SelectItem key={m.userId} value={m.userId}>
                {m.name} · {m.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {r?.state !== "dismissed" ? (
          <Select
            value={null}
            onValueChange={(v) => {
              const s = SNOOZES.find((x) => x.value === v);
              if (s) send({ state: "dismissed", snoozeDays: s.days });
            }}
          >
            <SelectTrigger className="h-6 w-auto gap-1 border-0 bg-transparent px-1.5 text-xs shadow-none">
              <EyeOff className="size-3.5" />
              <SelectValue placeholder="Dismiss" />
            </SelectTrigger>
            <SelectContent>
              {SNOOZES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  Dismiss {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {reviewed && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => send({ state: "open" })}>
            <RotateCcw className="size-3.5" /> Reopen
          </Button>
        )}
      </span>
      {set.isError && <span className="w-full text-error">{(set.error as Error).message}</span>}
    </div>
  );
}

function AccountLine({
  account: a,
  onNavigate,
}: {
  account: CloudAccountOverview;
  onNavigate: (tab: CloudTabTarget, accountId?: string) => void;
}) {
  const problems = a.inventory.problems.length;
  const tone: Status =
    a.inventory.state === "error"
      ? "error"
      : a.inventory.problems.some((p) => p.tone === "error")
        ? "error"
        : problems > 0
          ? "warn"
          : "ok";
  return (
    <div className="space-y-2 px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <StatusDot status={tone} />
          <span className="truncate text-sm font-medium text-foreground">{a.name}</span>
          <span className="text-xs text-muted-foreground">{providerLabel(a.provider)}</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-4 text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Activity className="size-3.5" />
            {a.inventory.state === "error"
              ? "inventory unreadable"
              : `${a.inventory.total} resources${problems > 0 ? ` · ${problems} not normal` : ""}`}
          </span>
          <span className="inline-flex items-center gap-1">
            <Wallet className="size-3.5" />
            {a.cost.total != null && a.cost.currency
              ? `${fmtMoney(a.cost.total, a.cost.currency)} so far`
              : "spend unavailable"}
            {a.cost.forecast != null && a.cost.currency && <> · forecast {fmtMoney(a.cost.forecast, a.cost.currency)}</>}
          </span>
          {a.signals.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <PiggyBank className="size-3.5" />
              {a.signals.length} signal{a.signals.length === 1 ? "" : "s"}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" />
            read {relativeTime(a.inventory.readAt)}
          </span>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onNavigate("resources", a.id)}>
              Resources
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onNavigate("costs", a.id)}>
              Costs
            </Button>
          </div>
        </div>
      </div>
      {a.inventory.state === "ok" && a.inventory.total > 0 && <TypeMix byType={a.inventory.byType} />}
      {a.gaps.length > 0 && (
        <ul className={cn("space-y-0.5 text-xs text-muted-foreground")}>
          {a.gaps.map((g) => (
            <li key={g}>Not available: {g}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TypeMix({ byType }: { byType: Record<string, number> }) {
  const entries = Object.entries(byType).sort((x, y) => y[1] - x[1]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([type, n]) => (
        <span key={type} className="rounded-sm bg-elev-2 px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
          {type} {n}
        </span>
      ))}
    </div>
  );
}
