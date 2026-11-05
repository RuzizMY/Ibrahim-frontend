// Pure graph logic behind the Live infrastructure canvas (docs/CLOUD.md
// Phase 3 + 7). No React here, so each rule is testable on its own:
//
//   clusterResources   collapse a crowd of siblings into one node BEFORE layout,
//                      so a subnet with 400 instances draws as one card and
//                      every builder (AWS, DigitalOcean, the generic one) gets
//                      the same treatment for free
//   buildRelationGraph the containment-tree layout for providers whose inventory
//                      uses the `parentId` + `links` convention (Azure, GCP,
//                      Linode, Cloudflare)
//   blastRadius        what fails with a node, and what it depends on
//   LayoutCache        a small LRU, so flipping tabs or filters back never pays
//                      the layout twice
//   nodeAriaLabel · nearestNode · graphOutline
//                      the canvas without a mouse or without sight: a spoken
//                      name per node, arrow-key moves between nodes, and the
//                      same graph as a nested list

import type { Edge, Node } from "reactflow";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";

export type EdgeKind = "contains" | "routes_to" | "uses" | "member_of";

export interface ResourceLink {
  to: string;
  kind: Exclude<EdgeKind, "contains">;
  label?: string;
}

const meta = (r: CloudResource): Record<string, unknown> => (r.metadata ?? {}) as Record<string, unknown>;
export const serviceOf = (r: CloudResource): string =>
  String(meta(r).service ?? meta(r).kind ?? r.type ?? "other");
export const parentOf = (r: CloudResource): string | null => {
  const p = meta(r).parentId;
  return typeof p === "string" && p ? p : null;
};
export const linksOf = (r: CloudResource): ResourceLink[] =>
  Array.isArray(meta(r).links) ? (meta(r).links as ResourceLink[]) : [];

/** Services that CONTAIN things. An edge out of one of these is containment, not traffic. */
export const CONTAINER_SERVICES = new Set([
  "vpc",
  "subnet",
  "region",
  "account",
  "subscription",
  "resource_group",
  "project",
  "vpc_network",
  "vnet",
  "zone",
]);

