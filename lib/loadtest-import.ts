// K6_TESTING L1 — a saved `/api/runner` collection as the steps of a performance test.
//
// A collection is a list of requests somebody already got working, so a load
// test over the same flow should not be typed a second time. The conversion is
// pure and happens in the browser: the server validates the result like any
// other definition, so nothing here is trusted.
//
// What does not survive is NAMED, never dropped quietly: a request on another
// host (a builder step may not leave the target's origin), a SQL request, and
// auth shapes a step cannot carry.
import type { ApiCollection, CollectionItem, KeyValue, MockRouteDto, MockServerDto } from "@/lib/api/endpoints/api-builder";
import type { CatalogEndpoint } from "@/lib/api/endpoints/api-catalog";
import type { LoadTestMethod, LoadTestPair, LoadTestStep } from "@/lib/api/endpoints/loadtests";
import { newStepId } from "@/components/performance/shared";

export interface CollectionImport {
  steps: LoadTestStep[];
  /** the target these steps assume — null when the test already had one */
  baseUrl: string | null;
  /** plain collection variables the steps may reference */
  variables: Array<{ key: string; value: string }>;
  /** secret collection variables: named so they can be set as secrets, their values never copied */
  secretNames: string[];
  skipped: Array<{ name: string; reason: string }>;
}

const METHODS: LoadTestMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const RESERVED = /^(K6_.*|PATH|HOME|HOSTNAME|USER|PWD|SHELL|BASE_URL|IBRAHIM_.*)$/i;
const LEADING_VAR = /^\{\{\s*([^}\s]+)\s*\}\}/;
const MAX_STEPS = 50;

const usable = (name: string): boolean => VAR_NAME.test(name) && !RESERVED.test(name);

const pairs = (rows: KeyValue[] | undefined): LoadTestPair[] =>
  (rows ?? []).filter((r) => r.name.trim() !== "").map((r) => ({ key: r.name, value: r.value, enabled: r.enabled !== false }));

const originOf = (text: string): string | null => {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
};

function flatten(items: CollectionItem[], out: CollectionItem[] = []): CollectionItem[] {
  for (const item of items) {
    if (item.type === "folder") flatten(item.children, out);
    else out.push(item);
  }
  return out;
}

