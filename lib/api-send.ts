// Sending an HTTP request from the API tooling — the parts that are the same
// wherever the request came from.
//
// Two screens send: the request tool (a saved collection item) and the API
// catalog's "Try it" (an operation read out of a specification, saved nowhere).
// They ask different questions and are built differently, but the send itself —
// which side of the wire it leaves from, what a response is normalized into, how
// a status reads — is one answer, so it lives here rather than in either page.
//
// Pure functions only. No React, no fetching.

import { resolveVars } from "./api-variables";
import type { AuthType, HttpMethod, KeyValue, MockResponse, RequestAuth, RequestBody } from "./api-collections";
import { hostOf, isLocalHost } from "./api-browser-send";

export const HTTP_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export const AUTH_TYPES: { type: AuthType; label: string }[] = [
  { type: "none", label: "None" },
  { type: "bearer", label: "Bearer" },
  { type: "basic", label: "Basic" },
  { type: "apiKey", label: "API Key" },
  { type: "oauth2", label: "OAuth 2.0" },
];

/**
 * Where the HTTP call is actually made from.
 *
 * `server` answers CORS — the proxy fetches server-to-server, so no origin policy
 * applies. What it cannot do is reach the machine the browser is on:
 * `src/lib/ssrf.ts` refuses loopback and RFC1918 targets, and past the guard the
 * server's own `localhost` is a different computer. `browser` trades CORS back for
 * that reachability, which is the only way to test an API on your own laptop.
 *
 * `auto` is the default and picks per request, from the one fact that decides it:
 * whether the host is reachable from anywhere but here. This is what Postman's web
 * client does with its agents — the difference being that its third option is a
 * native helper you install, and ours is the page itself.
 */
export type SendMode = "auto" | "server" | "browser";

/** What `auto` resolves to — the mode a send actually runs in. */
export type ResolvedSendMode = "server" | "browser";

/**
 * The mode is a workstation preference, not a property of a request: someone
 * testing against their laptop wants it to stay chosen across every request they
 * open, which is also why it is not saved into the collection — and why the
 * catalog's "Try it" reads the same key rather than asking again.
 */
export const SEND_MODE_KEY = "ibrahim.api-request.send-mode";

export function readSendMode(): SendMode {
  if (typeof window === "undefined") return "auto";
  const stored = window.localStorage.getItem(SEND_MODE_KEY);
  return stored === "browser" || stored === "server" || stored === "auto" ? stored : "auto";
}

export function writeSendMode(mode: SendMode): void {
  if (typeof window !== "undefined") window.localStorage.setItem(SEND_MODE_KEY, mode);
}

/**
 * The routing rule, in one place so the picker, the strips and the send agree.
 * A host only this machine can reach is sent from this machine; everything else
 * goes through the proxy, which is both faster and free of CORS.
 */
export function resolveSendMode(mode: SendMode, resolvedUrl: string): ResolvedSendMode {
  if (mode !== "auto") return mode;
  const host = hostOf(resolvedUrl);
  return host && isLocalHost(host) ? "browser" : "server";
}

// ── status presentation ─────────────────────────────────────────────────────

/** Status 0 is our own "never got an answer" — it reads as a failure, not a 2xx. */
export function statusColor(status: number) {
  if (status < 100) return "text-rose-400 bg-rose-500/10 border-rose-500/25";
  if (status >= 500) return "text-rose-400 bg-rose-500/10 border-rose-500/25";
  if (status >= 400) return "text-amber-400 bg-amber-500/10 border-amber-500/25";
  if (status >= 300) return "text-sky-400 bg-sky-500/10 border-sky-500/25";
  return "text-emerald-400 bg-emerald-500/10 border-emerald-500/25";
}

export function statusDot(status: number) {
  if (status < 100) return "bg-rose-400";
  if (status >= 500) return "bg-rose-400";
  if (status >= 400) return "bg-amber-400";
  if (status >= 300) return "bg-sky-400";
  return "bg-emerald-400";
}