/** Statuses read as "a problem" on the canvas — the same words the overview reads. */
const PROBLEM = /^(error|failed|failure|unhealthy|impaired|down|degraded|stopped|stopping|offline|off|deallocated|terminated|suspended|crashed|inaccessible|storage-full)$/;
export const isProblemStatus = (status: string | null | undefined) =>
  PROBLEM.test((status ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-"));

// --- clustering ------------------------------------------------------------------

export interface ClusterInfo {
  key: string;
  count: number;
  problems: number;
  /** member ids — a search hit inside a cluster expands it */
  members: string[];
  service: string;
}

export const CLUSTER_AT = 24;

/**
 * Replaces each group of more than `limit` same-service LEAF resources that
 * share a grouping key (their subnet, VPC or parent) with one synthetic
 * resource. The synthetic one keeps the group's grouping metadata, so the
 * provider's own builder places it exactly where the members would have gone.
 * Links pointing at a member are re-pointed at the cluster.
 */
export function clusterResources(
  resources: CloudResource[],
  groupOf: (r: CloudResource) => string | null,
  expanded: ReadonlySet<string>,
  limit = CLUSTER_AT,
): { resources: CloudResource[]; clusters: Map<string, ClusterInfo>; memberOf: Map<string, string> } {
  const containers = new Set(resources.map(parentOf).filter((p): p is string => !!p));
  const groups = new Map<string, CloudResource[]>();
  for (const r of resources) {
    // a resource something else sits inside is never folded away
    if (containers.has(r.id) || CONTAINER_SERVICES.has(serviceOf(r))) continue;
    const g = groupOf(r);
    if (!g) continue;
    const key = `${g}::${serviceOf(r)}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }

  const memberOf = new Map<string, string>();
  const clusters = new Map<string, ClusterInfo>();
  const synthetic: CloudResource[] = [];
  for (const [key, members] of groups) {
    if (members.length <= limit || expanded.has(key)) continue;
    const id = `cluster:${key}`;
    const first = members[0]!;
    const problems = members.filter((m) => isProblemStatus(m.status)).length;
    const info: ClusterInfo = { key, count: members.length, problems, members: members.map((m) => m.id), service: serviceOf(first) };
    clusters.set(id, info);
    for (const m of members) memberOf.set(m.id, id);
    // Union of the members' outbound links, de-duplicated.
    const out = new Map<string, ResourceLink>();
    for (const m of members) for (const l of linksOf(m)) out.set(`${l.kind}:${l.to}`, l);
    synthetic.push({
      ...first,
      id,
      name: `${members.length} × ${serviceOf(first)}`,
      // the cluster's own status is the worst of its members, so "only problems" still sees it
      status: problems > 0 ? "degraded" : first.status,
      metadata: { ...meta(first), cluster: info, links: [...out.values()], tags: {} },
    });
  }
  if (clusters.size === 0) return { resources, clusters, memberOf };

  const kept = resources
    .filter((r) => !memberOf.has(r.id))
    .map((r) => {
      const links = linksOf(r);
      if (!links.some((l) => memberOf.has(l.to))) return r;
      const seen = new Set<string>();
      const rerouted = links
        .map((l) => ({ ...l, to: memberOf.get(l.to) ?? l.to }))
        .filter((l) => (seen.has(`${l.kind}:${l.to}`) ? false : (seen.add(`${l.kind}:${l.to}`), true)));
      return { ...r, metadata: { ...meta(r), links: rerouted } };
    });
  return { resources: [...kept, ...synthetic], clusters, memberOf };
}

/** Where a resource groups for clustering, per provider builder. */
export function clusterGroupFor(provider: string): (r: CloudResource) => string | null {
  if (provider === "aws") {
    return (r) => {
      const m = meta(r);
      return serviceOf(r) === "ec2" ? String(m.subnetId ?? m.vpcId ?? "none") : null;
    };
  }
  if (provider === "digitalocean") {
    return (r) => (serviceOf(r) === "droplet" ? String(meta(r).vpcId ?? meta(r).region ?? "none") : null);
  }
  return (r) => parentOf(r) ?? "root";
}

// --- generic containment layout -----------------------------------------------------

export interface GraphNodeData {
  label: string;
  resType: string;
  status: string;
  subtitle?: string;
  resource: CloudResource;
  vertical?: boolean;
}

const COL_W = 270;
const ROW_H = 92;

function subtitleOf(r: CloudResource): string | undefined {
  const m = meta(r);
  const cluster = m.cluster as ClusterInfo | undefined;
  if (cluster) return `${cluster.problems} not normal · click to expand`;
  const bits = [m.vmSize, m.machineType, m.type, m.sku, m.tier, m.cidr, m.recordType, m.engine]
    .filter((x) => typeof x === "string" && x)
    .map(String);
  if (m.recordType) bits.push(m.proxied ? "proxied" : "DNS only");
  if (r.region && !["global", "external"].includes(r.region)) bits.push(r.region);
  return bits.slice(0, 3).join(" · ") || undefined;
}

/**
 * A left-to-right tidy tree over `parentId`, with the provider's stated links
 * drawn on top. A hidden service's children re-attach to the nearest shown
 * ancestor, so hiding "resource groups" flattens the tree instead of orphaning it.
 */
export function buildRelationGraph(
  resources: CloudResource[],
  show: (service: string) => boolean,
): { nodes: Node<GraphNodeData>[]; edges: Edge[] } {
  const byId = new Map(resources.map((r) => [r.id, r]));
  const visible = resources.filter((r) => show(serviceOf(r)));
  const visibleIds = new Set(visible.map((r) => r.id));

  const shownParent = (r: CloudResource): string | null => {
    let p = parentOf(r);
    const guard = new Set<string>();
    while (p && !visibleIds.has(p)) {
      if (guard.has(p)) return null;
      guard.add(p);
      const up = byId.get(p);
      p = up ? parentOf(up) : null;
    }
    return p;
  };

  const children = new Map<string | null, CloudResource[]>();
  for (const r of visible) {
    const p = shownParent(r);
    const list = children.get(p) ?? [];
    list.push(r);
    children.set(p, list);
  }
  // stable order: containers first, then by service and name
  for (const list of children.values()) {
    list.sort(
      (a, b) =>
        Number(children.has(b.id)) - Number(children.has(a.id)) ||
        serviceOf(a).localeCompare(serviceOf(b)) ||
        a.name.localeCompare(b.name),
    );
  }

  const nodes: Node<GraphNodeData>[] = [];
  const edges: Edge[] = [];
  let cursor = 0;
  const place = (r: CloudResource, depth: number, trail: Set<string>): number => {
    const kids = trail.has(r.id) ? [] : (children.get(r.id) ?? []);
    let y: number;
    if (kids.length === 0) {
      y = cursor;
      cursor += ROW_H;
    } else {
      const next = new Set(trail).add(r.id);
      const ys = kids.map((k) => place(k, depth + 1, next));
      y = (ys[0]! + ys[ys.length - 1]!) / 2;
      for (const k of kids) {
        edges.push({
          id: `c:${r.id}->${k.id}`,
          source: r.id,
          target: k.id,
          data: { kind: "contains" satisfies EdgeKind },
          style: { stroke: "var(--border)", strokeWidth: 1, strokeDasharray: "4 4" },
        });
      }
    }
    nodes.push({
      id: r.id,
      type: "cloud",
      position: { x: depth * COL_W, y },
      data: { label: r.name || r.id, resType: serviceOf(r), status: r.status, subtitle: subtitleOf(r), resource: r },
    });
    return y;
  };
  for (const root of children.get(null) ?? []) {
    place(root, 0, new Set());
    cursor += ROW_H / 3;
  }

  for (const r of visible) {
    for (const l of linksOf(r)) {
      if (!visibleIds.has(l.to)) continue;
      edges.push({
        id: `l:${r.id}->${l.to}:${l.kind}`,
        source: r.id,
        target: l.to,
        label: l.label,
        data: { kind: l.kind },
        animated: l.kind === "routes_to",
        style: { stroke: "var(--border-strong)", strokeWidth: 1.5 },
      });
    }
  }
  return { nodes, edges };
}

/**
 * The shipped AWS/DigitalOcean builders draw containment and traffic with the
 * same edge. An edge out of a container service is containment; anything else
 * is traffic — that is what lets blast radius tell "lives inside" from "calls".
 */
export function classifyEdges(nodes: Node<GraphNodeData>[], edges: Edge[]): Edge[] {
  const typeOf = new Map(nodes.map((n) => [n.id, n.data?.resType ?? ""]));
  return edges.map((e) =>
    e.data?.kind ? e : { ...e, data: { ...(e.data ?? {}), kind: CONTAINER_SERVICES.has(typeOf.get(e.source) ?? "") ? "contains" : "routes_to" } },
  );
}

// --- blast radius ---------------------------------------------------------------------

export interface BlastRadius {
  /** fail if the selection fails: everything inside it, and everything that sends traffic to any of those */
  affected: Set<string>;
  /** what the selection needs: where it lives, and what it sends traffic to */
  dependsOn: Set<string>;
}

/**
 * `from → to` on a traffic edge means "from depends on to". So when X fails:
 *   - every containment descendant of X fails with it (a VPC takes its subnets),
 *   - every node that reaches X, or one of those descendants, through traffic
 *     edges loses something it needs — transitively, upstream.
 * And X depends on its containment ancestors plus everything it reaches downstream.
 */
export function blastRadius(selected: string, edges: Edge[]): BlastRadius {
  const contains = new Map<string, string[]>();
  const containedBy = new Map<string, string>();
  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
  for (const e of edges) {
    if (e.data?.kind === "contains") {
      push(contains, e.source, e.target);
      containedBy.set(e.target, e.source);
    } else {
      push(downstream, e.source, e.target);
      push(upstream, e.target, e.source);
    }
  }

  const walk = (starts: string[], next: Map<string, string[]>, into: Set<string>) => {
    const queue = [...starts];
    while (queue.length) {
      const id = queue.shift()!;
      for (const n of next.get(id) ?? []) {
        if (n === selected || into.has(n)) continue;
        into.add(n);
        queue.push(n);
      }
    }
  };

  const affected = new Set<string>();
  walk([selected], contains, affected);
  walk([selected, ...affected], upstream, affected);
  // a node that fell inside a failing container also takes its own contents
  walk([...affected], contains, affected);

  const dependsOn = new Set<string>();
  for (let p = containedBy.get(selected); p && !dependsOn.has(p); p = containedBy.get(p)) dependsOn.add(p);
  walk([selected], downstream, dependsOn);
  for (const a of affected) dependsOn.delete(a);
  return { affected, dependsOn };
}

// --- layout cache ----------------------------------------------------------------------

/** A tiny LRU. Layouts are pure functions of their key, so a hit is always valid. */
export class LayoutCache<T> {
  private map = new Map<string, T>();
  constructor(private readonly size = 8) {}
  get(key: string, build: () => T): T {
    const hit = this.map.get(key);
    if (hit !== undefined) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const value = build();
    this.map.set(key, value);
    if (this.map.size > this.size) this.map.delete(this.map.keys().next().value!);
    return value;
  }
}

// --- accessibility -----------------------------------------------------------------------

/** What a screen reader announces for a node — the status in words, never only a colour. */
export function nodeAriaLabel(d: Pick<GraphNodeData, "label" | "resType" | "status" | "subtitle">): string {
  const kind = d.resType.replace(/_/g, " ");
  const status = d.status ? `, ${isProblemStatus(d.status) ? "needs attention: " : ""}${d.status}` : "";
  return `${d.label}, ${kind}${status}${d.subtitle ? `, ${d.subtitle}` : ""}`;
}

export type NavDirection = "up" | "down" | "left" | "right";

/**
 * Arrow-key navigation over the drawn layout: the closest node whose centre lies
 * in that direction, with sideways drift costing double so "right" stays on the
 * row instead of jumping to a nearer node one row down. `null` at the edge.
 */
export function nearestNode(
  nodes: Array<Pick<Node, "id" | "position" | "width" | "height">>,
  fromId: string,
  dir: NavDirection,
): string | null {
  const centre = (n: Pick<Node, "position" | "width" | "height">) => ({
    x: n.position.x + (n.width ?? 0) / 2,
    y: n.position.y + (n.height ?? 0) / 2,
  });
  const from = nodes.find((n) => n.id === fromId);
  if (!from) return null;
  const o = centre(from);
  let best: { id: string; cost: number } | null = null;
  for (const n of nodes) {
    if (n.id === fromId) continue;
    const c = centre(n);
    const dx = c.x - o.x;
    const dy = c.y - o.y;
    const along = dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
    const across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0) continue;
    const cost = along + 2 * across;
    if (!best || cost < best.cost) best = { id: n.id, cost };
  }
  return best?.id ?? null;
}

export interface OutlineItem {
  id: string;
  label: string;
  resType: string;
  status: string;
  problem: boolean;
  /** traffic/use edges out of this node, by label */
  sendsTo: string[];
  /** traffic/use edges into this node, by label */
  receivesFrom: string[];
  children: OutlineItem[];
}

/**
 * The canvas as a nested list — the text alternative. Containment edges make
 * the tree (account → network → subnet → instance); every other edge is listed
 * on both ends in words, so nothing the drawing says is lost in the list.
 */
export function graphOutline(nodes: Node<GraphNodeData>[], edges: Edge[]): OutlineItem[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const labelOf = (id: string) => byId.get(id)?.data?.label ?? id;
  const parent = new Map<string, string>();
  const sends = new Map<string, string[]>();
  const receives = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    if (e.data?.kind === "contains") {
      if (!parent.has(e.target)) parent.set(e.target, e.source);
    } else {
      sends.set(e.source, [...(sends.get(e.source) ?? []), labelOf(e.target)]);
      receives.set(e.target, [...(receives.get(e.target) ?? []), labelOf(e.source)]);
    }
  }
  const kids = new Map<string, string[]>();
  const roots: string[] = [];
  for (const n of nodes) {
    const p = parent.get(n.id);
    if (p) kids.set(p, [...(kids.get(p) ?? []), n.id]);
    else roots.push(n.id);
  }
  const seen = new Set<string>();
  const build = (id: string): OutlineItem => {
    seen.add(id);
    const d = byId.get(id)!.data;
    return {
      id,
      label: d?.label ?? id,
      resType: d?.resType ?? "",
      status: d?.status ?? "",
      problem: isProblemStatus(d?.status),
      sendsTo: sends.get(id) ?? [],
      receivesFrom: receives.get(id) ?? [],
      children: (kids.get(id) ?? []).filter((k) => !seen.has(k)).map(build),
    };
  };
  const out = roots.map(build);
  // a containment cycle has no root; list what it left out rather than drop it
  for (const n of nodes) if (!seen.has(n.id)) out.push(build(n.id));
  return out;
}