function bodyOf(item: Extract<CollectionItem, { type: "http" }>): LoadTestStep["body"] {
  const content = item.body ?? "";
  const mode = item.bodyMode;
  if (mode === "form-data" || mode === "x-www-form-urlencoded") {
    // both arrive as rows; a step sends rows urlencoded
    return { mode: "form", content: "", form: pairs(item.bodyForm) };
  }
  if (mode === "none" || (!mode && !content.trim())) return { mode: "none", content: "", form: [] };
  if (mode === "json") return { mode: "json", content, form: [] };
  if (mode === "raw") return { mode: "raw", content, form: [] };
  // stored before the editor recorded a mode: JSON when it reads as JSON
  const looksJson = /^\s*[[{]/.test(content);
  return { mode: looksJson ? "json" : "raw", content, form: [] };
}

export function collectionToSteps(collection: ApiCollection, currentBaseUrl: string): CollectionImport {
  const plain = new Map<string, string>();
  const secretNames: string[] = [];
  for (const variable of collection.variables ?? []) {
    if (variable.enabled === false) continue;
    if (variable.secret) secretNames.push(variable.key);
    else plain.set(variable.key, variable.value);
  }

  let base = currentBaseUrl.trim().replace(/\/+$/, "");
  const hadBase = base !== "";
  const steps: LoadTestStep[] = [];
  const skipped: CollectionImport["skipped"] = [];
  // the variable that stood for the host — it becomes the target, not a variable
  const baseVars = new Set<string>();

  for (const item of flatten(collection.items)) {
    if (item.type !== "http") {
      skipped.push({ name: item.name, reason: "not an HTTP request" });
      continue;
    }
    if (steps.length >= MAX_STEPS) {
      skipped.push({ name: item.name, reason: `a test holds at most ${MAX_STEPS} steps` });
      continue;
    }
    const raw = (item.url ?? "").trim();
    if (!raw) {
      skipped.push({ name: item.name, reason: "no URL" });
      continue;
    }

    let url: string | null = null;
    const lead = LEADING_VAR.exec(raw);
    if (lead) {
      // `{{base_url}}/orders` — the variable is the host. Its value becomes the
      // target when the test has none; the step keeps only the path.
      const value = (plain.get(lead[1]!) ?? "").replace(/\/+$/, "");
      const rest = raw.slice(lead[0].length) || "/";
      if (!base && originOf(value)) base = value;
      if (!value || !originOf(value) || originOf(value) === originOf(base)) {
        // an unknown variable in the host position is taken to mean the target
        const prefix = value && base && value !== base && originOf(value) ? new URL(value).pathname.replace(/\/+$/, "") : "";
        url = `${prefix}${rest.startsWith("/") || rest.startsWith("?") ? rest : `/${rest}`}`;
        baseVars.add(lead[1]!);
      }
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      const origin = originOf(raw.replace(/\{\{[^}]*\}\}/g, "x"));
      if (!base && origin) base = origin;
      if (origin && origin === originOf(base)) url = raw;
    } else {
      url = raw.startsWith("/") ? raw : `/${raw}`;
    }
    if (url === null) {
      skipped.push({ name: item.name, reason: `points at another host than ${base || "the target"}` });
      continue;
    }

    const headers = pairs(item.headers);
    const query = pairs(item.query);
    const auth = item.auth;
    if (auth?.type === "bearer" && auth.token) headers.push({ key: "Authorization", value: `Bearer ${auth.token}`, enabled: true });
    else if (auth?.type === "apiKey" && auth.key) (auth.in === "query" ? query : headers).push({ key: auth.key, value: auth.value, enabled: true });
    else if (auth && auth.type !== "none" && auth.type !== "bearer" && auth.type !== "apiKey") {
      skipped.push({ name: item.name, reason: `imported without its ${auth.type} auth — set it under Authentication` });
    }

    const method = METHODS.includes(item.method as LoadTestMethod) ? (item.method as LoadTestMethod) : "GET";
    steps.push({
      id: newStepId(),
      name: item.name.trim().slice(0, 80) || `${method} ${url}`.slice(0, 80),
      method,
      url,
      headers,
      query,
      body: bodyOf(item),
      expectStatus: null,
      thinkSeconds: 1,
      auth: "inherit",
      extract: (item.postResponse ?? [])
        .filter((rule) => usable(rule.varName))
        .map((rule) => ({ var: rule.varName, from: "body" as const, path: rule.path })),
      assertions: [],
    });
  }

  const variables = [...plain.entries()]
    .filter(([key]) => usable(key) && !baseVars.has(key))
    .map(([key, value]) => ({ key, value }));

  return {
    steps,
    baseUrl: hadBase ? null : base || null,
    variables,
    secretNames: secretNames.filter(usable),
    skipped,
  };
}

/** Split a possibly-absolute path/url into { origin, path } — a mock route and a
 *  catalog operation both write their path as the thing under one server. */
const splitUrl = (raw: string): { origin: string | null; path: string } => {
  const text = (raw ?? "").trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      return { origin: u.origin, path: `${u.pathname}${u.search}` || "/" };
    } catch {
      return { origin: null, path: "/" };
    }
  }
  return { origin: null, path: text.startsWith("/") ? text : `/${text}` };
};

