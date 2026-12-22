"use client";

// Cloud overview (docs/CLOUD.md "One-glance Cloud overview") — read top to
// bottom in five seconds: one status line, three numbers, then the findings
// list filtered by area. Plain language first, evidence second: a finding
// reads as a sentence and opens (click) into its ids, regions and numbers plus
// the review controls. A source that could not be read is said to be missing,
// never drawn as zero.

import { useState } from "react";
import {
  ArrowRight,
  BadgePercent,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  DatabaseZap,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  UserPlus,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import {
  FilterChips,
  Frame,
  Legend,
  Meta,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  StatusPill,
  TickStrip,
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
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

export type CloudTabTarget = "architecture" | "resources" | "costs" | "plan";

/** Chip groups — freshness and connection are one question ("can we read it?"). */
export type AreaChip = "all" | "reliability" | "cost" | "optimisation" | "data";
const CHIP_OF: Record<CloudFindingArea, Exclude<AreaChip, "all">> = {
  reliability: "reliability",
  cost: "cost",
  optimisation: "optimisation",
  freshness: "data",
  connection: "data",
};
const CHIP_LABEL: Record<AreaChip, string> = {
  all: "All",
  reliability: "Reliability",
  cost: "Cost",
  optimisation: "Savings",
  data: "Data & access",
};

/** Where a finding's action goes — the tab that holds its evidence. */
const AREA_TARGET: Record<CloudFindingArea, CloudTabTarget> = {
  reliability: "architecture",
  cost: "costs",
  optimisation: "plan",
  freshness: "resources",
  connection: "resources",
};

const AREA_ACTION: Record<CloudFindingArea, string> = {
  reliability: "Locate",
  cost: "See the bill",
  optimisation: "Compare",
  freshness: "Open account",
  connection: "Open account",
};

const severityTone = (s: CloudOverviewFinding["severity"]): Status =>
  s === "error" ? "error" : s === "warn" ? "warn" : "info";

/** a budget used past 100% is over, past 80% is close */
const budgetTone = (used: number): Status => (used >= 1 ? "error" : used >= 0.8 ? "warn" : "ok");

const providerLabel = (p: string) => CLOUD_PROVIDERS.find((x) => x.key === p)?.label ?? p;

export function CloudOverview({
  filter,
  onNavigate,
  onScope,
  onConnect,
  chip,
  onChipChange,
}: {
  filter: CloudFilter;
  /** the findings filter — the page owns it so Costs can open "Savings" */
  chip: AreaChip;
  onChipChange: (chip: AreaChip) => void;
  onNavigate: (tab: CloudTabTarget, accountId?: string) => void;
  /** narrow the whole page to one account (the topbar switcher) */
  onScope: (accountId: string) => void;
  onConnect: () => void;
}) {
  const q = useCloudOverview(filter);
  const refresh = useRefreshCloudOverview(filter);
  const [showDismissed, setShowDismissed] = useState(false);
  const data = q.data;

  const findings = data?.findings ?? [];
  const attention = findings.filter((f) => f.severity !== "info");
  const failing = findings.filter((f) => f.severity === "error").length;
  const shown = data?.accounts.reduce((s, a) => s + a.inventory.total, 0) ?? 0;
  const unfiltered = data?.accounts.reduce((s, a) => s + a.inventory.unfilteredTotal, 0) ?? 0;

  const headlineTone: Status =
    data?.headline.state === "healthy"
      ? "ok"
      : data?.headline.state === "attention"
        ? failing > 0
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

  // Spend is never summed across currencies: the first currency is the tile,
  // the rest are named in its hint.
  const primarySpend = data?.spend[0];
  const otherCurrencies = (data?.spend ?? []).slice(1);

  // Savings only count when the provider priced them, in the tile's currency.
  const savingCurrency = findings.find((f) => f.estimatedMonthlySaving != null)?.currency ?? null;
  const priced = findings.filter((f) => f.estimatedMonthlySaving != null && f.currency === savingCurrency);
  const pricedTotal = priced.reduce((s, f) => s + (f.estimatedMonthlySaving ?? 0), 0);
  const leads = findings.filter((f) => f.area === "optimisation").length;

  const chipCounts = findings.reduce<Record<string, number>>((acc, f) => {
    const c = CHIP_OF[f.area];
    acc[c] = (acc[c] ?? 0) + 1;
    return acc;
  }, {});
  const chips: { value: AreaChip; label: string; count?: number }[] = [
    { value: "all", label: CHIP_LABEL.all, count: findings.length },
    ...(["reliability", "cost", "optimisation", "data"] as const)
      .filter((c) => (chipCounts[c] ?? 0) > 0)
      .map((c) => ({ value: c, label: CHIP_LABEL[c], count: chipCounts[c] })),
  ];
  // a chip with nothing behind it (e.g. Costs opened "Savings" and there are none) reads as All
  const active: AreaChip = chips.some((c) => c.value === chip) ? chip : "all";
  const visible = active === "all" ? findings : findings.filter((f) => CHIP_OF[f.area] === active);

  // card evidence — the one item worth opening behind each number
  const worstFinding = findings.find((f) => f.severity === "error") ?? findings.find((f) => f.severity === "warn") ?? null;
  const optimisation = findings.filter((f) => f.area === "optimisation");
  const largestSaving = [...priced].sort((a, b) => (b.estimatedMonthlySaving ?? 0) - (a.estimatedMonthlySaving ?? 0))[0] ?? null;
  // budgets only in the spend card's own currency — never compared across currencies
  const tightestBudget =
    (data?.accounts ?? [])
      .flatMap((a) => a.cost.budgets)
      .filter((b) => b.limit > 0 && b.currency === primarySpend?.currency)
      .sort((a, b) => b.actual / b.limit - a.actual / a.limit)[0] ?? null;
  const spendUnreadable = (data?.accounts ?? []).filter((a) => a.cost.state === "error").length;
  const dataFindings = chipCounts.data ?? 0;
  const accountTones: Status[] = (data?.accounts ?? []).map((a) =>
    a.inventory.state === "error" ? "error" : a.cost.state === "error" || a.gaps.length > 0 ? "warn" : "ok",
  );
  const worstAccount =
    (data?.accounts ?? []).find((a) => a.inventory.state === "error") ??
    [...(data?.accounts ?? [])].filter((a) => a.gaps.length > 0).sort((a, b) => b.gaps.length - a.gaps.length)[0] ??
    null;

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
          {/* One status line: the verdict, its sentence, and how fresh it is. */}
          <div className="surface-highlight flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <StatusDot status={headlineTone} className="mt-2" />
              <div className="min-w-0">
                <p className="text-base font-semibold text-foreground">{headlineWord}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{data.headline.text}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Meta
                parts={[
                  `${data.accounts.length} account${data.accounts.length === 1 ? "" : "s"}`,
                  shown === unfiltered ? `${shown} resources` : `${shown} of ${unfiltered} resources`,
                  oldestRead ? `read ${relativeTime(oldestRead)}` : null,
                  unreadable > 0 ? <span className="text-error">{unreadable} unreadable</span> : null,
                ]}
              />
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="Re-read accounts"
                title="Re-read accounts"
                disabled={refresh.isPending}
                onClick={() => refresh.mutate()}
              >
                {refresh.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
            <StatCard
              icon={<TriangleAlert />}
              title="Needs attention"
              subtitle="reliability, cost and access"
              value={attention.length}
              context={`of ${findings.length} finding${findings.length === 1 ? "" : "s"}`}
              badge={
                failing > 0
                  ? { status: "error", label: `${failing} failing` }
                  : attention.length > 0
                    ? { status: "warn", label: `${attention.length} to review` }
                    : { status: "ok", label: "nothing flagged" }
              }
              detail={
                worstFinding ? (
                  <StatDetail label="Worst" aside={worstFinding.accountName}>
                    {worstFinding.title}
                  </StatDetail>
                ) : undefined
              }
              chart={<TickStrip items={findings.map((f) => severityTone(f.severity))} />}
              footer={
                <Legend
                  keepZero
                  items={[
                    { status: "error", label: "failing", value: failing },
                    { status: "warn", label: "to review", value: attention.length - failing },
                    { status: "info", label: "for information", value: findings.length - attention.length },
                  ]}
                />
              }
            />
            <StatCard
              icon={<Wallet />}
              title="Spend this month"
              subtitle={primarySpend ? `${primarySpend.accounts} account${primarySpend.accounts === 1 ? "" : "s"} in ${primarySpend.currency}` : "provider billing"}
              value={primarySpend ? fmtMoney(primarySpend.total, primarySpend.currency) : "—"}
              context={
                !primarySpend
                  ? "spend could not be read"
                  : primarySpend.forecast != null
                    ? `forecast ${fmtMoney(primarySpend.forecast, primarySpend.currency)}`
                    : "no provider forecast"
              }
              badge={
                data.counts.cost > 0
                  ? { status: "warn", label: `${data.counts.cost} cost finding${data.counts.cost === 1 ? "" : "s"}` }
                  : null
              }
              detail={
                tightestBudget ? (
                  <StatDetail
                    label="Budget"
                    aside={`${Math.round((tightestBudget.actual / tightestBudget.limit) * 100)}% of ${fmtMoney(tightestBudget.limit, tightestBudget.currency)}`}
                  >
                    {tightestBudget.name}
                  </StatDetail>
                ) : undefined
              }
              chart={
                tightestBudget ? (
                  <SegmentBar
                    parts={[
                      { status: budgetTone(tightestBudget.actual / tightestBudget.limit), value: tightestBudget.actual },
                      { status: "neutral", value: Math.max(0, tightestBudget.limit - tightestBudget.actual) },
                    ]}
                  />
                ) : undefined
              }
              onClick={() => onNavigate("costs")}
              footer={
                <>
                  {otherCurrencies.map((sp) => (
                    <span key={sp.currency} className="tabular-nums">
                      + {fmtMoney(sp.total, sp.currency)}
                    </span>
                  ))}
                  {spendUnreadable > 0 ? (
                    <span className="text-error">
                      {spendUnreadable} account{spendUnreadable === 1 ? "" : "s"} missing, not zero
                    </span>
                  ) : otherCurrencies.length === 0 ? (
                    <span>{tightestBudget ? "budget used so far" : "No budget set"}</span>
                  ) : null}
                </>
              }
            />
            <StatCard
              icon={<BadgePercent />}
              title="Possible savings"
              subtitle="priced by the provider"
              value={priced.length > 0 && savingCurrency ? `${fmtMoney(pricedTotal, savingCurrency)}/mo` : "—"}
              context={priced.length === 0 && leads > 0 ? "not priced" : undefined}
              badge={
                priced.length > 0
                  ? { status: "ok", label: `${priced.length} priced` }
                  : leads > 0
                    ? { status: "neutral", label: `${leads} lead${leads === 1 ? "" : "s"}` }
                    : null
              }
              detail={
                largestSaving && largestSaving.currency ? (
                  <StatDetail
                    label="Largest"
                    aside={`${fmtMoney(largestSaving.estimatedMonthlySaving ?? 0, largestSaving.currency)}/mo`}
                  >
                    {largestSaving.title}
                  </StatDetail>
                ) : leads === 0 ? (
                  <StatDetail label="Leads">nothing flagged</StatDetail>
                ) : undefined
              }
              chart={<TickStrip items={optimisation.map((f) => (f.estimatedMonthlySaving != null ? "ok" : "neutral"))} />}
              footer={
                <Legend
                  keepZero
                  items={[
                    { status: "ok", label: "priced", value: priced.length },
                    { status: "neutral", label: "not priced", value: leads - priced.length },
                  ]}
                />
              }
              onClick={leads > 0 ? () => onChipChange(active === "optimisation" ? "all" : "optimisation") : undefined}
              pressed={active === "optimisation"}
            />
            <StatCard
              icon={<DatabaseZap />}
              title="Data freshness"
              subtitle={`${data.accounts.length} account${data.accounts.length === 1 ? "" : "s"} · ${
                shown === unfiltered ? `${shown} resources` : `${shown} of ${unfiltered} resources`
              }`}
              value={oldestRead ? relativeTime(oldestRead) : "—"}
              context={oldestRead ? "oldest read" : "not read yet"}
              badge={
                unreadable > 0
                  ? { status: "error", label: `${unreadable} unreadable` }
                  : dataFindings > 0
                    ? { status: "warn", label: `${dataFindings} to check` }
                    : { status: "ok", label: "current" }
              }
              detail={
                worstAccount ? (
                  <StatDetail
                    label={worstAccount.inventory.state === "error" ? "Unreadable" : "Gaps"}
                    aside={
                      worstAccount.inventory.state === "error"
                        ? providerLabel(worstAccount.provider)
                        : `${worstAccount.gaps.length} not available`
                    }
                  >
                    {worstAccount.name}
                  </StatDetail>
                ) : undefined
              }
              chart={<TickStrip items={accountTones} />}
              footer={
                <Legend
                  keepZero
                  items={[
                    { status: "ok", label: "fully read", value: accountTones.filter((t) => t === "ok").length },
                    { status: "warn", label: "partly read", value: accountTones.filter((t) => t === "warn").length },
                    { status: "error", label: "unreadable", value: unreadable },
                  ]}
                />
              }
              onClick={dataFindings > 0 ? () => onChipChange(active === "data" ? "all" : "data") : undefined}
              pressed={active === "data"}
            />
          </div>

          <Frame
            crumbs={["What needs attention"]}
            description="Click a finding for its evidence and to approve, assign or dismiss it."
            right={
              data.dismissed.length > 0 && (
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowDismissed((v) => !v)}>
                  <EyeOff className="size-3.5" />
                  {showDismissed ? "Hide" : "Show"} {data.dismissed.length} dismissed
                </Button>
              )
            }
            bodyClassName="space-y-0 p-0 sm:p-0"
          >
            {findings.length === 0 ? (
              <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                <Check className="size-4 text-ok" />
                Nothing needs attention. Every resource that reported a status reports a normal one.
              </div>
            ) : (
              <>
                {chips.length > 2 && <FilterChips options={chips} value={active} onChange={onChipChange} />}
                <ul className="divide-y divide-border">
                  {visible.map((f) => (
                    <FindingRow key={f.fingerprint} finding={f} onNavigate={onNavigate} />
                  ))}
                </ul>
              </>
            )}
            {showDismissed && data.dismissed.length > 0 && (
              <ul className="divide-y divide-border border-t border-border opacity-70">
                {data.dismissed.map((f) => (
                  <FindingRow key={f.fingerprint} finding={f} onNavigate={onNavigate} />
                ))}
              </ul>
            )}
          </Frame>

          {/* One account in scope: the status line already says everything this list would. */}
          {data.accounts.length > 1 && (
            <Frame
              crumbs={["Accounts"]}
              description="Click an account to narrow every tab to it."
              bodyClassName="space-y-0 p-0 sm:p-0"
            >
              <div className="divide-y divide-border">
                {data.accounts.map((a) => (
                  <AccountLine key={a.id} account={a} onScope={onScope} onNavigate={onNavigate} />
                ))}
              </div>
            </Frame>
          )}
        </div>
      )}
    </QueryState>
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
  const r = f.review;
  return (
    <li className={cn("transition-colors", open && "bg-muted/30")}>
      <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <StatusDot status={severityTone(f.severity)} className="mt-1.5" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-foreground">{f.title}</span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {f.accountName} · {providerLabel(f.provider)}
              {f.detail && <> · {f.detail}</>}
            </span>
          </span>
          {open ? (
            <ChevronDown className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
        {f.estimatedMonthlySaving != null && f.currency && (
          <span className="hidden shrink-0 text-xs tabular-nums text-ok sm:inline">
            {fmtMoney(f.estimatedMonthlySaving, f.currency)}/mo
          </span>
        )}
        {r && r.state !== "open" && (
          <StatusPill status={r.state === "dismissed" ? "neutral" : r.state === "approved" ? "ok" : "info"} className="hidden sm:inline-flex">
            {r.state}
          </StatusPill>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 text-xs"
          onClick={() => onNavigate(AREA_TARGET[f.area], f.accountId)}
        >
          {AREA_ACTION[f.area]}
          <ArrowRight className="size-3" />
        </Button>
      </div>
      {open && (
        <div className="space-y-2 px-3 pb-3 sm:px-4 sm:pl-10">
          <div className="rounded-md border border-border bg-elev-2 px-3 py-2 text-xs">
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
          <ReviewControls finding={f} />
        </div>
      )}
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
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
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
  onScope,
  onNavigate,
}: {
  account: CloudAccountOverview;
  onScope: (accountId: string) => void;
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
    <div className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 hover:bg-muted/40 sm:px-4">
      <button
        type="button"
        onClick={() => onScope(a.id)}
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-4 text-left text-xs tabular-nums"
      >
        <span className="flex min-w-0 items-center gap-2">
          <StatusDot status={tone} />
          <span className="truncate text-sm font-medium text-foreground">{a.name}</span>
          <span className="shrink-0 text-muted-foreground">{providerLabel(a.provider)}</span>
        </span>
        <span className="truncate text-muted-foreground">
          {a.inventory.state === "error" ? (
            <span className="text-error">inventory unreadable</span>
          ) : (
            <>
              <span className="text-foreground">{a.inventory.total}</span> resources
              {problems > 0 && <span className="text-warn"> · {problems} not normal</span>}
            </>
          )}
        </span>
        <span className="truncate text-muted-foreground">
          {a.cost.total != null && a.cost.currency ? (
            <>
              <span className="text-foreground">{fmtMoney(a.cost.total, a.cost.currency)}</span>
              {a.cost.forecast != null && <> → {fmtMoney(a.cost.forecast, a.cost.currency)}</>}
            </>
          ) : (
            "spend unavailable"
          )}
        </span>
        <span
          className="text-fg-subtle"
          title={a.gaps.length > 0 ? `Not available: ${a.gaps.join("; ")}` : undefined}
        >
          read {relativeTime(a.inventory.readAt)}
          {a.gaps.length > 0 && ` · ${a.gaps.length} gap${a.gaps.length === 1 ? "" : "s"}`}
        </span>
      </button>
      <div className="flex gap-1 opacity-60 transition-opacity group-hover:opacity-100">
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onNavigate("costs", a.id)}>
          Costs
        </Button>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onNavigate("resources", a.id)}>
          Resources
        </Button>
      </div>
    </div>
  );
}
