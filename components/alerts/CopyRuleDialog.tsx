"use client";

// "Apply this rule to other services" — tick the services, press Copy.
//
// Only a metric rule can be copied: it is the one kind whose subject is a
// monitored service, so "the same rule on another service" means one thing —
// the same metric, read from that service. A service that does not collect
// the metric is shown, unticked and disabled, with the reason; the server
// re-checks and skips it by name too.

import { useMemo, useState } from "react";
import { CheckCircle2, CircleDashed, Copy, Loader2, Search, XCircle } from "lucide-react";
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
import { toast } from "@/components/api/toast";
import { useAlertRules, useCopyAlertRule } from "@/hooks/api/useAlerts";
import { useServices } from "@/hooks/api/useObserve";
import { apiErrorText } from "@/lib/api";
import { OPERATOR_WORDS, type AlertRule, type CopyAlertRuleResult } from "@/lib/api/endpoints/alerts";
import { cn } from "@/lib/utils";

/** The service a metric rule watches, or null for every other kind. */
export function metricRuleSubject(rule: AlertRule): { serviceId: string; metric: string } | null {
  const q = rule.condition?.query as { kind?: string; serviceId?: string; metric?: string } | undefined;
  return q?.kind === "metric" && q.serviceId && q.metric ? { serviceId: q.serviceId, metric: q.metric } : null;
}

/** Mount it only while open (`{open && <CopyRuleDialog …/>}`) — every opening starts with nothing ticked. */
export function CopyRuleDialog({
  rule,
  open,
  onOpenChange,
}: {
  rule: AlertRule;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const subject = metricRuleSubject(rule);
  const servicesQuery = useServices({ limit: 200 }, { enabled: open });
  const rulesQuery = useAlertRules({ limit: 200 });
  const copy = useCopyAlertRule();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [result, setResult] = useState<CopyAlertRuleResult | null>(null);

  const rows = useMemo(() => {
    const services = servicesQuery.data?.items ?? [];
    const rules = rulesQuery.data?.items ?? [];
    return services
      .filter((s) => s.id !== subject?.serviceId)
      .map((s) => {
        const collects = !!subject && subject.metric in (s.scrape?.mapping ?? {});
        // a rule on this service watching the same metric already exists — copying is allowed, but say so
        const existing = rules.find((r) => {
          const other = metricRuleSubject(r);
          return other?.serviceId === s.id && other.metric === subject?.metric;
        });
        return { service: s, collects, existing };
      })
      .sort((a, b) => Number(b.collects) - Number(a.collects) || a.service.name.localeCompare(b.service.name));
  }, [servicesQuery.data, rulesQuery.data, subject]);

  const visible = rows.filter((r) => {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return [r.service.name, r.service.slug, r.service.team ?? "", String(r.service.env)].some((v) =>
      v.toLowerCase().includes(needle),
    );
  });
  const selectable = visible.filter((r) => r.collects);
  const allTicked = selectable.length > 0 && selectable.every((r) => selected.has(r.service.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of selectable) {
        if (allTicked) next.delete(r.service.id);
        else next.add(r.service.id);
      }
      return next;
    });

  const submit = () => {
    copy.mutate(
      { id: rule.id, serviceIds: [...selected] },
      {
        onSuccess: (res) => {
          setResult(res);
          if (res.created > 0) toast.success(`${res.created} rule${res.created === 1 ? "" : "s"} created`);
        },
        onError: (err) => toast.error(apiErrorText(err, "Could not copy the rule")),
      },
    );
  };

  const condition = rule.condition;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Copy to other services</DialogTitle>
          <DialogDescription>
            {subject ? (
              <>
                The same rule — tell me when <span className="font-mono">{subject.metric}</span>{" "}
                {OPERATOR_WORDS[condition.operator]} {condition.threshold} — on each service you tick, with the same
                notifications.
              </>
            ) : (
              "Only a rule that watches a service's metric can be copied to other services."
            )}
          </DialogDescription>
        </DialogHeader>

        {!subject ? null : result ? (
          <ul className="divide-y divide-border rounded-lg border bg-card">
            {result.results.map((r) => {
              const Icon = r.status === "created" ? CheckCircle2 : r.status === "failed" ? XCircle : CircleDashed;
              const name = r.serviceName ?? rows.find((x) => x.service.id === r.serviceId)?.service.name ?? r.serviceId;
              return (
                <li key={r.serviceId} className="flex items-start gap-2.5 px-3 py-2">
                  <Icon
                    className={cn(
                      "mt-0.5 size-3.5 shrink-0",
                      r.status === "created" ? "text-ok" : r.status === "failed" ? "text-error" : "text-muted-foreground",
                    )}
                  />
                  <div className="min-w-0">
                    <div className="text-[13px]">{name}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.status === "created" ? "Rule created." : r.reason}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                placeholder="Find a service, team or environment"
                className="h-8 pl-8 text-[13px]"
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {servicesQuery.isLoading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Loading services…
              </div>
            ) : visible.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No other services.</p>
            ) : (
              <>
                <label className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={allTicked}
                    disabled={selectable.length === 0}
                    onChange={toggleAll}
                  />
                  Select every service that collects {subject.metric} ({selectable.length})
                </label>
                <ul className="divide-y divide-border rounded-lg border bg-card">
                  {visible.map(({ service, collects, existing }) => (
                    <li key={service.id}>
                      <label
                        className={cn(
                          "flex items-start gap-2.5 px-3 py-2",
                          collects ? "cursor-pointer hover:bg-muted/40" : "cursor-not-allowed opacity-60",
                        )}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-primary"
                          disabled={!collects}
                          checked={selected.has(service.id)}
                          onChange={() => toggle(service.id)}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px]">
                            {service.name}
                            <span className="ml-1.5 text-[11px] text-muted-foreground">
                              {String(service.env)}
                              {service.team ? ` · ${service.team}` : ""}
                            </span>
                          </div>
                          {!collects ? (
                            <div className="text-xs text-muted-foreground">Does not collect {subject.metric}.</div>
                          ) : existing ? (
                            <div className="text-xs text-warn">Already has a rule on this metric: {existing.name}</div>
                          ) : null}
                        </div>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        <DialogFooter>
          {result || !subject ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button disabled={selected.size === 0 || copy.isPending} onClick={submit}>
                {copy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                Copy to {selected.size} service{selected.size === 1 ? "" : "s"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
