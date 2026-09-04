import type { AssistantScope } from "@/lib/api/endpoints/assistant";

/**
 * PLAN_9 N7 — the docked assistant's answer to "what am I looking at?".
 *
 * The topbar dock has no page handing it a subject the way an "Explain this"
 * button does, so it derives one from the route. That derivation is the whole
 * point: a scope is not decoration, it is what the server turns into a tool
 * subset, a retrieval pass and a brief — so `/apps/<id>/deployments` must resolve
 * to `{ kind: 'application', id }` and not to a sentence in the prompt.
 *
 * Two deliberate shapes:
 *
 *  - A LIST page resolves to its domain kind with **no id**. The tool subset still
 *    narrows (an alerts dock offers the alert reads), and the server skips the
 *    brief because there is no subject to read — better than pretending an id.
 *  - Anything with no domain resolves to `page`, which narrows nothing and simply
 *    tells the model which screen the question came from.
 *
 * The `label` is what reaches the prompt (`scopePromptSection`), so it carries the
 * human name of the screen *and* the path, including a detail id the scope kind
 * has nowhere to put (a zone, a dataset, a workflow run).
 */

export interface PageScope {
  scope: AssistantScope;
  /** the screen's own name, for the dock's header and the "you moved" prompt */
  title: string;
  /** identity of the subject — remount the panel when this changes, not on every nav */
  key: string;
}

type Rule = {
  /** matched against the pathname; capture groups feed `id` / `detail` */
  match: RegExp;
  kind: AssistantScope["kind"];
  /** the screen's name; `$1`…`$n` interpolate the captures */
  title: string;
  /** which capture is the scope's own id — omit for a list page */
  idFrom?: number;
};

/**
 * First match wins, so detail routes are listed before the list routes they sit
 * under. Sub-tabs are a capture rather than a rule each: `/apps/[id]/metrics` and
 * `/apps/[id]/logs` are the same subject seen from different angles, and giving
 * them separate scopes would start a separate conversation per tab.
 */
const RULES: Rule[] = [
  // Applications (PLAN_6) — one scope for the whole app, tab in the title
  { match: /^\/apps\/new/, kind: "application", title: "New application wizard" },
  { match: /^\/apps\/([^/]+)(?:\/([^/]+))?/, kind: "application", title: "Application · $2", idFrom: 1 },
  { match: /^\/apps$/, kind: "application", title: "Applications" },

  // Kubernetes (PLAN_5)
  { match: /^\/kubernetes\/clusters\/([^/]+)/, kind: "cluster", title: "Cluster", idFrom: 1 },
  { match: /^\/kubernetes\/([^/]+)/, kind: "cluster", title: "Kubernetes · $1" },
  { match: /^\/kubernetes$/, kind: "cluster", title: "Kubernetes clusters" },

  // Observe (services, SLO, probes)
  { match: /^\/observe\/([^/]+)/, kind: "service", title: "Monitored service", idFrom: 1 },
  { match: /^\/observe$/, kind: "service", title: "Monitored services" },

  { match: /^\/alerts/, kind: "alert", title: "Alerts" },
  { match: /^\/remediation/, kind: "alert", title: "Auto-Fix policies" },

  // Telemetry (PLAN_7) — every explorer is a log search as far as the scope goes
  { match: /^\/traces\/([^/]+)/, kind: "trace", title: "Trace", idFrom: 1 },
  { match: /^\/traces$/, kind: "trace", title: "Traces" },
  { match: /^\/logs/, kind: "log", title: "Log explorer" },
  { match: /^\/elasticsearch\/([^/]+)/, kind: "log", title: "Elasticsearch · $1" },
  { match: /^\/sql\/([^/]+)/, kind: "log", title: "SQL · $1" },
  { match: /^\/mongo\/([^/]+)/, kind: "log", title: "Mongo · $1" },

  // Workflows (WORKFLOW_DAG). A run id is NOT a workflow id, so the run page
  // carries no scope id — the id goes in the label and the model looks it up
  // through listWorkflowRuns rather than the brief reading the wrong row.
  { match: /^\/workflows\/runs\/([^/]+)/, kind: "workflow", title: "Workflow run $1" },
  { match: /^\/workflows\/([^/]+)\/edit/, kind: "workflow", title: "Workflow builder", idFrom: 1 },
  { match: /^\/workflows/, kind: "workflow", title: "Workflows" },
  { match: /^\/state-machines/, kind: "workflow", title: "State machines" },

  // Support (PLAN_10)
  { match: /^\/support\/cases\/([^/]+)/, kind: "support_case", title: "Support case", idFrom: 1 },
  { match: /^\/support(?:\/([^/]+))?/, kind: "support_case", title: "Support · $1" },

  { match: /^\/models\/new/, kind: "model", title: "New model" },
  { match: /^\/models\/([^/]+)/, kind: "model", title: "Model", idFrom: 1 },
  { match: /^\/models$/, kind: "model", title: "Model registry" },

  { match: /^\/data-sources/, kind: "datasource", title: "Data sources" },
  { match: /^\/integrations/, kind: "datasource", title: "Marketplace" },
];

