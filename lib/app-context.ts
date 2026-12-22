"use client";

// docs/APPS.md "one shared context bar" — the application, environment and time
// range every app view and every link out of it carries.
//
// The scope is client state, per application, kept for the browser session: two
// tabs on two apps keep two scopes, and coming back to an app finds the
// environment you left it on. `?env=<id>&range=<r>` seeds it, so a link to an
// app page can name the scope too.
//
// `evidenceHref` is the other half: the backend never writes a URL, it returns a
// typed EvidenceLink, and this is the one place that knows which page shows a
// deployment, a finding or a workload — and which filters that page reads, so the
// person lands on the evidence instead of searching for the application again.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AppEnvSlot, EvidenceLink, MetricRange } from "@/lib/api/endpoints/applications";
import { useK8sScope } from "@/lib/k8s-scope";

export const CONTEXT_RANGES: { value: MetricRange; label: string }[] = [
  { value: "15m", label: "Last 15 minutes" },
  { value: "1h", label: "Last 1 hour" },
  { value: "6h", label: "Last 6 hours" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
];

const RANGE_VALUES = new Set<string>(CONTEXT_RANGES.map((r) => r.value));

export interface AppScope {
  /** undefined = the server's choice (production, else the first environment) */
  environmentId?: string;
  range: MetricRange;
}

interface AppContextStore {
  scopes: Record<string, AppScope>;
  setEnvironment: (appId: string, environmentId: string | undefined) => void;
  setRange: (appId: string, range: MetricRange) => void;
}

const DEFAULT_SCOPE: AppScope = { range: "1h" };

export const useAppContextStore = create<AppContextStore>()(
  persist(
    (set) => ({
      scopes: {},
      setEnvironment: (appId, environmentId) =>
        set((s) => ({ scopes: { ...s.scopes, [appId]: { ...(s.scopes[appId] ?? DEFAULT_SCOPE), environmentId } } })),
      setRange: (appId, range) =>
        set((s) => ({ scopes: { ...s.scopes, [appId]: { ...(s.scopes[appId] ?? DEFAULT_SCOPE), range } } })),
    }),
    { name: "ibrahim-app-scope", storage: createJSONStorage(() => sessionStorage) },
  ),
);

/** This application's scope. */
export function useAppScope(appId: string): AppScope {
  return useAppContextStore((s) => s.scopes[appId] ?? DEFAULT_SCOPE);
}

/** Apply `?env=&range=` once, if present — read off `window`, not `useSearchParams`, so no Suspense boundary. */
export function seedScopeFromUrl(appId: string): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const env = params.get("env");
  const range = params.get("range");
  const store = useAppContextStore.getState();
  if (env) store.setEnvironment(appId, env);
  if (range && RANGE_VALUES.has(range)) store.setRange(appId, range as MetricRange);
}

export interface LinkContext {
  appId: string;
  /** `service.name` the app's telemetry carries — its slug */
  serviceName: string;
  environmentSlot?: AppEnvSlot;
  range: MetricRange;
}

/** telemetry normalizes `dev` to `development`; the logs facet filters on the stored value */
const telemetryEnv = (slot: AppEnvSlot | undefined) => (slot === "dev" ? "development" : slot);

const qs = (params: Record<string, string | undefined | false>) => {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) out.set(k, v);
  const s = out.toString();
  return s ? `?${s}` : "";
};

export function evidenceHref(link: EvidenceLink, ctx: LinkContext): string {
  const app = `/apps/${ctx.appId}`;
  switch (link.to) {
    case "build":
      // a build is an attempt: its page has the log, the verdict and the commit
      return `${app}/deployments/${link.runId}`;
    case "release":
      return `${app}/deployments?view=releases`;
    case "deployment":
      return `${app}/deployments/${link.deploymentId}`;
    case "approvals":
    case "failure":
      return app;
    case "metrics":
      return `${app}/metrics`;
    case "logs":
      return `/logs${qs({ service: ctx.serviceName, env: telemetryEnv(ctx.environmentSlot), level: link.errorsOnly && "error" })}`;
    case "traces":
      return `/traces${qs({ service: ctx.serviceName, range: `now-${ctx.range}`, errors: link.errorsOnly && "1" })}`;
    case "alert":
      return `/alerts${qs({ alert: link.alertId })}`;
    case "observe_service":
      return `/observe/${link.serviceId}`;
    case "load_test":
      return `/performance/tests/${link.testId}`;
    case "load_test_run":
      return `/performance/runs/${link.runId}`;
    case "security_target":
      return `/security/targets/${link.targetId}`;
    case "security_finding":
      return `/security/findings${qs({ target: link.targetId, finding: link.findingId })}`;
    case "k8s_cluster":
      return `/kubernetes/clusters/${link.clusterId}${qs({ view: "workloads", ns: link.namespace })}`;
    case "k8s_workload":
      return `/kubernetes/applications${qs({ workload: `deployments/${link.namespace}/${link.name}` })}`;
    case "cloud_account":
      return `/cloud${qs({ tab: "resources", account: link.accountId })}`;
    case "cloudflare_zone":
      return `/cloudflare/${link.zoneId}`;
    case "domains":
      return `${app}/domains`;
    case "ci":
      return `${app}/ci`;
    case "storage":
    case "scaling":
      return `${app}/scaling`;
  }
}

/**
 * Side effects a link needs before navigating: the Kubernetes Applications list
 * reads its cluster + namespace from the persistent k8s scope, not the URL, so a
 * workload link points that scope at the workload's cluster first.
 */
export function beforeEvidenceNavigate(link: EvidenceLink): void {
  if (link.to === "k8s_workload") {
    const scope = useK8sScope.getState();
    scope.setCluster(link.clusterId);
    scope.setNamespace(link.namespace);
  }
}
