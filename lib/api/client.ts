// Core fetch wrapper shared by every endpoint module.
//
// - Session-cookie auth: credentials 'include' on every request.
// - Workspace scoping: injects X-Workspace-Id from the active workspace unless
//   an explicit workspaceId is passed (pass `null` to omit for public routes).
// - Idempotency: mutating verbs get an Idempotency-Key (auto crypto.randomUUID
//   unless supplied).
// - Errors: non-2xx parse the shared { error } envelope into an ApiError.
// - 204 / empty body resolves to undefined.

import { API_BASE, API_ORIGIN } from "./config";
import { ApiError, type ErrorEnvelope } from "./errors";
import { getActiveWorkspaceId } from "./workspace";

/** An array is sent as a repeated parameter (`?kind=pods&kind=nodes`), which is how the API reads lists. */
export type QueryValue = string | number | boolean | undefined | null | Array<string | number>;

/**
 * Query params. Typed as a broad object so plain interfaces (which lack an index
 * signature) can be passed directly; values are coerced to strings in buildUrl.
 */
export type QueryParams = Record<string, QueryValue> | object;

export interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: QueryParams;
  /** Explicit workspace id; `null` omits the header (public/root routes). */
  workspaceId?: string | null;
  /** Override the auto-generated Idempotency-Key for mutating requests. */
  idempotencyKey?: string;
  /** Extra headers (merged last). */
  headers?: Record<string, string>;
  /** Mount against API_ORIGIN instead of API_BASE (health, /shared/*, /x/*). */
  rootMounted?: boolean;
  /** Response handling: "json" (default) or "text" for non-JSON bodies (YAML specs). */
  parse?: "json" | "text";
  signal?: AbortSignal;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function buildUrl(path: string, query: QueryParams | undefined, rootMounted: boolean): string {
  const base = rootMounted ? API_ORIGIN : API_BASE;
  const url = new URL(`${base}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      // repeat rather than comma-join: `?clusterId=a&clusterId=b` is what the
      // backend's repeatable query params parse
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, String(item));
        continue;
      }
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** One place that turns RequestOptions into a fetch — shared by the buffered and streamed calls. */
function send(path: string, opts: RequestOptions): Promise<Response> {
  const method = (opts.method ?? "GET").toUpperCase();
  const defaultAccept = opts.parse === "text" ? "*/*" : "application/json";
  const headers: Record<string, string> = { Accept: defaultAccept, ...opts.headers };

  const hasBody = opts.body !== undefined;
  // FormData (multipart uploads / predict) — let the browser set the boundary.
  const isFormData = typeof FormData !== "undefined" && opts.body instanceof FormData;
  if (hasBody && !isFormData) headers["Content-Type"] = "application/json";

  // Workspace header: explicit value wins; `null` omits; default resolves from store.
  if (opts.workspaceId !== null) {
    const ws = opts.workspaceId ?? getActiveWorkspaceId();
    if (ws) headers["X-Workspace-Id"] = ws;
  }

  if (MUTATING.has(method)) {
    headers["Idempotency-Key"] = opts.idempotencyKey ?? crypto.randomUUID();
  }

  return fetch(buildUrl(path, opts.query, opts.rootMounted ?? false), {
    method,
    headers,
    credentials: "include",
    body: !hasBody ? undefined : isFormData ? (opts.body as FormData) : JSON.stringify(opts.body),
    signal: opts.signal,
  });
}

/**
 * Same auth, workspace and idempotency handling as `request`, but hands back the
 * raw Response so the caller can read the body as it arrives. Used by the
 * assistant's SSE turn, which is a POST with a body and so cannot be an
 * EventSource — errors still arrive as ApiError when the status is not 2xx.
 */
export async function requestStream(path: string, opts: RequestOptions = {}): Promise<Response> {
  const res = await send(path, { ...opts, headers: { Accept: "text/event-stream", ...opts.headers } });
  if (!res.ok) throw await toApiError(res);
  if (!res.body) throw new ApiError(res.status, "empty_stream", "The server returned no stream");
  return res;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await send(path, opts);

  if (!res.ok) throw await toApiError(res);

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (opts.parse === "text") return text as T;
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

async function toApiError(res: Response): Promise<ApiError> {
  let code = "http_error";
  let message = res.statusText || `Request failed with ${res.status}`;
  let details: Record<string, unknown> | undefined;
  try {
    const data = (await res.json()) as Partial<ErrorEnvelope>;
    if (data?.error) {
      code = data.error.code ?? code;
      message = data.error.message ?? message;
      details = data.error.details;
    }
  } catch {
    // Non-JSON error body — keep the status-derived defaults.
  }
  return new ApiError(res.status, code, message, details);
}

// Convenience verbs -----------------------------------------------------------

export const get = <T>(path: string, opts?: Omit<RequestOptions, "method" | "body">) =>
  request<T>(path, { ...opts, method: "GET" });

export const post = <T>(path: string, opts?: Omit<RequestOptions, "method">) =>
  request<T>(path, { ...opts, method: "POST" });

export const put = <T>(path: string, opts?: Omit<RequestOptions, "method">) =>
  request<T>(path, { ...opts, method: "PUT" });

export const patch = <T>(path: string, opts?: Omit<RequestOptions, "method">) =>
  request<T>(path, { ...opts, method: "PATCH" });

export const del = <T>(path: string, opts?: Omit<RequestOptions, "method" | "body">) =>
  request<T>(path, { ...opts, method: "DELETE" });
