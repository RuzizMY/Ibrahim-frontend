import { describe, expect, it } from "vitest";
import type { Edge } from "reactflow";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import {
  LayoutCache,
  blastRadius,
  buildRelationGraph,
  classifyEdges,
  clusterGroupFor,
  clusterResources,
  graphOutline,
  nearestNode,
  nodeAriaLabel,
} from "./cloud-graph";

/**
 * The canvas's graph rules: clustering a crowd before layout, the generic
 * containment layout, and blast radius — which must tell "lives inside" from
 * "sends traffic to", or a failing instance would take its VPC down with it.
 */

const res = (id: string, service: string, extra: Record<string, unknown> = {}, status = "running"): CloudResource => ({
  id,
  type: "compute",
  name: id,
  region: "eu-west-1",
  status,
  metadata: { service, ...extra },
});

describe("clusterResources", () => {
  const subnet = res("subnet-1", "subnet");
  const lb = res("lb", "load_balancer", { parentId: "subnet-1", links: [{ to: "vm-3", kind: "routes_to" }, { to: "vm-4", kind: "routes_to" }] });
  const vms = Array.from({ length: 30 }, (_, i) => res(`vm-${i}`, "vm", { parentId: "subnet-1" }, i === 7 ? "deallocated" : "running"));

  it("folds a crowd of same-service leaves into one node and re-points links at it", () => {
    const out = clusterResources([subnet, lb, ...vms], clusterGroupFor("azure"), new Set());
    expect(out.resources).toHaveLength(3);
    const cluster = out.resources.find((r) => r.id.startsWith("cluster:"))!;
    expect(cluster.name).toBe("30 × vm");
    expect(cluster.status).toBe("degraded"); // one member is deallocated
    expect((cluster.metadata.cluster as { problems: number }).problems).toBe(1);
    // the balancer's two links to members become ONE link to the cluster
    expect(out.resources.find((r) => r.id === "lb")!.metadata.links).toEqual([{ to: cluster.id, kind: "routes_to" }]);
  });

  it("leaves an expanded group, a small group and any container alone", () => {
    const key = "subnet-1::vm";
    expect(clusterResources([subnet, lb, ...vms], clusterGroupFor("azure"), new Set([key])).resources).toHaveLength(32);
    expect(clusterResources([subnet, ...vms.slice(0, 5)], clusterGroupFor("azure"), new Set()).resources).toHaveLength(6);
  });

  it("groups AWS instances by subnet, so the shipped builder places the cluster where they were", () => {
    const ec2 = Array.from({ length: 26 }, (_, i) => res(`i-${i}`, "ec2", { subnetId: "subnet-a", vpcId: "vpc-1" }));
    const out = clusterResources(ec2, clusterGroupFor("aws"), new Set());
    expect(out.resources).toHaveLength(1);
    expect(out.resources[0]!.metadata.subnetId).toBe("subnet-a");
  });
});

describe("buildRelationGraph", () => {
  const rg = res("rg", "resource_group");
  const vnet = res("vnet", "vnet", { parentId: "rg" });
  const subnet = res("sn", "subnet", { parentId: "vnet" });
  const vm = res("vm", "vm", { parentId: "sn", vmSize: "Standard_D4s_v5" });
  const lb = res("lb", "load_balancer", { parentId: "rg", links: [{ to: "vm", kind: "routes_to" }, { to: "ghost", kind: "uses" }] });

  it("nests by parentId, draws stated links, and never an edge into nothing", () => {
    const g = buildRelationGraph([rg, vnet, subnet, vm, lb], () => true);
    expect(g.nodes).toHaveLength(5);
    const kinds = g.edges.map((e) => `${e.data.kind}:${e.source}->${e.target}`).sort();
    expect(kinds).toEqual(["contains:rg->lb", "contains:rg->vnet", "contains:sn->vm", "contains:vnet->sn", "routes_to:lb->vm"]);
    const x = (id: string) => g.nodes.find((n) => n.id === id)!.position.x;
    expect(x("vm")).toBeGreaterThan(x("sn"));
    expect(g.nodes.find((n) => n.id === "vm")!.data.subtitle).toContain("Standard_D4s_v5");
  });

  it("re-attaches children of a hidden service to the nearest shown ancestor", () => {
    const g = buildRelationGraph([rg, vnet, subnet, vm, lb], (s) => s !== "subnet" && s !== "vnet");
    expect(g.edges.filter((e) => e.data.kind === "contains").map((e) => `${e.source}->${e.target}`).sort()).toEqual(["rg->lb", "rg->vm"]);
  });

  it("survives a parent cycle in bad data", () => {
    const a = res("a", "vm", { parentId: "b" });
    const b = res("b", "vm", { parentId: "a" });
    expect(() => buildRelationGraph([a, b], () => true)).not.toThrow();
  });
});

