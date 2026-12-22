import { describe, expect, it } from "vitest";

import type { ResourceSummary } from "@/lib/api/endpoints/k8s";
import type { FleetSummary, K8sOperation } from "@/lib/api/endpoints/k8s";
import {
  buildWorkloads,
  correlatedOperations,
  fleetIssues,
  environmentOf,
  headline,
  nodeIssues,
  parseCpu,
  parseMemory,
  runningSentence,
  workloadIssue,
} from "./k8s-workloads";

const NOW = Date.parse("2026-11-07T12:00:00Z");
const minsAgo = (m: number) => new Date(NOW - m * 60000).toISOString();

function res(kind: string, name: string, over: Partial<ResourceSummary> = {}): ResourceSummary {
  return {
    kind,
    apiVersion: "v1",
    name,
    namespace: "production",
    uid: `${kind}-${name}`,
    resourceVersion: "1",
    status: "Available",
    createdAt: minsAgo(600),
    labels: {},
    ownerReferences: [],
    detail: {},
    ...over,
  };
}

const owner = (kind: string, name: string) => [{ kind, name, uid: name, controller: true }];

function deployment(name: string, replicas: number, ready: number, extra: Record<string, unknown> = {}) {
  return res("deployments", name, {
    status: ready === 0 ? "Unavailable" : ready < replicas ? "Progressing" : "Available",
    labels: { "app.kubernetes.io/part-of": "shop", team: "payments" },
    detail: {
      replicas,
      readyReplicas: ready,
      updatedReplicas: replicas,
      images: ["registry.io/orders:v2.14"],
      selector: { app: name },
      ...extra,
    },
  });
}

function pod(name: string, rs: string, status = "Running", detail: Record<string, unknown> = {}) {
  return res("pods", name, {
    status,
    labels: { app: rs.split("-")[0]! },
    ownerReferences: owner("ReplicaSet", rs),
    detail: { restarts: 0, containers: [], ...detail },
  });
}

describe("quantities", () => {
  it("parses cpu and memory", () => {
    expect(parseCpu("250m")).toBe(0.25);
    expect(parseCpu("2")).toBe(2);
    expect(parseCpu("1500000n")).toBeCloseTo(0.0015);
    expect(parseCpu(undefined)).toBeNull();
    expect(parseMemory("128Mi")).toBe(128 * 1024 ** 2);
    expect(parseMemory("1G")).toBe(1e9);
    expect(parseMemory("garbage")).toBeNull();
  });
});

describe("environmentOf", () => {
  it("prefers a label, then a namespace that names one", () => {
    expect(environmentOf({ env: "qa" }, "production")).toBe("qa");
    expect(environmentOf({}, "shop-prod")).toBe("production");
    expect(environmentOf({}, "staging")).toBe("staging");
    expect(environmentOf({}, "payments")).toBeNull();
  });
});

