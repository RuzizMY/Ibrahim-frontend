"use client";

// Cloud billing — per-account cost over a chosen window, with per-service
// breakdown. AWS Cost Explorer granularity is MONTHLY server-side.

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlertTriangle, Calendar, Loader2 } from "lucide-react";
import { useInfraCloudAccounts, useCloudCost } from "@/hooks/api/useCloudAccounts";
import type { CloudAccount } from "@/lib/api/endpoints/cloud-accounts";
import { AccountPicker, fmtMoney, NoCloudAccounts } from "@/components/cloud/shared";
import { ServiceBreakdown } from "@/components/cloud/CostDetail";
import { Meta, Panel } from "@/components/ops";
import { CostAllocationPanel, CostAnalysisPanel, CostDecisionCenter, CostExtrasPanel } from "@/components/cloud/CostInsights";

// ── Billing date range ──
// Cost Explorer `End` is exclusive, so presets that include today run `to` to
// tomorrow. AWS granularity is MONTHLY server-side; wide ranges just sum more
// windows into the per-service items (deduped on service+index in the render).

export type CostRange = { key: string; label: string; from: string; to: string };

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function costPresets(): CostRange[] {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const tomorrow = ymd(new Date(Date.UTC(y, m, now.getUTCDate() + 1)));
  return [
    { key: "mtd", label: "This month", from: ymd(new Date(Date.UTC(y, m, 1))), to: tomorrow },
    { key: "prev", label: "Last month", from: ymd(new Date(Date.UTC(y, m - 1, 1))), to: ymd(new Date(Date.UTC(y, m, 1))) },
    { key: "3mo", label: "Last 3 mo", from: ymd(new Date(Date.UTC(y, m - 2, 1))), to: tomorrow },
    { key: "ytd", label: "This year", from: ymd(new Date(Date.UTC(y, 0, 1))), to: tomorrow },
    { key: "prevYear", label: "Last year", from: ymd(new Date(Date.UTC(y - 1, 0, 1))), to: ymd(new Date(Date.UTC(y, 0, 1))) },
  ];
}

export function BillingRangeControl({ value, onChange }: { value: CostRange; onChange: (r: CostRange) => void }) {
  const presets = useMemo(() => costPresets(), []);
  const [custom, setCustom] = useState(value.key === "custom");
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {presets.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={!custom && value.key === p.key}
            onClick={() => { setCustom(false); onChange(p); }}
            className={cn(
              "rounded-md px-2 py-1 text-xs transition-colors duration-200",
              !custom && value.key === p.key
                ? "bg-elev-3 text-foreground"
                : "text-fg-subtle hover:text-foreground",
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={custom}
          onClick={() => setCustom((c) => !c)}
          className={cn(
            "flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors duration-200",
            custom ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
          )}
        >
          <Calendar className="size-3" /> Custom
        </button>
      </div>
      {custom && (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-7 rounded-md border border-input bg-elev-3 px-2 tabular-nums text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <span className="text-[11px] text-fg-subtle">→</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-7 rounded-md border border-input bg-elev-3 px-2 tabular-nums text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <Button
            size="sm"
            className="h-7 px-2 text-[11px]"
            disabled={!from || !to || from > to}
            onClick={() => onChange({ key: "custom", label: "Custom", from, to })}
          >
            Apply
          </Button>
        </div>
      )}
    </div>
  );
}

/** Live cost + budgets for one connected account, with the detail under each line. */
export function AccountCostView({ account, onOpenSavings }: { account: CloudAccount; onOpenSavings?: () => void }) {
  const [range, setRange] = useState<CostRange>(() => costPresets()[0]!);
  const period = { from: range.from, to: range.to };
  const cost = useCloudCost(account.id, period);

  return (
    <div className="space-y-4">
      <BillingRangeControl value={range} onChange={setRange} />

      {cost.isLoading ? (
        <div className="flex h-32 items-center justify-center text-fg-subtle">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : cost.isError || !cost.data ? (
        (() => {
          const msg = cost.error instanceof Error ? cost.error.message : "Failed to load cost";
          const scopeHint = /billing_scope_missing/i.test(msg);
          return (
            <div className="space-y-1.5 rounded-md bg-warn/12 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-warn">
                <AlertTriangle className="size-3.5" /> Cost unavailable
              </div>
              <div className="text-[11px] leading-relaxed text-muted-foreground">
                {scopeHint
                  ? "This provider exposes no live cost API for these credentials (GCP requires a BigQuery billing export)."
                  : msg}
              </div>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => cost.refetch()}>
                Retry
              </Button>
            </div>
          );
        })()
      ) : (
        <AccountCostBody accountId={account.id} period={period} data={cost.data} onOpenSavings={onOpenSavings} />
      )}

      {/* Credits, commitments, anomalies and the forecast — the parts of the
          invoice the per-service summary never showed. This replaced a dashed
          placeholder that promised them; the panel now either shows them or
          names the provider that cannot report them. */}
      <div id="cost-extras" className="scroll-mt-4">
        <CostExtrasPanel accountId={account.id} period={period} currency={cost.data?.currency ?? "USD"} />
      </div>

      <CostAllocationPanel accountId={account.id} period={period} currency={cost.data?.currency ?? "USD"} />

      <CostAnalysisPanel account={account} period={period} />
    </div>
  );
}

export function AccountCostBody({
  accountId,
  period,
  data,
  onOpenSavings,
}: {
  accountId: string;
  period: { from: string; to: string };
  data: NonNullable<ReturnType<typeof useCloudCost>["data"]>;
  onOpenSavings?: () => void;
}) {
  const { currency, budgets } = data;
  return (
    <div className="space-y-4">
      <CostDecisionCenter accountId={accountId} period={period} bill={data} onOpenSavings={onOpenSavings} />

      <div id="cost-breakdown" className="scroll-mt-4">
        <ServiceBreakdown accountId={accountId} period={period} summary={data} />
      </div>

      {budgets && budgets.length > 0 && (
        <Panel id="cost-budgets" title="Budgets" meta={`${budgets.length}`}>
          <div className="space-y-3">
            {budgets.map((b) => {
              const pct = b.limit > 0 ? Math.min(100, (b.actual / b.limit) * 100) : 0;
              const over = b.actual > b.limit;
              return (
                <div key={b.name} className="space-y-1">
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">{b.name}</span>
                    <span className={cn("tabular-nums", over ? "text-error" : "text-muted-foreground")}>
                      {fmtMoney(b.actual, b.currency)} / {fmtMoney(b.limit, b.currency)}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", over ? "bg-error" : "bg-primary")}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <Meta parts={[`forecast ${fmtMoney(b.forecast, b.currency)}`, b.timeUnit.toLowerCase()]} />
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <p className="tabular-nums text-[11px] leading-relaxed text-fg-subtle">
        Live from provider billing API · {data.period.from.slice(0, 10)} → {data.period.to.slice(0, 10)}
      </p>
    </div>
  );
}


export function CloudBillingPanel({ onConnect }: { onConnect?: () => void }) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState<string>("");
  const selectedId = selId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center text-fg-subtle">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (accounts.length === 0) {
    return <NoCloudAccounts hint="Connect an account (any provider) to see live billing and budgets." onConnect={onConnect} />;
  }

  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="text-sm font-semibold text-foreground">Cloud billing</div>
        <div className="text-[13px] text-muted-foreground">Live cost per connected account</div>
      </div>
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && <AccountCostView account={selected} />}
    </div>
  );
}
