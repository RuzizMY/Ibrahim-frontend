"use client";

// Cloud billing — per-account cost over a chosen window, with per-service
// breakdown. AWS Cost Explorer granularity is MONTHLY server-side.

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  Calendar,
  Gift,
  Loader2,
  PiggyBank,
  Wallet,
} from "lucide-react";
import { useCloudAccounts, useCloudCost } from "@/hooks/api/useCloudAccounts";
import type { CloudAccount } from "@/lib/api/endpoints/cloud-accounts";
import { AccountPicker, fmtMoney, NoCloudAccounts } from "@/components/cloud/shared";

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
            onClick={() => { setCustom(false); onChange(p); }}
            className={cn(
              "px-2 py-1 rounded text-[11px] font-medium border transition-colors",
              !custom && value.key === p.key
                ? "bg-primary/10 text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={() => setCustom((c) => !c)}
          className={cn(
            "px-2 py-1 rounded text-[11px] font-medium border transition-colors flex items-center gap-1",
            custom
              ? "bg-primary/10 text-primary border-primary/30"
              : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50",
          )}
        >
          <Calendar className="h-3 w-3" /> Custom
        </button>
      </div>
      {custom && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-7 rounded-md border border-input bg-transparent px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <span className="text-[11px] text-muted-foreground">→</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-7 rounded-md border border-input bg-transparent px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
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

/** Live cost + budgets for one connected account. */
export function AccountCostView({ account }: { account: CloudAccount }) {
  const [range, setRange] = useState<CostRange>(() => costPresets()[0]!);
  const cost = useCloudCost(account.id, { from: range.from, to: range.to });

  return (
    <div className="space-y-4">
      <BillingRangeControl value={range} onChange={setRange} />

      {cost.isLoading ? (
        <div className="flex items-center justify-center h-32 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : cost.isError || !cost.data ? (
        (() => {
          const msg = cost.error instanceof Error ? cost.error.message : "Failed to load cost";
          const scopeHint = /billing_scope_missing/i.test(msg);
          return (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" /> Cost unavailable
              </div>
              <div className="text-[11px] text-muted-foreground leading-relaxed">
                {scopeHint
                  ? "This provider exposes no live cost API for these credentials (Cloudflare and GCP require a BigQuery billing export)."
                  : msg}
              </div>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => cost.refetch()}>
                Retry
              </Button>
            </div>
          );
        })()
      ) : (
        <AccountCostBody data={cost.data} />
      )}

      {/* Savings Plans & credits — not yet exposed by the backend cost API. */}
      <div className="rounded-lg border border-dashed border-border/60 bg-muted/10 p-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
          <PiggyBank className="h-3.5 w-3.5" /> Savings &amp; Credits
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1"><Wallet className="h-3 w-3" /> Savings Plans</span>
          <span className="flex items-center gap-1"><Gift className="h-3 w-3" /> Credits / refunds</span>
        </div>
        <div className="text-[10px] text-muted-foreground leading-relaxed">
          Not exposed by the cost API yet — needs backend Cost Explorer support
          (SavingsPlansUtilization + RECORD_TYPE credit line items).
        </div>
      </div>
    </div>
  );
}

export function AccountCostBody({ data }: { data: NonNullable<ReturnType<typeof useCloudCost>["data"]> }) {
  const { items, total, currency, budgets, period } = data;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="bg-muted/50 px-3 py-2 text-xs text-muted-foreground font-semibold uppercase tracking-wider flex justify-between">
          <span>Service</span><span>Cost</span>
        </div>
        {items.length === 0 ? (
          <div className="px-3 py-4 text-[11px] text-muted-foreground text-center">No billed line items this period.</div>
        ) : (
          items.map((item, i) => (
            <div key={`${item.service}-${i}`} className="px-3 py-2 border-t border-border/50 flex justify-between items-start text-xs hover:bg-muted/30 transition-colors">
              <div className="min-w-0">
                <div className="font-medium text-foreground truncate">{item.service}</div>
                <div className="text-muted-foreground text-[10px] truncate">{item.sku}</div>
              </div>
              <div className="text-right shrink-0 ml-2">
                <span className="font-semibold">{fmtMoney(item.cost, item.currency)}</span>
                <span className="text-muted-foreground">{item.unit}</span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between rounded-lg bg-primary/10 px-3 py-2">
        <span className="text-sm font-semibold">Total</span>
        <span className="text-lg font-bold text-primary">{fmtMoney(total, currency)}</span>
      </div>

      {budgets && budgets.length > 0 && (
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Budgets</div>
          {budgets.map((b) => {
            const pct = b.limit > 0 ? Math.min(100, (b.actual / b.limit) * 100) : 0;
            const over = b.actual > b.limit;
            return (
              <div key={b.name} className="rounded-md border border-border/60 bg-muted/20 p-2 space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="font-medium truncate">{b.name}</span>
                  <span className={cn(over ? "text-destructive" : "text-muted-foreground")}>
                    {fmtMoney(b.actual, b.currency)} / {fmtMoney(b.limit, b.currency)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} />
                </div>
                <div className="text-[10px] text-muted-foreground">Forecast {fmtMoney(b.forecast, b.currency)} · {b.timeUnit.toLowerCase()}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="text-[10px] text-muted-foreground leading-relaxed">
        Live from provider billing API · {period.from.slice(0, 10)} → {period.to.slice(0, 10)}
      </div>
    </div>
  );
}


export function CloudBillingPanel({ onConnect }: { onConnect?: () => void }) {
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState<string>("");
  const selectedId = selId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-40 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (accounts.length === 0) {
    return <NoCloudAccounts hint="Connect an account (any provider) to see live billing and budgets." onConnect={onConnect} />;
  }

  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="text-sm font-semibold">Cloud Billing</div>
        <div className="text-xs text-muted-foreground">Live cost per connected account</div>
      </div>
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && <AccountCostView account={selected} />}
    </div>
  );
}
