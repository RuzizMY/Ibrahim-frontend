"use client";

// "Production worker pool is 82% allocated; 3 applications have copies waiting
// for a machine." Allocation is what the scheduler fills — requests against
// allocatable — so it is the number that decides whether the next copy fits.
// A pool whose requests could not be read says so rather than reading 0%.

import { ProgressBar } from "@/components/ops";
import type { NodePoolsView } from "@/lib/api/endpoints/k8s";
import { allocatedShare } from "@/lib/k8s-workloads";

export function PoolCapacity({ pools, waiting }: { pools: NodePoolsView | undefined; waiting: number }) {
  if (!pools) return <p className="text-xs text-fg-subtle">Reading machine pools…</p>;
  const rows = pools.pools.map((p) => {
    const cpu = allocatedShare(p.cpu);
    const mem = allocatedShare(p.memory);
    return {
      name: p.name,
      share: cpu == null && mem == null ? null : Math.max(cpu ?? 0, mem ?? 0),
      which: (cpu ?? 0) >= (mem ?? 0) ? "CPU" : "memory",
      ready: p.ready,
      total: p.nodes.length,
    };
  });
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.name} className="space-y-1">
          <p className="text-xs text-foreground">
            {r.name}
            <span className="text-muted-foreground">
              {r.share == null ? " — requests could not be read" : ` is ${Math.round(r.share * 100)}% allocated (${r.which})`}
            </span>
            <span className="text-fg-subtle">
              {" "}
              · {r.ready}/{r.total} machines ready
            </span>
          </p>
          {r.share != null && <ProgressBar pct={Math.min(100, r.share * 100)} />}
        </div>
      ))}
      {waiting > 0 && (
        <p className="text-xs text-warn">
          {waiting} application{waiting === 1 ? " has" : "s have"} copies waiting for a machine — they may not fit.
        </p>
      )}
      {rows.length === 0 && <p className="text-xs text-fg-subtle">No machine pools read.</p>}
      {!pools.metrics && <p className="text-[11px] text-fg-subtle">No metrics-server — live usage is not shown, only what is reserved.</p>}
    </div>
  );
}
