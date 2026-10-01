"use client";

// Traffic paths (KUBERNETES.md §7 · §8 · §20).
//
// A request reaches a pod through five objects that live on five different
// rows of the Network and Workloads tabs: Ingress → Service → endpoints → pod →
// node. Each can read "fine" while the path between them is broken, so this
// view draws the path as ONE line per route and puts the break on the hop where
// it happens. Every judgement on it was made by the server from a live read;
// a list the server could not read is named at the top and its checks are
// absent, never green.
//
// Nothing here writes. Edit opens the same form the Create dialog uses, on the
// live object, and saves through the shipped dry-run → diff → replace flow.

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Loader2, Network, Pencil, Plus, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { EmptyState, FilterChips, Frame, Meta, Panel, Pill, StatusDot, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useK8sTraffic, useK8sTrafficTimeline } from "@/hooks/api/useK8s";
import type {
  HopStatus,
  TrafficFinding,
  TrafficIngress,
  TrafficIngressRule,
  TrafficObjectRef,
  TrafficService,
  TrafficTlsState,
  TrafficView,
} from "@/lib/api/endpoints/k8s";
import type { CreatableKind, EditableKind } from "@/lib/k8s-manifests";
import { cn } from "@/lib/utils";

import { EditObjectDialog, type OpenObjectTarget } from "./ApplyManifestDialog";
import { EditResourceDialog } from "./CreateResourceDialog";
import { FrameTable, Notice, relTime, StatusBadge } from "./shared";

type View = "routes" | "services" | "conflicts" | "dns";
type Tone = Status;

const SEVERITY_TONE: Record<TrafficFinding["severity"], Tone> = { error: "error", warn: "warn", info: "info" };
const HOP_TONE: Record<HopStatus, Tone> = { ok: "ok", warn: "warn", error: "error" };
const TLS_TONE: Record<TrafficTlsState, Tone> = {
  ok: "ok",
  expiring: "warn",
  expired: "error",
  missing: "error",
  pending: "warn",
  "wrong-type": "error",
  default: "neutral",
  unknown: "neutral",
};

const has = (findings: TrafficFinding[], codes: string[]): Tone | null => {
  const hit = findings.filter((f) => codes.includes(f.code));
  if (hit.some((f) => f.severity === "error")) return "error";
  if (hit.some((f) => f.severity === "warn")) return "warn";
  return null;
};

// which finding belongs to which hop — the point of the view is WHERE it breaks
const SERVICE_CODES = ["target-port-unnamed", "target-port-undeclared", "load-balancer-pending"];
const ENDPOINT_CODES = ["selector-mismatch", "no-selector-no-endpoints", "endpoints-empty"];
const POD_CODES = ["no-ready-pods", "some-pods-not-ready", "network-policy-deny"];
const BACKEND_CODES = ["backend-missing", "backend-port"];

interface HopCell {
  label: string;
  title: ReactNode;
  sub?: ReactNode;
  tone: Tone;
  onOpen?: () => void;
}

function Hop({ hop }: { hop: HopCell }) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <StatusDot status={hop.tone} />
        {hop.label}
      </span>
      <span className="mt-0.5 block truncate text-xs text-foreground">{hop.title}</span>
      {hop.sub != null && <span className="block truncate tabular-nums text-[11px] text-muted-foreground">{hop.sub}</span>}
    </>
  );
  const cls = "min-w-0 flex-1 basis-0 rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-left";
  return hop.onOpen ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        hop.onOpen!();
      }}
      className={cn(cls, "transition-colors hover:border-border-strong hover:bg-elev-3")}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** The line itself: hops joined by a hairline that turns red in front of the hop that breaks. */
function PathLine({ hops }: { hops: HopCell[] }) {
  return (
    <div className="flex min-w-[640px] items-stretch">
      {hops.map((hop, i) => (
        <Fragment key={hop.label}>
          {i > 0 && (
            <span className="flex w-5 shrink-0 items-center" aria-hidden>
              <span className={cn("h-px w-full", hop.tone === "error" ? "bg-error/70" : hop.tone === "warn" ? "bg-warn/70" : "bg-border-strong")} />
            </span>
          )}
          <Hop hop={hop} />
        </Fragment>
      ))}
    </div>
  );
}