/** Screens with no domain scope — named so the `page` label is not just a path. */
const PAGE_TITLES: Array<[RegExp, string]> = [
  [/^\/$/, "Overview dashboard"],
  [/^\/dashboards/, "Dashboards"],
  [/^\/datasets\/([^/]+)/, "Dataset $1"],
  [/^\/datasets$/, "Datasets"],
  [/^\/visualize\/([^/]+)/, "Visualize · $1"],
  [/^\/visualize$/, "Visualization gallery"],
  [/^\/deployments/, "Deploy targets"],
  [/^\/infrastructure\/nodes\/([^/]+)/, "Fleet Agent node $1"],
  [/^\/infrastructure/, "Fleet Agents"],
  [/^\/cloudflare\/([^/]+)/, "Cloudflare zone $1"],
  [/^\/cloudflare$/, "Cloudflare zones"],
  [/^\/cloud/, "Cloud accounts"],
  [/^\/cost/, "Spend"],
  [/^\/topology/, "Service topology"],
  [/^\/settings/, "Workspace settings"],
  [/^\/api\/([^/]+)/, "API Builder · $1"],
  [/^\/api-catalog/, "API catalog"],
  [/^\/assistant/, "Assistant"],
  [/^\/pages/, "Pages"],
  [/^\/projects/, "Projects"],
];

const interpolate = (template: string, captures: (string | undefined)[]): string =>
  template
    .replace(/\$(\d)/g, (_, n: string) => captures[Number(n)] ?? "")
    .replace(/\s*·\s*$/, "")
    .trim();

const titleFromPath = (pathname: string): string => {
  for (const [match, title] of PAGE_TITLES) {
    const hit = match.exec(pathname);
    if (hit) return interpolate(title, hit as unknown as (string | undefined)[]);
  }
  const last = pathname.split("/").filter(Boolean).pop();
  return last ? last.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Overview";
};

/**
 * `search` is passed rather than read from `useSearchParams`, which would bail the
 * whole app shell out of static rendering. The dock reads `window.location.search`
 * at the moment it opens instead — the only moment its value matters.
 */
export function resolvePageScope(pathname: string, search = ""): PageScope {
  // a query string routinely IS the subject here (`/dashboards?id=…`), so it
  // belongs in the label even when it does not change the scope kind
  const where = `${pathname}${search && search !== "?" ? search : ""}`;

  for (const rule of RULES) {
    const hit = rule.match.exec(pathname);
    if (!hit) continue;
    const captures = hit as unknown as (string | undefined)[];
    const title = interpolate(rule.title, captures) || titleFromPath(pathname);
    const id = rule.idFrom ? captures[rule.idFrom] : undefined;
    return {
      scope: { kind: rule.kind, id, label: `${title} (${where})` },
      title,
      key: `${rule.kind}:${id ?? title}`,
    };
  }

  const title = titleFromPath(pathname);
  return {
    scope: { kind: "page", label: `${title} (${where})` },
    title,
    key: `page:${pathname}`,
  };
}