export const STATUS_TEXT: Record<number, string> = {
  200: "OK", 201: "Created", 204: "No Content", 400: "Bad Request",
  401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 500: "Internal Server Error",
};

// ── body helpers ────────────────────────────────────────────────────────────

export function humanSize(s: string): string {
  const bytes = new Blob([s]).size;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Validate a JSON string. Returns null when valid/empty, else message + line/col of the error. */
export function jsonError(src: string): { message: string; line: number; col: number } | null {
  const s = src.trim();
  if (!s) return null;
  try {
    JSON.parse(s);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid JSON";
    // Node/V8: "... at position 42 (line 3 column 5)" — prefer explicit line/column when present.
    const lc = msg.match(/line (\d+) column (\d+)/i);
    if (lc) return { message: msg, line: Number(lc[1]), col: Number(lc[2]) };
    const pos = msg.match(/position (\d+)/i);
    if (pos) {
      const idx = Number(pos[1]);
      const before = src.slice(0, idx);
      const line = before.split("\n").length;
      const col = idx - before.lastIndexOf("\n");
      return { message: msg, line, col };
    }
    return { message: msg, line: 0, col: 0 };
  }
}

/** Normalize a proxy send result — HTTP {status,headers,body,elapsedMs} or a SQL result — into the viewer shape. */
export function toMockResponse(res: Record<string, unknown>): MockResponse {
  const rawHeaders = res.headers;
  const headers: { key: string; value: string }[] = Array.isArray(rawHeaders)
    ? (rawHeaders as { key?: string; name?: string; value?: string }[]).map((h) => ({ key: h.key ?? h.name ?? "", value: String(h.value ?? "") }))
    : rawHeaders && typeof rawHeaders === "object"
      ? Object.entries(rawHeaders as Record<string, unknown>).map(([k, v]) => ({ key: k, value: String(v) }))
      : [];
  const hasHttp = typeof res.status === "number";
  const status = hasHttp ? (res.status as number) : 200;
  const rawBody = res.body ?? (hasHttp ? "" : res);
  const body = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody, null, 2);
  const time = typeof res.elapsedMs === "number" ? (res.elapsedMs as number) : typeof res.durationMs === "number" ? (res.durationMs as number) : 0;
  return {
    status,
    statusText: STATUS_TEXT[status] ?? "",
    time,
    size: humanSize(body),
    body,
    headers,
  };
}

/** All start-indices of `query` (case-insensitive) inside `text`. */
export function matchIndices(text: string, query: string): number[] {
  if (!query) return [];
  const out: number[] = [];
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  let i = 0;
  while (true) {
    const idx = hay.indexOf(needle, i);
    if (idx === -1) break;
    out.push(idx);
    i = idx + needle.length;
  }
  return out;
}

// ── auth helpers ────────────────────────────────────────────────────────────

export function authForType(type: AuthType): RequestAuth {
  switch (type) {
    case "bearer": return { type: "bearer", token: "" };
    case "basic": return { type: "basic", username: "", password: "" };
    case "apiKey": return { type: "apiKey", key: "", value: "", in: "header" };
    case "oauth2": return { type: "oauth2" };
    default: return { type: "none" };
  }
}

/** Substitute {{vars}} inside every string field of an auth block. */
export function resolveAuthVars(auth: RequestAuth, map: Record<string, string>): RequestAuth {
  const r = (s?: string) => (s === undefined ? undefined : resolveVars(s, map));
  switch (auth.type) {
    case "bearer": return { type: "bearer", token: r(auth.token) };
    case "basic": return { type: "basic", username: r(auth.username), password: r(auth.password) };
    case "apiKey": return { type: "apiKey", key: r(auth.key), value: r(auth.value), in: auth.in };
    case "oauth2": return { type: "oauth2", accessToken: r(auth.accessToken), tokenUrl: r(auth.tokenUrl), clientId: r(auth.clientId), clientSecret: r(auth.clientSecret), scope: r(auth.scope) };
    default: return { type: "none" };
  }
}