describe("buildWorkloads", () => {
  it("walks pod → ReplicaSet → Deployment and joins services and ingresses", () => {
    const [w] = buildWorkloads({
      deployments: [deployment("orders", 2, 2)],
      replicasets: [
        res("replicasets", "orders-abc", { ownerReferences: owner("Deployment", "orders"), createdAt: minsAgo(18), detail: { revision: "7" } }),
        res("replicasets", "orders-old", { ownerReferences: owner("Deployment", "orders"), detail: { revision: "6" } }),
      ],
      pods: [pod("orders-abc-1", "orders-abc"), pod("orders-abc-2", "orders-abc")],
      services: [res("services", "orders-svc", { detail: { selector: { app: "orders" } } })],
      ingresses: [
        res("ingresses", "orders-ing", { detail: { hosts: ["orders.example.com"], rules: [{ service: "orders-svc" }] } }),
      ],
      podUsage: null,
    });
    expect(w!.pods).toHaveLength(2);
    expect(w!.services.map((s) => s.name)).toEqual(["orders-svc"]);
    expect(w!.hosts).toEqual(["orders.example.com"]);
    expect(w!.application).toBe("shop");
    expect(w!.owner).toBe("payments");
    expect(w!.environment).toBe("production");
    expect(w!.version).toBe("v2.14");
    expect(w!.revision).toBe("7");
    expect(w!.lastRolloutAt).toBe(minsAgo(18));
    expect(w!.canRollBack).toBe(true);
    expect(w!.usage).toBeNull();
    expect(w!.health).toBe("healthy");
    expect(runningSentence(w!)).toBe("2 running copies, all healthy");
  });

  it("attaches a CronJob's jobs and pods to the CronJob, not the list", () => {
    const ws = buildWorkloads({
      cronjobs: [res("cronjobs", "nightly", { status: "Active", detail: { schedule: "0 2 * * *", activeJobs: 0 } })],
      jobs: [res("jobs", "nightly-1", { status: "Failed", ownerReferences: owner("CronJob", "nightly"), detail: { failed: 1 } })],
    });
    expect(ws.map((w) => w.key)).toEqual(["cronjobs/production/nightly"]);
    expect(ws[0]!.health).toBe("degraded");
    expect(workloadIssue(ws[0]!, NOW)?.title).toBe("Scheduled task nightly failed");
  });

  it("sums usage only when metrics are present", () => {
    const [w] = buildWorkloads({
      deployments: [deployment("orders", 1, 1)],
      replicasets: [res("replicasets", "orders-abc", { ownerReferences: owner("Deployment", "orders") })],
      pods: [
        pod("orders-abc-1", "orders-abc", "Running", {
          containers: [{ name: "app", requests: { cpu: "500m", memory: "256Mi" }, limits: { memory: "512Mi" } }],
        }),
      ],
      podUsage: [{ name: "orders-abc-1", namespace: "production", containers: [{ name: "app", cpu: "250m", memory: "128Mi" }] }],
    });
    expect(w!.requests).toEqual({ cpu: 0.5, memory: 256 * 1024 ** 2 });
    expect(w!.limits.memory).toBe(512 * 1024 ** 2);
    expect(w!.limits.cpu).toBeNull();
    expect(w!.usage).toEqual({ cpu: 0.25, memory: 128 * 1024 ** 2 });
  });
});

describe("workloadIssue", () => {
  const rsets = [
    res("replicasets", "orders-abc", { ownerReferences: owner("Deployment", "orders"), createdAt: minsAgo(18), detail: { revision: "7" } }),
    res("replicasets", "orders-old", { ownerReferences: owner("Deployment", "orders"), detail: { revision: "6" } }),
  ];

  it("names OOMKilled as the cause and recommends a rollback after a recent change", () => {
    const crash = {
      restarts: 5,
      containers: [{ name: "app", reason: "CrashLoopBackOff", lastTerminationReason: "OOMKilled", exitCode: 137, limits: { memory: "256Mi" } }],
    };
    const [w] = buildWorkloads({
      deployments: [deployment("orders", 4, 1)],
      replicasets: rsets,
      pods: [
        pod("orders-abc-1", "orders-abc", "CrashLoopBackOff", crash),
        pod("orders-abc-2", "orders-abc", "CrashLoopBackOff", crash),
        pod("orders-abc-3", "orders-abc", "CrashLoopBackOff", crash),
        pod("orders-abc-4", "orders-abc"),
      ],
    });
    const issue = workloadIssue(w!, NOW)!;
    expect(issue.title).toBe("orders is restarting repeatedly");
    expect(issue.cause).toContain("OOMKilled");
    expect(issue.cause).toContain("256 MiB");
    expect(issue.recentChange?.text).toContain("18 minutes ago");
    expect(issue.actions.find((a) => a.recommended)?.id).toBe("rollback");
    expect(issue.affected).toHaveLength(3);
  });

  it("prefers an image pull failure over a generic outage", () => {
    const [w] = buildWorkloads({
      deployments: [deployment("orders", 1, 0)],
      replicasets: rsets,
      pods: [pod("orders-abc-1", "orders-abc", "ImagePullBackOff", { containers: [{ name: "app", reason: "ImagePullBackOff", image: "registry.io/orders:v9" }] })],
    });
    const issue = workloadIssue(w!, NOW)!;
    expect(issue.severity).toBe("error");
    expect(issue.title).toBe("orders cannot download its image");
    expect(issue.cause).toContain("registry.io/orders:v9");
  });

  it("files a pending, unschedulable pod under capacity", () => {
    const [w] = buildWorkloads({
      deployments: [deployment("orders", 2, 1, { updatedReplicas: 2 })],
      replicasets: [rsets[0]!],
      pods: [
        pod("orders-abc-1", "orders-abc"),
        pod("orders-abc-2", "orders-abc", "Pending", {
          conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable", message: "0/3 nodes: Insufficient cpu" }],
        }),
      ],
    });
    const issue = workloadIssue(w!, NOW)!;
    expect(issue.category).toBe("capacity");
    expect(issue.cause).toContain("Insufficient cpu");
  });

  it("raises nothing for a healthy or a stopped workload", () => {
    const ws = buildWorkloads({ deployments: [deployment("a", 2, 2), deployment("b", 0, 0)] });
    expect(ws.map((w) => workloadIssue(w, NOW))).toEqual([null, null]);
    expect(runningSentence(ws.find((w) => w.name === "b")!)).toContain("Stopped");
  });
});

