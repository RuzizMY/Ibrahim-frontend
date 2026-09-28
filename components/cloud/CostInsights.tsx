"use client";

// What the bill does not say on its face: the parts of the invoice that are not
// usage, how well the commitments are being used, what the provider itself
// flagged, and — behind an explicit press — the workspace model's reading of all
// of it.
//
// The line this file holds: **no number here was invented.** A saving is shown
// only when the PROVIDER stated it; everything else says "not priced", because a
// figure somebody might budget against must have an author.

import { useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Gift,
  Info,
  Loader2,
  PiggyBank,
  Server,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { fmtMoney } from "@/components/cloud/shared";
import { StatusPill, type Status } from "@/components/ops";
import {
  useAnalyzeCloudCost,
  useCloudCostAnalysis,
  useCloudCostCapabilities,
  useCloudCostExtras,
  useCloudCostSignals,
} from "@/hooks/api/useCloudAccounts";
import type { CloudAccount, CostAnalysis, CostSignal } from "@/lib/api/endpoints/cloud-accounts";

const Section = ({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: React.ElementType;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Icon className="size-4 text-fg-subtle" />
        {title}
      </div>
      {action}
    </div>
    {children}
  </div>
);

/** A commitment nobody uses is the most expensive line on a bill nobody reads. */
function UtilizationBar({ pct, label, detail }: { pct: number; label: string; detail: string }) {
  const poor = pct < 80;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-foreground">{label}</span>
        <span className={cn("tabular-nums", poor ? "text-warn" : "text-ok")}>{pct.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", poor ? "bg-warn" : "bg-ok")}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      <div className="tabular-nums text-[11px] text-fg-subtle">{detail}</div>
    </div>
  );
}

// ─── credits, commitments, anomalies, forecast ───────────────────────────────

export function CostExtrasPanel({
  accountId,
  period,
  currency,
}: {
  accountId: string;
  period: { from: string; to: string };
  currency: string;
}) {
  const caps = useCloudCostCapabilities(accountId);
  const supported = caps.data?.extras.credits || caps.data?.extras.commitments || caps.data?.extras.forecast;
  const extras = useCloudCostExtras(accountId, period, supported === true);

  if (caps.data && !supported) {
    // The panel that used to sit here promised savings and credits it never had.
    // Saying which provider cannot report them is more useful than a dashed box.
    return (
      <div className="flex items-start gap-1.5 rounded-md bg-elev-2 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-3 shrink-0 text-fg-subtle" />
        <span>
          {caps.data.provider} exposes no credits, commitment utilization or spend forecast through its API, so
          nothing is shown here rather than zeroes that would read as “none”.
        </span>
      </div>
    );
  }

  if (extras.isLoading) {
    return (
      <div className="flex h-20 items-center justify-center rounded-lg border border-border bg-elev-2 text-fg-subtle">
        <Loader2 className="size-4 animate-spin" />
      </div>
    );
  }
  if (extras.isError || !extras.data) return null;
  const data = extras.data;

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {data.forecast && (
        <Section icon={TrendingUp} title="Forecast">
          <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {fmtMoney(data.forecast.amount, data.forecast.currency)}
          </div>
          <div className="text-[11px] text-fg-subtle">
            The provider’s own projection for {data.forecast.from} → {data.forecast.to}.
          </div>
        </Section>
      )}

      <Section icon={Gift} title="Credits, refunds & tax">
        {data.credits == null ? (
          // null is "the provider would not tell us" — not "there were none".
          <div className="text-[11px] text-fg-subtle">
            Not readable with these credentials, so nothing is claimed either way.
          </div>
        ) : data.credits.length === 0 ? (
          <div className="text-[11px] text-fg-subtle">
            Every line this period was usage — no credits, refunds or tax.
          </div>
        ) : (
          <div className="space-y-1">
            {data.credits.map((c, i) => (
              <div key={`${c.service}-${i}`} className="flex items-center justify-between text-[11px]">
                <span className="min-w-0 truncate text-muted-foreground">{c.service}</span>
                <span className={cn("tabular-nums", c.cost < 0 ? "text-ok" : "text-foreground")}>
                  {fmtMoney(c.cost, c.currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {(data.savingsPlans || data.reservations) && (
        <Section icon={PiggyBank} title="Commitments">
          <div className="space-y-3">
            {data.savingsPlans && (
              <UtilizationBar
                pct={data.savingsPlans.utilizationPct}
                label="Savings Plans"
                detail={`${fmtMoney(data.savingsPlans.unusedCommitment, currency)} of commitment unused${
                  data.savingsPlans.netSavings != null
                    ? ` · ${fmtMoney(data.savingsPlans.netSavings, currency)} saved`
                    : ""
                }`}
              />
            )}
            {data.reservations && (
              <UtilizationBar
                pct={data.reservations.utilizationPct}
                label="Reserved instances"
                detail={`${data.reservations.usedHours.toFixed(0)} of ${data.reservations.purchasedHours.toFixed(
                  0,
                )} purchased hours used`}
              />
            )}
          </div>
        </Section>
      )}

      {data.anomalies.length > 0 && (
        <Section icon={AlertTriangle} title="Provider anomaly detection">
          <div className="space-y-2">
            {data.anomalies.slice(0, 5).map((a) => (
              <div key={a.id} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="truncate text-foreground">{a.service}</span>
                  <span className="tabular-nums text-warn">
                    +{fmtMoney(a.totalImpact, currency)}
                    {a.impactPct != null ? ` (+${a.impactPct.toFixed(0)}%)` : ""}
                  </span>
                </div>
                <div className="tabular-nums text-[11px] text-fg-subtle">
                  from {a.startDate}
                  {a.region ? ` · ${a.region}` : ""}
                  {a.usageType ? ` · ${a.usageType}` : ""}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

// ─── the model-free half ─────────────────────────────────────────────────────

const SIGNAL_LABEL: Record<CostSignal["kind"], string> = {
  stopped_instance: "Stopped",
  idle_load_balancer: "Idle",
  unhealthy_targets: "No healthy targets",
  nat_gateway: "NAT gateway",
  rightsizing: "Right-size",
};

/**
 * Findings that never needed a model: what the account's own inventory proves,
 * plus the provider's priced rightsizing recommendations. Shown whether or not
 * the assistant is enabled, because none of it depends on one.
 */
export function CostSignalsPanel({ accountId, period }: { accountId: string; period: { from: string; to: string } }) {
  const query = useCloudCostSignals(accountId, period);
  const signals = query.data?.signals ?? [];

  if (query.isLoading) {
    return (
      <div className="flex h-16 items-center justify-center rounded-lg border border-border bg-elev-2 text-fg-subtle">
        <Loader2 className="size-4 animate-spin" />
      </div>
    );
  }
  if (signals.length === 0) return null;

  const priced = signals.filter((s) => s.estimatedMonthlySaving != null);
  const pricedTotal = priced.reduce((sum, s) => sum + (s.estimatedMonthlySaving ?? 0), 0);

  return (
    <Section icon={Server} title={`Worth a look (${signals.length})`}>
      {priced.length > 0 && (
        <div className="rounded-md bg-ok/12 px-2.5 py-1.5 tabular-nums text-[11px] text-ok">
          {fmtMoney(pricedTotal, priced[0]!.currency ?? "USD")}/month across {priced.length} resource
          {priced.length === 1 ? "" : "s"} — priced by the provider, not by us.
        </div>
      )}
      <div className="space-y-1.5">
        {signals.map((s) => (
          <div key={`${s.kind}-${s.resourceId}`} className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded-full bg-elev-3 px-1.5 text-[11px] text-muted-foreground">
                  {SIGNAL_LABEL[s.kind].toLowerCase()}
                </span>
                <span className="truncate text-xs text-foreground">{s.name}</span>
              </div>
              <div className="truncate text-[11px] text-fg-subtle" title={s.detail}>
                {s.detail}
                {s.region ? ` · ${s.region}` : ""}
              </div>
            </div>
            <span className="shrink-0 text-[11px] tabular-nums">
              {s.estimatedMonthlySaving != null ? (
                <span className="text-ok">{fmtMoney(s.estimatedMonthlySaving, s.currency ?? "USD")}/mo</span>
              ) : (
                <span className="text-fg-subtle">not priced</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ─── the analysis ────────────────────────────────────────────────────────────

const SEVERITY_TONE: Record<string, Status> = {
  high: "error",
  medium: "warn",
  low: "neutral",
};

function AnalysisBody({ analysis }: { analysis: CostAnalysis }) {
  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-foreground">{analysis.summary}</p>

      {analysis.pricedMonthlySaving && (
        <div className="rounded-md bg-ok/12 px-2.5 py-2 tabular-nums text-[11px] text-ok">
          {fmtMoney(analysis.pricedMonthlySaving.amount, analysis.pricedMonthlySaving.currency)}/month is priced by
          the provider across {analysis.pricedMonthlySaving.from} resource
          {analysis.pricedMonthlySaving.from === 1 ? "" : "s"}. Everything else below is deliberately unpriced.
        </div>
      )}

      {analysis.drivers.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-foreground">What the bill is</div>
          {analysis.drivers.map((d) => (
            <div key={d.service} className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="truncate text-foreground">{d.service}</span>
                <span className="shrink-0 tabular-nums text-fg-subtle">
                  {(d.share * 100).toFixed(0)}%
                  {d.changePct != null ? ` · ${d.changePct > 0 ? "+" : ""}${d.changePct.toFixed(0)}%` : ""}
                </span>
              </div>
              <div className="text-[11px] leading-relaxed text-muted-foreground">{d.why}</div>
            </div>
          ))}
        </div>
      )}

      {analysis.findings.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">Findings</div>
          {analysis.findings.map((f, i) => (
            <div key={`${f.title}-${i}`} className="space-y-1.5 rounded-md border border-border bg-card p-2.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs text-foreground">{f.title}</span>
                <StatusPill status={SEVERITY_TONE[f.severity] ?? "neutral"} className="w-[74px] justify-center">
                  {f.severity}
                </StatusPill>
              </div>
              <div className="flex flex-wrap items-center gap-1 tabular-nums text-[11px] text-fg-subtle">
                {/* FACT vs INFERENCE is the whole contract with the reader:
                    a correlation must never be shown as a cause. */}
                <StatusPill status={f.label === "FACT" ? "ok" : "neutral"}>{f.label.toLowerCase()}</StatusPill>
                {f.service && <span className="rounded-full bg-elev-3 px-1.5 text-[11px] text-muted-foreground">{f.service}</span>}
                {f.resourceId && <span className="rounded-full bg-elev-3 px-1.5 text-[11px] text-muted-foreground">{f.resourceId}</span>}
                <span>{Math.round(f.confidence * 100)}% confident</span>
              </div>
              {f.evidence.length > 0 && (
                <ul className="space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {f.evidence.map((e, j) => (
                    <li key={j}>· {e}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {analysis.recommendations.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">Recommendations</div>
          {analysis.recommendations.map((r, i) => (
            <div key={`${r.title}-${i}`} className="space-y-1.5 rounded-md border border-border bg-card p-2.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs text-foreground">{r.title}</span>
                <span className="shrink-0 text-[11px] tabular-nums">
                  {r.estimatedMonthlySaving != null ? (
                    <span className="text-ok">
                      {fmtMoney(r.estimatedMonthlySaving, r.currency ?? "USD")}/mo
                    </span>
                  ) : (
                    <span className="text-fg-subtle">not priced</span>
                  )}
                </span>
              </div>
              <div className="text-[11px] leading-relaxed text-muted-foreground">{r.action}</div>
              {r.steps.length > 0 && (
                <ol className="ml-3 list-decimal space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {r.steps.map((s, j) => (
                    <li key={j}>{s}</li>
                  ))}
                </ol>
              )}
              <div className="flex flex-wrap items-center gap-1">
                <span className="rounded-full bg-elev-3 px-1.5 text-[11px] text-muted-foreground">{r.effort} effort</span>
                {r.resourceId && <span className="rounded-full bg-elev-3 px-1.5 text-[11px] text-muted-foreground">{r.resourceId}</span>}
              </div>
              {r.risk && <div className="rounded-md bg-warn/12 px-2 py-1 text-[11px] text-warn">Risk: {r.risk}</div>}
            </div>
          ))}
        </div>
      )}

      {/* The validator's own report. Hiding what it dropped would make the
          guarantee unverifiable to the person acting on the rest. */}
      {analysis.warnings.length > 0 && (
        <div className="space-y-1 rounded-md bg-warn/12 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-warn">
            <Ban className="size-3" /> Dropped before you saw it
          </div>
          <ul className="space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {analysis.warnings.map((w, i) => (
              <li key={i}>· {w}</li>
            ))}
          </ul>
        </div>
      )}

      {analysis.gaps.length > 0 && (
        <div className="space-y-1 rounded-md border border-border bg-card p-2.5">
          <div className="text-[11px] font-medium text-foreground">Not readable for this account</div>
          <ul className="space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {analysis.gaps.map((g, i) => (
              <li key={i}>· {g}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="tabular-nums text-[11px] text-fg-subtle">
        {analysis.model} · {new Date(analysis.generatedAt).toLocaleString()} · {analysis.period.from} →{" "}
        {analysis.period.to}
      </div>
    </div>
  );
}

export function CostAnalysisPanel({
  account,
  period,
}: {
  account: CloudAccount;
  period: { from: string; to: string };
}) {
  const stored = useCloudCostAnalysis(account.id, period);
  const analyze = useAnalyzeCloudCost(account.id);
  const [error, setError] = useState<string | null>(null);

  // The mutation's own result wins over the stored one so a re-run does not
  // flash the previous answer while the query refetches.
  const analysis = analyze.data?.analysis ?? stored.data?.analysis ?? null;

  const run = (force: boolean) => {
    setError(null);
    analyze.mutate(
      { ...period, force },
      { onError: (err) => setError(err instanceof Error ? err.message : "Analysis failed") },
    );
  };

  return (
    <Section
      icon={Sparkles}
      title="Analysis"
      action={
        <div className="flex items-center gap-1">
          <ExplainWithAssistant
            scope={{ kind: "cloud_account", id: account.id, label: account.name }}
            seed={`What is driving the ${account.provider} bill for ${account.name} between ${period.from} and ${period.to}, and what should we change?`}
            label="Ask about this bill"
            variant="ghost"
            size="sm"
          />
          <Button
            size="sm"
            variant={analysis ? "outline" : "default"}
            className="h-7 px-2 text-[11px]"
            disabled={analyze.isPending}
            onClick={() => run(Boolean(analysis))}
          >
            {analyze.isPending ? (
              <Loader2 className="mr-1 size-3 animate-spin" />
            ) : (
              <Sparkles className="mr-1 size-3" />
            )}
            {analysis ? "Re-run" : "Analyze this bill"}
          </Button>
        </div>
      }
    >
      {error && (
        <div className="flex items-start gap-1.5 rounded-md bg-error/12 p-2.5 text-[11px] leading-relaxed text-error">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {stored.isLoading ? (
        <div className="flex h-16 items-center justify-center text-fg-subtle">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : analysis ? (
        <AnalysisBody analysis={analysis} />
      ) : (
        <div className="space-y-1.5">
          <div className="text-[11px] leading-relaxed text-muted-foreground">
            Reads this window’s bill, its per-service change, the provider’s own recommendations and this account’s
            inventory, then explains what is driving the cost and what to change.
          </div>
          <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-subtle">
            <Check className="mt-0.5 size-3 shrink-0 text-ok" />
            <span>
              Nothing here is applied for you, and no saving is quoted unless the provider priced it. Opening this tab
              costs nothing — the model only runs when you press the button.
            </span>
          </div>
        </div>
      )}
    </Section>
  );
}