describe("blastRadius", () => {
  // vpc ⊃ subnet ⊃ {web, db}; alb → web → db; client → alb
  const edges: Edge[] = [
    { id: "1", source: "vpc", target: "subnet", data: { kind: "contains" } },
    { id: "2", source: "subnet", target: "web", data: { kind: "contains" } },
    { id: "3", source: "subnet", target: "db", data: { kind: "contains" } },
    { id: "4", source: "alb", target: "web", data: { kind: "routes_to" } },
    { id: "5", source: "web", target: "db", data: { kind: "uses" } },
    { id: "6", source: "client", target: "alb", data: { kind: "routes_to" } },
  ];

  it("a failing database takes down everything upstream of it, not its subnet", () => {
    const b = blastRadius("db", edges);
    expect([...b.affected].sort()).toEqual(["alb", "client", "web"]);
    expect([...b.dependsOn].sort()).toEqual(["subnet", "vpc"]);
  });

  it("a failing subnet takes its contents and their callers", () => {
    const b = blastRadius("subnet", edges);
    expect([...b.affected].sort()).toEqual(["alb", "client", "db", "web"]);
    expect([...b.dependsOn]).toEqual(["vpc"]);
  });

  it("the load balancer depends on what it routes to", () => {
    const b = blastRadius("alb", edges);
    expect([...b.affected]).toEqual(["client"]);
    expect([...b.dependsOn].sort()).toEqual(["db", "web"]);
  });

  it("classifies the shipped builders' edges by their source", () => {
    const out = classifyEdges(
      [
        { id: "vpc", position: { x: 0, y: 0 }, data: { resType: "vpc" } as never },
        { id: "lb", position: { x: 0, y: 0 }, data: { resType: "elbv2" } as never },
      ],
      [
        { id: "a", source: "vpc", target: "lb" },
        { id: "b", source: "lb", target: "x" },
      ],
    );
    expect(out.map((e) => e.data.kind)).toEqual(["contains", "routes_to"]);
  });
});

describe("LayoutCache", () => {
  it("builds once per key and evicts the least recently used", () => {
    const cache = new LayoutCache<number>(2);
    let builds = 0;
    const get = (k: string) => cache.get(k, () => ++builds);
    get("a");
    get("a");
    get("b");
    get("a");
    get("c"); // evicts b
    get("b");
    expect(builds).toBe(4);
  });
});

describe("accessibility", () => {
  it("speaks the status in words and flags a problem", () => {
    expect(nodeAriaLabel({ label: "web-1", resType: "load_balancer", status: "running" })).toBe("web-1, load balancer, running");
    expect(nodeAriaLabel({ label: "db", resType: "database", status: "stopped", subtitle: "pg" })).toBe(
      "db, database, needs attention: stopped, pg",
    );
  });

  it("moves to the nearest node in a direction, preferring the same row", () => {
    const at = (id: string, x: number, y: number) => ({ id, position: { x, y }, width: 100, height: 40 });
    const nodes = [at("a", 0, 0), at("right", 300, 0), at("diag", 200, 120), at("below", 0, 120)];
    expect(nearestNode(nodes, "a", "right")).toBe("right");
    expect(nearestNode(nodes, "a", "down")).toBe("below");
    expect(nearestNode(nodes, "a", "left")).toBeNull();
    expect(nearestNode(nodes, "missing", "up")).toBeNull();
  });

  it("outlines containment as a tree and lists traffic on both ends", () => {
    const node = (id: string, resType: string, status = "running") => ({
      id,
      position: { x: 0, y: 0 },
      data: { label: id, resType, status, resource: res(id, resType) },
    });
    const nodes = [node("vpc", "vpc"), node("subnet", "subnet"), node("lb", "load_balancer"), node("vm", "instance", "stopped")];
    const edges = [
      { id: "1", source: "vpc", target: "subnet", data: { kind: "contains" } },
      { id: "2", source: "subnet", target: "vm", data: { kind: "contains" } },
      { id: "3", source: "lb", target: "vm", data: { kind: "routes_to" } },
    ] as Edge[];
    const tree = graphOutline(nodes, edges);
    expect(tree.map((t) => t.id)).toEqual(["vpc", "lb"]);
    const vm = tree[0]!.children[0]!.children[0]!;
    expect(vm).toMatchObject({ id: "vm", problem: true, receivesFrom: ["lb"] });
    expect(tree[1]!.sendsTo).toEqual(["vm"]);
  });

  it("keeps nodes caught in a containment cycle", () => {
    const node = (id: string) => ({ id, position: { x: 0, y: 0 }, data: { label: id, resType: "vpc", status: "", resource: res(id, "vpc") } });
    const edges = [
      { id: "1", source: "a", target: "b", data: { kind: "contains" } },
      { id: "2", source: "b", target: "a", data: { kind: "contains" } },
    ] as Edge[];
    const tree = graphOutline([node("a"), node("b")], edges);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.children.map((c) => c.id)).toEqual(["b"]);
  });
});
