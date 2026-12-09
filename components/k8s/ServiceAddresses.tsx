"use client";

// How another pod reaches a workload: one line per Service port, the short name
// (same namespace only) and the fully-qualified one (any namespace). Read off the
// Service list the workload view already holds — nothing is fetched here.

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import type { ResourceSummary } from "@/lib/api/endpoints/k8s";

type ServicePort = { name: string | null; port: number; protocol?: string };

/** The cluster DNS suffix. Nearly every cluster keeps the default; a custom one is not reported by the API. */
const CLUSTER_DOMAIN = "cluster.local";

export interface ServiceAddress {
  key: string;
  service: string;
  portName: string | null;
  short: string;
  full: string;
}

export function serviceAddresses(services: ResourceSummary[]): ServiceAddress[] {
  const out: ServiceAddress[] = [];
  for (const svc of services) {
    // a headless Service has no virtual IP, but its DNS name still resolves (to the pods)
    const ports = ((svc.detail.ports as ServicePort[] | undefined) ?? []).filter(
      (p) => (p.protocol ?? "TCP") === "TCP",
    );
    const ns = svc.namespace ?? "default";
    for (const p of ports) {
      const scheme = p.port === 443 || p.name === "https" ? "https" : "http";
      out.push({
        key: `${ns}/${svc.name}/${p.port}`,
        service: svc.name,
        portName: p.name,
        short: `${scheme}://${svc.name}:${p.port}`,
        full: `${scheme}://${svc.name}.${ns}.svc.${CLUSTER_DOMAIN}:${p.port}`,
      });
    }
  }
  return out;
}

export function ServiceAddresses({ services }: { services: ResourceSummary[] }) {
  const rows = serviceAddresses(services);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.key} className="space-y-1">
          {rows.length > 1 && (
            <p className="text-[11px] text-fg-subtle">
              {r.service}
              {r.portName ? ` · ${r.portName}` : ""}
            </p>
          )}
          <AddressLine value={r.full} hint="any namespace" />
          <AddressLine value={r.short} hint="same namespace" />
        </div>
      ))}
    </div>
  );
}

function AddressLine({ value, hint }: { value: string; hint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-elev-2 px-2 py-0.5 font-mono text-[11px] text-foreground" title={value}>
        {value}
      </code>
      <span className="shrink-0 text-[11px] text-fg-subtle">{hint}</span>
      <button
        type="button"
        aria-label={`Copy ${value}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="shrink-0 text-fg-subtle transition-colors hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}