const bodyFromText = (content: string): LoadTestStep["body"] => {
  if (!content.trim()) return { mode: "none", content: "", form: [] };
  return { mode: /^\s*[[{]/.test(content) ? "json" : "raw", content, form: [] };
};

/** A declared mock request body → a load step's request body. The mock's own
 *  stored `body` is the RESPONSE; what a step sends comes from the route's
 *  declared request fields, which is the only request-shaped thing on a route. */
const mockRequestBody = (req: MockRouteDto["request"]): LoadTestStep["body"] => {
  if (!req || !req.bodyType || req.bodyType === "none") return { mode: "none", content: "", form: [] };
  if (req.bodyType === "form-data" || req.bodyType === "x-www-form-urlencoded") {
    return { mode: "form", content: "", form: (req.fields ?? []).map((f) => ({ key: f.name, value: f.example ?? "", enabled: true })) };
  }
  if (req.bodyType === "json") {
    if (req.example?.trim()) return { mode: "json", content: req.example, form: [] };
    // build a skeleton object from the declared fields when no example was given
    const obj: Record<string, unknown> = {};
    for (const f of req.fields ?? []) {
      obj[f.name] = f.example ?? (f.type === "number" || f.type === "integer" ? 0 : f.type === "boolean" ? false : f.type === "array" ? [] : f.type === "object" ? {} : "");
    }
    return { mode: "json", content: Object.keys(obj).length ? JSON.stringify(obj, null, 2) : "", form: [] };
  }
  // raw / xml
  return { mode: "raw", content: req.example ?? "", form: [] };
};

/**
 * K6_TESTING — a mock server's routes become steps. The mock's own `baseUrl`
 * is the target when the test has none; a route whose path is absolute and
 * points elsewhere is skipped, same rule a collection import follows. Declared
 * request params (query/header) and body fields are carried onto the step.
 */
export function mockServerToSteps(server: MockServerDto, currentBaseUrl: string): CollectionImport {
  let base = currentBaseUrl.trim().replace(/\/+$/, "");
  const hadBase = base !== "";
  if (!base) base = (server.baseUrl ?? "").trim().replace(/\/+$/, "");
  const steps: LoadTestStep[] = [];
  const skipped: CollectionImport["skipped"] = [];

  for (const route of server.routes as MockRouteDto[]) {
    if (route.enabled === false) continue;
    if (steps.length >= MAX_STEPS) {
      skipped.push({ name: route.name, reason: `a test holds at most ${MAX_STEPS} steps` });
      continue;
    }
    const { origin, path } = splitUrl(route.path);
    if (origin && base && originOf(base) && origin !== originOf(base)) {
      skipped.push({ name: route.name, reason: `points at another host than ${base}` });
      continue;
    }
    const method = METHODS.includes(route.method as LoadTestMethod) ? (route.method as LoadTestMethod) : "GET";
    const params = route.request?.params ?? [];
    const query = params.filter((p) => p.in === "query").map((p) => ({ key: p.name, value: p.example ?? "", enabled: true }));
    const headers = params.filter((p) => p.in === "header").map((p) => ({ key: p.name, value: p.example ?? "", enabled: true }));
    steps.push({
      id: newStepId(),
      name: route.name.trim().slice(0, 80) || `${method} ${path}`.slice(0, 80),
      method,
      url: path,
      headers,
      query,
      body: method === "GET" || method === "HEAD" ? { mode: "none", content: "", form: [] } : mockRequestBody(route.request),
      expectStatus: null,
      thinkSeconds: 1,
      auth: "inherit",
      extract: [],
      assertions: [],
    });
  }

  return { steps, baseUrl: hadBase ? null : base || null, variables: [], secretNames: [], skipped };
}

/**
 * K6_TESTING — chosen catalog operations become steps. `server` is the catalog
 * server the reader picked (an operation's `servers[0]` otherwise); it is the
 * target when the test has none. A path template keeps its `{id}` so the reader
 * fills it on the next screen — a step URL with `{id}` in it is a visible todo,
 * not a silent 404.
 */
export function catalogEndpointsToSteps(endpoints: CatalogEndpoint[], server: string, currentBaseUrl: string): CollectionImport {
  let base = currentBaseUrl.trim().replace(/\/+$/, "");
  const hadBase = base !== "";
  const serverOrigin = originOf(server) ?? server.trim().replace(/\/+$/, "");
  if (!base && serverOrigin) base = serverOrigin;
  const steps: LoadTestStep[] = [];
  const skipped: CollectionImport["skipped"] = [];

  for (const ep of endpoints) {
    if (steps.length >= MAX_STEPS) {
      skipped.push({ name: `${ep.method} ${ep.path}`, reason: `a test holds at most ${MAX_STEPS} steps` });
      continue;
    }
    const method = METHODS.includes(ep.method as LoadTestMethod) ? (ep.method as LoadTestMethod) : "GET";
    const query = (ep.parameters ?? [])
      .filter((p) => p.in === "query" && p.required)
      .map((p) => ({ key: p.name, value: "", enabled: true }));
    // an example request body, when the spec gives one for a write method
    const example = ep.requestBody?.[0]?.example;
    const content = example === undefined || example === null ? "" : typeof example === "string" ? example : JSON.stringify(example, null, 2);
    const hasTemplate = /\{[^}]+\}/.test(ep.path);
    steps.push({
      id: newStepId(),
      name: (ep.summary || ep.operationId || `${method} ${ep.path}`).slice(0, 80),
      method,
      url: ep.path.startsWith("/") ? ep.path : `/${ep.path}`,
      headers: [],
      query,
      body: method === "GET" || method === "HEAD" ? { mode: "none", content: "", form: [] } : bodyFromText(content),
      expectStatus: null,
      thinkSeconds: 1,
      auth: "inherit",
      extract: [],
      assertions: [],
    });
    if (hasTemplate) skipped.push({ name: `${ep.method} ${ep.path}`, reason: "has a path placeholder like {id} — fill it in on the step" });
  }

  return { steps, baseUrl: hadBase ? null : base || null, variables: [], secretNames: [], skipped };
}