// ─── Request bodies ────────────────────────────────────────────────────────

/** Body modes edited as rows rather than as text. */
export const FORM_MODES: RequestBody["mode"][] = ["form-data", "x-www-form-urlencoded"];

export const BODY_MODES: { mode: RequestBody["mode"]; label: string }[] = [
  { mode: "none", label: "none" },
  { mode: "json", label: "json" },
  { mode: "form-data", label: "form-data" },
  { mode: "x-www-form-urlencoded", label: "urlencoded" },
  { mode: "raw", label: "raw" },
];

export function isFormMode(mode: RequestBody["mode"]): boolean {
  return FORM_MODES.includes(mode);
}

/** `a=1&b=2` → rows. Used when a body typed as text is switched to the row editor. */
export function parseFormRows(content: string): KeyValue[] {
  if (!content.trim()) return [];
  return content
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      const rawValue = eq === -1 ? "" : pair.slice(eq + 1);
      const decode = (v: string) => {
        try {
          return decodeURIComponent(v.replace(/\+/g, " "));
        } catch {
          return v;
        }
      };
      return { key: decode(rawKey), value: decode(rawValue), enabled: true };
    });
}

/** Rows → `a=1&b=2`, disabled and unnamed rows dropped. */
export function serializeFormRows(rows: KeyValue[]): string {
  return rows
    .filter((r) => r.enabled && r.key)
    .map((r) => `${encodeURIComponent(r.key)}=${encodeURIComponent(r.value)}`)
    .join("&");
}

/** The rows behind a body — stored ones, else parsed back out of the text. */
export function formRows(body: RequestBody): KeyValue[] {
  return body.form ?? parseFormRows(body.content);
}

/**
 * A multipart payload built by hand, because both send paths carry the body as
 * a string: `fetch` only picks the boundary itself when handed a `FormData`, and
 * the server proxy forwards exactly the bytes and headers it is given. Text
 * values only — a row editor has no file to attach.
 */
function multipartBody(rows: KeyValue[], boundary: string): string {
  const parts = rows
    .filter((r) => r.enabled && r.key)
    .map(
      (r) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${r.key.replace(/"/g, "%22")}"\r\n\r\n${r.value}\r\n`,
    );
  return `${parts.join("")}--${boundary}--\r\n`;
}

export interface MaterializedBody {
  /** undefined for `none` — the request carries no body at all. */
  content?: string;
  /** Applied only when the request does not already set Content-Type itself. */
  contentType?: string;
}

/**
 * What actually goes on the wire for the body the editor is showing, with
 * `{{vars}}` resolved by the caller's map. A form body is built from its ROWS,
 * so what the table shows is what is sent — never a stale serialization.
 */
export function materializeBody(body: RequestBody, resolve: (text: string) => string): MaterializedBody {
  if (body.mode === "none") return {};
  if (isFormMode(body.mode)) {
    const rows = formRows(body).map((r) => ({ ...r, key: resolve(r.key), value: resolve(r.value) }));
    if (body.mode === "x-www-form-urlencoded") {
      return { content: serializeFormRows(rows), contentType: "application/x-www-form-urlencoded" };
    }
    const boundary = `----IbrahimFormBoundary${Math.random().toString(36).slice(2, 12)}`;
    return { content: multipartBody(rows, boundary), contentType: `multipart/form-data; boundary=${boundary}` };
  }
  const content = resolve(body.content);
  return body.mode === "json" ? { content, contentType: "application/json" } : { content };
}

/** Add the body's implied Content-Type unless the request already carries one. */
export function withContentType(
  headers: { name: string; value: string; enabled: boolean }[],
  contentType: string | undefined,
): { name: string; value: string; enabled: boolean }[] {
  if (!contentType || headers.some((h) => h.name.toLowerCase() === "content-type")) return headers;
  return [...headers, { name: "Content-Type", value: contentType, enabled: true }];
}