describe("nodeIssues + headline", () => {
  it("reports not-ready and pressured machines and summarises them", () => {
    const issues = nodeIssues([
      res("nodes", "n1", { namespace: null, status: "NotReady" }),
      res("nodes", "n2", { namespace: null, status: "Ready", detail: { conditions: [{ type: "MemoryPressure", reason: "KubeletHasInsufficientMemory" }] } }),
      res("nodes", "n3", { namespace: null, status: "Ready", detail: { conditions: [{ type: "Ready", reason: null }] } }),
    ]);
    expect(issues.map((i) => i.title)).toEqual(["Machine n1 is not responding", "Machine n2 is low on memory"]);
    const h = headline(issues);
    expect(h.tone).toBe("error");
    expect(h.sentence).toBe("2 machines need attention.");
    expect(headline([]).tone).toBe("ok");
  });
});

describe("fleetIssues + correlatedOperations", () => {
  const fleet = {
    clusters: { total: 1, connected: 1, degraded: 0, error: 0, unknown: 0, stale: [{ id: "c2", name: "edge", lastSeenAt: null, status: "unknown" }] },
    problems: {
      total: 1,
      byCluster: [],
      items: [
        { clusterId: "c1", clusterName: "prod", kind: "pods", namespace: "shop", name: "orders-7d9f8c6b5-x2k4q", status: "CrashLoopBackOff", seenAt: minsAgo(3) },
      ],
    },
  } as unknown as FleetSummary;

  it("turns cached problems and silent clusters into plain issues", () => {
    const issues = fleetIssues(fleet);
    expect(issues.map((i) => i.title)).toEqual(["A copy of orders is restarting repeatedly", "edge has not reported recently"]);
    expect(issues[0]!.clusterId).toBe("c1");
  });

  it("flags only recent operations on an object that is now unhealthy", () => {
    const issues = fleetIssues(fleet);
    const op = (id: string, name: string, at: string) =>
      ({ id, clusterId: "c1", namespace: "shop", name, createdAt: at }) as K8sOperation;
    const set = correlatedOperations(
      [op("a", "orders-7d9f8c6b5-x2k4q", minsAgo(20)), op("b", "orders-7d9f8c6b5-x2k4q", minsAgo(300)), op("c", "other", minsAgo(5))],
      issues,
      NOW,
    );
    expect([...set]).toEqual(["a"]);
  });
});