function Findings({ findings, onOpen }: { findings: TrafficFinding[]; onOpen: (ref: TrafficObjectRef) => void }) {
  if (findings.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {findings.map((f, i) => (
        <li key={`${f.code}-${i}`} className="flex items-start gap-2 text-xs">
          <StatusDot status={SEVERITY_TONE[f.severity]} className="mt-1.5" />
          <span className="min-w-0">
            <span className="text-foreground">{f.message}</span>
            {f.hint && <span className="block text-muted-foreground">{f.hint}</span>}
            {f.ref && (
              <button type="button" onClick={() => onOpen(f.ref!)} className="text-[11px] text-fg-subtle underline-offset-2 hover:text-foreground hover:underline">
                open {f.ref.kind.replace(/s$/, "")} {f.ref.name}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

const TIMELINE_TONE: Record<string, Tone> = { ok: "ok", info: "info", warn: "warn", error: "error" };

function Timeline({ clusterId, service, onOpen }: { clusterId: string; service: TrafficService; onOpen: (ref: TrafficObjectRef) => void }) {
  const timeline = useK8sTrafficTimeline(clusterId, { namespace: service.namespace, service: service.name, hours: 24 });
  const items = timeline.data?.items ?? [];
  return (
    <QueryState
      isLoading={timeline.isLoading}
      isError={timeline.isError}
      error={timeline.error}
      isEmpty={items.length === 0}
      emptyTitle="Nothing in the last 24 hours"
      emptyText="No cluster event, operation, deployment or alert touched this path. Kubernetes keeps its own events for about an hour."
    >
      {(timeline.data?.unread.length ?? 0) > 0 && (
        <p className="text-[11px] text-warn">
          Not included: {timeline.data!.unread.map((u) => `${u.what} (${u.error})`).join("; ")}
        </p>
      )}
      <ul>
        {items.map((e, i) => (
          <li key={`${e.at}-${i}`} className="flex items-start gap-2.5 border-b border-border py-2 text-xs last:border-b-0">
            <span className="w-10 shrink-0 pt-0.5 text-right tabular-nums text-[11px] text-fg-subtle">{relTime(e.at)}</span>
            <StatusPill status={TIMELINE_TONE[e.tone] ?? "neutral"} className="w-[84px] shrink-0 justify-center">
              {e.source}
            </StatusPill>
            <span className="min-w-0">
              {e.ref ? (
                <button type="button" onClick={() => onOpen(e.ref!)} className="text-left text-foreground hover:underline">
                  {e.title}
                </button>
              ) : (
                <span className="text-foreground">{e.title}</span>
              )}
              <span className="block break-words text-muted-foreground">{e.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </QueryState>
  );
}

function ServiceDetail({
  clusterId,
  service,
  onOpen,
  onEdit,
}: {
  clusterId: string;
  service: TrafficService;
  onOpen: (ref: TrafficObjectRef) => void;
  onEdit: () => void;
}) {
  const [tab, setTab] = useState<"pods" | "discovery" | "timeline">("pods");
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <Findings findings={service.findings} onOpen={onOpen} />
      <div className="flex flex-wrap items-center gap-1.5">
        {(["pods", "discovery", "timeline"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            className={cn("rounded-md px-2 py-1 text-xs", tab === t ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground")}
          >
            {t === "pods" ? `Pods ${service.podsReady}/${service.podsTotal}` : t === "discovery" ? "Ports & DNS" : "Timeline"}
          </button>
        ))}
        <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={onEdit}>
          <Pencil className="size-3.5" />
          Edit service
        </Button>
      </div>

      {tab === "pods" &&
        (service.pods.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {service.externalName
              ? `An alias for ${service.externalName} — there are no pods behind it.`
              : service.selector
                ? "No pod matches the selector."
                : "This Service has no selector, so it matches no pods by itself."}
          </p>
        ) : (
          <ul>
            {service.pods.map((p) => (
              <li key={p.name} className="flex items-start gap-2.5 border-b border-border py-1.5 text-xs last:border-b-0">
                <StatusBadge status={p.ready ? "Ready" : p.status} fixed />
                <span className="min-w-0 flex-1">
                  <button type="button" onClick={() => onOpen({ kind: "pods", namespace: p.namespace, name: p.name })} className="text-left text-foreground hover:underline">
                    {p.name}
                  </button>
                  {p.problem && <span className="block text-error">{p.problem}</span>}
                </span>
                <span className="shrink-0 text-right tabular-nums text-[11px] text-fg-subtle">
                  {p.node ?? "unscheduled"}
                  {p.restarts > 0 && <span className="text-warn"> · {p.restarts} restarts</span>}
                </span>
              </li>
            ))}
            {service.podsTotal > service.pods.length && (
              <li className="pt-1.5 text-[11px] text-fg-subtle">+{service.podsTotal - service.pods.length} more pods</li>
            )}
          </ul>
        ))}

      {tab === "discovery" && (
        <div className="space-y-3 text-xs">
          <div>
            <p className="text-[11px] text-fg-subtle">Ports</p>
            <ul className="mt-1 space-y-0.5 tabular-nums text-muted-foreground">
              {service.ports.length === 0 && <li>none</li>}
              {service.ports.map((p) => (
                <li key={`${p.port}/${p.protocol}`} className="flex items-center gap-2">
                  <StatusDot status={p.resolves === false ? "warn" : p.resolves ? "ok" : "neutral"} />
                  {p.name ? `${p.name} · ` : ""}
                  {p.port}/{p.protocol} → {p.targetPort}
                  {p.nodePort ? ` · node port ${p.nodePort}` : ""}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[11px] text-fg-subtle">Resolves inside the cluster as</p>
            <ul className="mt-1 space-y-0.5">
              {service.dnsNames.map((n) => (
                <li key={n}>
                  <code className="break-all font-mono text-[11px] text-foreground">{n}</code>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-fg-subtle">
              {service.headless
                ? "Headless: the name returns the ready pod addresses directly, with no load-balanced address in front."
                : `From the same namespace the short name ${service.name} is enough.`}
            </p>
          </div>
          {service.selector && (
            <div>
              <p className="text-[11px] text-fg-subtle">Selector</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {Object.entries(service.selector).map(([k, v]) => (
                  <Pill key={k}>
                    {k}={v}
                  </Pill>
                ))}
              </div>
            </div>
          )}
          {service.policies.length > 0 && (
            <div>
              <p className="text-[11px] text-fg-subtle">Network policies selecting these pods</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {service.policies.map((name) => (
                  <button key={name} type="button" onClick={() => onOpen({ kind: "networkpolicies", namespace: service.namespace, name })}>
                    <Pill className="hover:text-foreground">{name}</Pill>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "timeline" && <Timeline clusterId={clusterId} service={service} onOpen={onOpen} />}
    </div>
  );
}

/** Service → endpoints → pods → nodes, with an optional route in front. */
function serviceHops(
  service: TrafficService,
  onOpen: (ref: TrafficObjectRef) => void,
  portBroken = false,
  routedPort: string | number | null = null,
): HopCell[] {
  const ports = service.ports.map((p) => p.port).join(", ");
  const endpointTone = has(service.findings, ENDPOINT_CODES);
  const podTone = has(service.findings, POD_CODES);
  const nodeDown = service.nodes.filter((n) => n.ready === false);
  const external = service.externalName !== null;
  return [
    {
      label: `service · ${service.type}${service.headless ? " (headless)" : ""}`,
      title: service.name,
      sub: portBroken
        ? `route wants port ${routedPort}, exposes ${ports || "none"}`
        : external
          ? `→ ${service.externalName}`
          : `${service.clusterIP ?? "no address"}${ports ? ` · ${ports}` : ""}`,
      tone: portBroken ? "error" : (has(service.findings, SERVICE_CODES) ?? "ok"),
      onOpen: () => onOpen({ kind: "services", namespace: service.namespace, name: service.name }),
    },
    {
      label: "endpoints",
      title: external ? "external" : service.endpoints ? `${service.endpoints.ready} ready` : "not read",
      sub: service.endpoints && service.endpoints.notReady > 0 ? `${service.endpoints.notReady} not ready` : external ? "DNS alias" : undefined,
      tone: external || !service.endpoints ? "neutral" : (endpointTone ?? (service.endpoints.ready > 0 ? "ok" : "warn")),
    },
    {
      label: "pods",
      title: external ? "—" : `${service.podsReady} of ${service.podsTotal} ready`,
      sub: service.selector
        ? Object.entries(service.selector)
            .map(([k, v]) => `${k}=${v}`)
            .join(",")
        : external
          ? undefined
          : "no selector",
      tone: external ? "neutral" : endpointTone === "error" ? "error" : (podTone ?? (service.podsTotal > 0 ? "ok" : "neutral")),
    },
    {
      label: "nodes",
      title: service.nodes.length ? service.nodes.map((n) => n.name).join(", ") : "—",
      sub: nodeDown.length ? `${nodeDown.map((n) => n.name).join(", ")} NotReady` : undefined,
      tone: nodeDown.length ? "error" : service.nodes.length ? (service.nodes.some((n) => n.ready === null) ? "neutral" : "ok") : "neutral",
      ...(service.nodes.length === 1 ? { onOpen: () => onOpen({ kind: "nodes", namespace: "", name: service.nodes[0]!.name }) } : {}),
    },
  ];
}

function PathRow({
  clusterId,
  route,
  service,
  onOpen,
  onEditService,
}: {
  clusterId: string;
  /** the Ingress hop in front, when this path starts at a route */
  route?: { ingress: TrafficIngress; rule: TrafficIngressRule; tone: Tone };
  service: TrafficService | null;
  onOpen: (ref: TrafficObjectRef) => void;
  onEditService: (service: TrafficService) => void;
}) {
  const [open, setOpen] = useState(false);
  const problem = route?.rule.problem ?? null;

  const hops: HopCell[] = [];
  if (route) {
    hops.push({
      label: `route · ${route.rule.pathType}`,
      title: `${route.rule.host || "*"}${route.rule.path}`,
      sub: route.ingress.addresses.join(", ") || "no address",
      tone: route.tone,
      onOpen: () => onOpen({ kind: "ingresses", namespace: route.ingress.namespace, name: route.ingress.name }),
    });
  }
  if (service) hops.push(...serviceHops(service, onOpen, problem === "backend-port", route?.rule.port ?? null));
  else if (route) {
    // the Service hop is all there is to draw: nothing behind a backend that is not there
    hops.push({
      label: "service",
      title: route.rule.service ? `${route.rule.service}:${route.rule.port ?? "?"}` : "not a Service",
      sub: route.rule.service ? (problem === "backend-missing" ? "does not exist" : "not read") : "resource backend",
      tone: problem === "backend-missing" ? "error" : "neutral",
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex items-stretch gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={!service}
          aria-label={open ? "Hide detail" : "Show detail"}
          className="flex w-5 shrink-0 items-center justify-center text-fg-subtle hover:text-foreground disabled:opacity-30"
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <PathLine hops={hops} />
        </div>
      </div>
      {open && service && (
        <div className="pl-6">
          <ServiceDetail clusterId={clusterId} service={service} onOpen={onOpen} onEdit={() => onEditService(service)} />
        </div>
      )}
    </div>
  );
}

function IngressBlock({
  clusterId,
  ingress,
  services,
  showNamespace,
  onOpen,
  onEdit,
  onEditService,
}: {
  clusterId: string;
  ingress: TrafficIngress;
  services: Map<string, TrafficService>;
  showNamespace: boolean;
  onOpen: (ref: TrafficObjectRef) => void;
  onEdit: () => void;
  onEditService: (service: TrafficService) => void;
}) {
  // the route hop carries the Ingress's OWN state (class, address, TLS); a backend
  // problem belongs to the Service hop behind it
  const own = ingress.findings.filter((f) => !BACKEND_CODES.includes(f.code));
  const ownTone: Tone = own.some((f) => f.severity === "error") ? "error" : own.some((f) => f.severity === "warn") ? "warn" : "ok";
  return (
    <Panel className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <StatusDot status={HOP_TONE[ingress.status]} />
        <button
          type="button"
          onClick={() => onOpen({ kind: "ingresses", namespace: ingress.namespace, name: ingress.name })}
          className="text-[13px] font-medium text-foreground hover:underline"
        >
          {ingress.name}
        </button>
        <Meta
          parts={[
            showNamespace ? ingress.namespace : null,
            ingress.className
              ? `class ${ingress.className}${ingress.classSource === "default" ? " (default)" : ingress.classSource === "annotation" ? " (annotation)" : ""}`
              : "no class",
            ingress.issuer ? `issuer ${ingress.issuer}` : null,
          ]}
        />
        <span className="flex flex-wrap items-center gap-1.5">
          {ingress.tls.map((t, i) => (
            <StatusPill key={`${t.secretName}-${i}`} status={TLS_TONE[t.state]} title={`${t.hosts.join(", ") || "any host"} — ${t.message}`}>
              tls {t.secretName ?? "default"} · {t.state === "ok" && t.notAfter ? `until ${t.notAfter.slice(0, 10)}` : t.state}
            </StatusPill>
          ))}
          {ingress.tls.length === 0 && <Pill>no tls</Pill>}
        </span>
        <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={onEdit}>
          <Pencil className="size-3.5" />
          Edit
        </Button>
      </div>

      <Findings findings={ingress.findings} onOpen={onOpen} />

      <div className="space-y-2">
        {ingress.rules.map((rule, i) => (
          <PathRow
            key={`${rule.host}${rule.path}-${i}`}
            clusterId={clusterId}
            route={{ ingress, rule, tone: ownTone }}
            service={rule.serviceKey ? (services.get(rule.serviceKey) ?? null) : null}
            onOpen={onOpen}
            onEditService={onEditService}
          />
        ))}
        {ingress.rules.length === 0 && ingress.defaultBackend && (
          <p className="text-xs text-muted-foreground">
            Everything goes to the default backend {ingress.defaultBackend.service}:{ingress.defaultBackend.port}.
          </p>
        )}
      </div>
    </Panel>
  );
}

function DnsPanel({ view, onOpen }: { view: TrafficView; onOpen: (ref: TrafficObjectRef) => void }) {
  const dns = view.dns;
  if (!dns) return <Notice>Cluster DNS could not be read, so nothing is claimed about it.</Notice>;
  return (
    <div className="space-y-3">
      <Panel className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusDot status={HOP_TONE[dns.status]} />
          <span className="text-[13px] font-medium text-foreground">Cluster DNS</span>
          <Meta parts={[`${dns.podsReady}/${dns.podsTotal} pods ready`, dns.clusterIP ? `resolver ${dns.clusterIP}` : "no resolver Service"]} />
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => onOpen({ kind: "services", namespace: "kube-system", name: "kube-dns" })}>
            Open kube-dns
          </Button>
        </div>
        <Findings findings={dns.findings} onOpen={onOpen} />
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            A Service is reachable inside the cluster as{" "}
            <code className="font-mono text-[11px] text-foreground">&lt;service&gt;.&lt;namespace&gt;.svc.{dns.clusterDomain}</code>, or by its bare name
            from the same namespace. Open a Service on the Services view for the exact names and port records.
          </p>
          <p className="text-fg-subtle">
            The domain {dns.clusterDomain} is the Kubernetes default and is assumed here — the kubelet setting that changes it is not visible through the API.
          </p>
          <p className="text-fg-subtle">
            A name that resolves but does not answer is a Service with no ready endpoint — that shows on the Services view, not here.
          </p>
        </div>
      </Panel>
    </div>
  );
}

export function TrafficPaths({
  clusterId,
  namespaces,
  crumbs,
  onOpenObject,
  onCreate,
}: {
  clusterId: string;
  namespaces: string[];
  crumbs: string[];
  onOpenObject: (target: OpenObjectTarget) => void;
  /** open the Create dialog on one kind */
  onCreate?: (kind: CreatableKind) => void;
}) {
  const [namespace, setNamespace] = useState("");
  const [view, setView] = useState<View>("routes");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [editing, setEditing] = useState<{ kind: EditableKind; target: OpenObjectTarget } | null>(null);
  const [editingYaml, setEditingYaml] = useState<OpenObjectTarget | null>(null);

  const traffic = useK8sTraffic(clusterId, namespace || undefined);
  const data = traffic.data;
  const services = useMemo(() => new Map((data?.services ?? []).map((s) => [s.key, s])), [data]);

  const onOpen = (ref: TrafficObjectRef) => onOpenObject({ kind: ref.kind, namespace: ref.namespace, name: ref.name });
  const editService = (s: TrafficService) => setEditing({ kind: "service", target: { kind: "services", namespace: s.namespace, name: s.name } });

  const ingresses = (data?.ingresses ?? []).filter(
    (i) => !problemsOnly || i.status !== "ok" || i.rules.some((r) => r.status !== "ok"),
  );
  const serviceList = (data?.services ?? []).filter((s) => !problemsOnly || s.status !== "ok");

  return (
    <Frame
      crumbs={[...crumbs, "traffic"]}
      right={
        <Meta
          parts={[
            data ? `${data.summary.ingresses} ingresses` : null,
            data ? `${data.summary.services} services` : null,
            data && data.summary.broken > 0 ? <span className="text-error">{data.summary.broken} broken</span> : null,
            "live from the API server",
          ]}
        />
      }
      bodyClassName="p-0 sm:p-0"
    >
      <FilterChips<View>
        value={view}
        onChange={setView}
        options={[
          { value: "routes", label: "Routes", count: data?.summary.ingresses },
          { value: "services", label: "Services", count: data?.summary.services },
          { value: "conflicts", label: "Route conflicts", count: data?.summary.conflicts },
          { value: "dns", label: "DNS" },
        ]}
        right={
          <div className="flex items-center gap-1.5">
            {onCreate && (
              <>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onCreate("ingress")}>
                  <Plus className="size-3.5" />
                  Ingress
                </Button>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onCreate("service")}>
                  <Plus className="size-3.5" />
                  Service
                </Button>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onCreate("networkpolicy")}>
                  <Plus className="size-3.5" />
                  Policy
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon-sm" onClick={() => traffic.refetch()} title="Refresh">
              {traffic.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            </Button>
          </div>
        }
      />

      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-52 space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Namespace</Label>
            <Select value={namespace} onValueChange={(v) => setNamespace(v ?? "")}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="All namespaces" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">All namespaces</SelectItem>
                {namespaces.map((ns) => (
                  <SelectItem key={ns} value={ns}>
                    {ns}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(view === "routes" || view === "services") && (
            <label className="flex items-center gap-2 pb-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} className="accent-primary" />
              Only paths with a problem
            </label>
          )}
        </div>

        {data && data.unread.length > 0 && (
          <Notice>
            Could not read {data.unread.map((u) => `${u.what} (${u.error})`).join("; ")}. Checks that depend on{" "}
            {data.unread.length === 1 ? "it" : "them"} were skipped — a hop with no verdict is not a healthy hop.
          </Notice>
        )}
        {data && data.truncated.length > 0 && (
          <Notice tone="info">
            The cluster has more {data.truncated.join(", ")} than one read returns, so this view is partial. Pick a namespace to see it whole.
          </Notice>
        )}

        <QueryState isLoading={traffic.isLoading} isError={traffic.isError} error={traffic.error}>
          {data && view === "routes" &&
            (ingresses.length === 0 ? (
              <EmptyState
                icon={<Network />}
                title={problemsOnly ? "No route has a problem" : "No Ingress here"}
                description={
                  problemsOnly
                    ? "Every Ingress in this scope reaches a ready pod."
                    : "Nothing routes outside traffic into this scope. Services can still be reached inside the cluster — see the Services view."
                }
              />
            ) : (
              <div className="space-y-3">
                {ingresses.map((ingress) => (
                  <IngressBlock
                    key={ingress.key}
                    clusterId={clusterId}
                    ingress={ingress}
                    services={services}
                    showNamespace={!namespace}
                    onOpen={onOpen}
                    onEdit={() =>
                      setEditing({ kind: "ingress", target: { kind: "ingresses", namespace: ingress.namespace, name: ingress.name } })
                    }
                    onEditService={editService}
                  />
                ))}
              </div>
            ))}

          {data && view === "services" &&
            (serviceList.length === 0 ? (
              <EmptyState
                icon={<Network />}
                title={problemsOnly ? "No Service has a problem" : "No Service here"}
                description={problemsOnly ? "Every Service in this scope has a ready endpoint." : "Nothing in this scope exposes a workload."}
              />
            ) : (
              <div className="space-y-2">
                {serviceList.map((service) => (
                  <div key={service.key} className="space-y-1">
                    <p className="pl-6 text-[11px] text-fg-subtle">
                      {!namespace && `${service.namespace} · `}
                      {service.routedBy.length
                        ? `routed by ${service.routedBy.map((r) => r.name).join(", ")}`
                        : "no Ingress — reachable inside the cluster only"}
                    </p>
                    <PathRow clusterId={clusterId} service={service} onOpen={onOpen} onEditService={editService} />
                  </div>
                ))}
              </div>
            ))}

          {data && view === "conflicts" &&
            (data.conflicts.length === 0 ? (
              <EmptyState
                icon={<Network />}
                title="No route is claimed twice"
                description="No two Ingresses on the same class claim the same host and path. This is checked across every namespace, whatever the filter."
              />
            ) : (
              <FrameTable className="-mx-3 sm:-mx-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">host</TableHead>
                      <TableHead>path</TableHead>
                      <TableHead>class</TableHead>
                      <TableHead className="pr-4">claimed by</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.conflicts.map((c, i) => (
                      <TableRow key={i}>
                        <TableCell className="pl-4 text-xs text-foreground">{c.host || "*"}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {c.path} <span className="text-fg-subtle">{c.pathType}</span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{c.className ?? "—"}</TableCell>
                        <TableCell className="pr-4 text-xs">
                          <span className="flex flex-wrap gap-x-3 gap-y-1">
                            {c.ingresses.map((ing) => (
                              <button
                                key={`${ing.namespace}/${ing.name}`}
                                type="button"
                                onClick={() => onOpen({ kind: "ingresses", namespace: ing.namespace, name: ing.name })}
                                className="text-warn hover:underline"
                              >
                                {ing.namespace}/{ing.name}
                                <span className="text-fg-subtle"> → {ing.service ?? "—"}</span>
                              </button>
                            ))}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </FrameTable>
            ))}

          {data && view === "dns" && <DnsPanel view={data} onOpen={onOpen} />}
        </QueryState>
      </div>

      <EditResourceDialog
        clusterId={clusterId}
        kind={editing?.kind ?? "ingress"}
        target={editing?.target ?? null}
        namespaces={namespaces}
        onClose={() => setEditing(null)}
        onEditYaml={(target) => {
          setEditing(null);
          setEditingYaml(target);
        }}
      />
      <EditObjectDialog clusterId={clusterId} target={editingYaml} onClose={() => setEditingYaml(null)} />
    </Frame>
  );
}
