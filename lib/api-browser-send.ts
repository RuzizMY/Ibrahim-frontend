import type { RequestAuth, RequestBody } from "@/lib/api-collections";
// The wide method union: the request tool edits five, but a specification can
// document HEAD and OPTIONS and the catalog's "Try it" sends what it documents.
import type { HttpMethod } from "@/lib/api/types";

/**
 * Sending an API-builder request from the browser instead of through the server.
 *
 * The default path is the server proxy (`POST /api-requests/:id/send`), and that is
 * the one that answers CORS: a server-to-server fetch has no origin, so no policy
 * applies. Nothing here improves on that — a browser fetch is *subject* to CORS.
 *
 * What this path answers is the other half of "like Postman": REACHABILITY. The
 * proxy runs the SSRF guard (`src/lib/ssrf.ts`), which refuses loopback, RFC1918
 * and link-local targets outright — and even with the workspace egress allow-list
 * opening one, the server's `localhost` is the SERVER's machine. An API running on
 * the developer's own laptop is reachable from exactly one place: their browser.
 *
 * The trade-off is therefore stated, not hidden — see `describeSendFailure`, which
 * turns the one opaque `TypeError` a blocked fetch throws into the three things it
 * actually means.
 */

export interface BrowserSendInput {
  method: HttpMethod;
  /** absolute, already `{{var}}`-resolved */
  url: string;
  /** enabled + resolved query parameters, appended in order */
  query: { name: string; value: string }[];
  headers: { name: string; value: string }[];
  /** resolved body text; undefined for GET/HEAD or body mode "none" */
  body?: string;
  bodyMode: RequestBody["mode"];
  /** already `{{var}}`-resolved */
  auth: RequestAuth;
  timeoutMs?: number;
  /**
   * Cookies for the target origin. Off by default: this page holds the platform
   * session, and `include` on a cross-origin request is how a test send turns into
   * an authenticated one nobody meant to make.
   */
  withCredentials?: boolean;
}

/** The proxy's response shape, so `toMockResponse` reads both paths identically. */
export interface BrowserSendResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
  sizeBytes: number;
  /**
   * False when the response came back cross-origin: the browser hands us only the
   * CORS-safelisted headers plus whatever `Access-Control-Expose-Headers` names, so
   * the headers tab is showing a subset and has to say so.
   */
  headersComplete: boolean;
}

/**
 * Which of the browser's refusals this was. The message and hint are for the
 * reader; `kind` is for the UI, which offers a different way forward for each —
 * a CORS refusal is the one the server proxy can actually answer.
 */
export type BrowserBlockKind = "cors" | "unreachable" | "mixed-content" | "timeout" | "unsupported";

export class BrowserSendError extends Error {
  /** what to try, in the user's terms */
  readonly hint: string;
  readonly kind: BrowserBlockKind;
  constructor(message: string, hint: string, kind: BrowserBlockKind = "unsupported") {
    super(message);
    this.name = "BrowserSendError";
    this.hint = hint;
    this.kind = kind;
  }
}

/** base64 of a UTF-8 string — `btoa` alone throws on anything above U+00FF. */
function b64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Mirrors the server's `applyItemAuth` exactly — the same request either way. */
function applyAuth(auth: RequestAuth, url: URL, headers: Headers): void {
  switch (auth.type) {
    case "bearer":
      if (auth.token) headers.set("authorization", `Bearer ${auth.token}`);
      return;
    case "basic":
      headers.set("authorization", `Basic ${b64(`${auth.username ?? ""}:${auth.password ?? ""}`)}`);
      return;
    case "apiKey":
      if (!auth.key) return;
      if (auth.in === "query") url.searchParams.append(auth.key, auth.value ?? "");
      else headers.set(auth.key, auth.value ?? "");
      return;
    case "oauth2":
      if (auth.accessToken) {
        headers.set("authorization", `Bearer ${auth.accessToken}`);
        return;
      }
      if (auth.tokenUrl) {
        // The server fetches a client-credentials token itself; from here that
        // fetch is a second cross-origin request to an IdP that will not have
        // sent us CORS headers, and it would carry the client secret out of the
        // vault path into the page. Refuse rather than half-work.
        throw new BrowserSendError(
          "OAuth 2.0 client credentials cannot be exchanged from the browser",
          "Paste an access token instead, or switch this send back to the server.",
          "unsupported",
        );
      }
      return;
    default:
  }
}

/**
 * The Content-Type the body mode implies, applied only when the request does not
 * already carry one. The server proxy sends exactly the headers it is given and
 * nothing else; `fetch` would otherwise stamp `text/plain` on a JSON body and the
 * same request would behave differently in the two modes for no visible reason.
 */
const IMPLIED_CONTENT_TYPE: Record<RequestBody["mode"], string | null> = {
  none: null,
  json: "application/json",
  // Both form modes arrive with their Content-Type already set by
  // `materializeBody` — multipart cannot be implied at all, since the header has
  // to name the boundary the payload was built with.
  "form-data": null,
  "x-www-form-urlencoded": "application/x-www-form-urlencoded",
  raw: null,
};

const BODYLESS = new Set<HttpMethod>(["GET", "HEAD"]);

export async function sendFromBrowser(input: BrowserSendInput): Promise<BrowserSendResult> {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new BrowserSendError(
      `"${input.url}" is not a valid absolute URL`,
      "Include the scheme — http://localhost:3000/health, not localhost:3000/health.",
      "unsupported",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BrowserSendError(
      `Protocol ${url.protocol.replace(":", "")} is not supported`,
      "Only http and https can be sent from the browser.",
      "unsupported",
    );
  }
  for (const q of input.query) url.searchParams.append(q.name, q.value);

  const headers = new Headers();
  for (const h of input.headers) if (h.name) headers.set(h.name, h.value);
  applyAuth(input.auth, url, headers);

  const hasBody = input.body !== undefined && input.bodyMode !== "none" && !BODYLESS.has(input.method);
  const implied = IMPLIED_CONTENT_TYPE[input.bodyMode];
  if (hasBody && implied && !headers.has("content-type")) headers.set("content-type", implied);

  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), input.timeoutMs ?? 30_000);
  const started = performance.now();
  try {
    const res = await fetch(url.toString(), {
      method: input.method,
      headers,
      body: hasBody ? input.body : undefined,
      signal: abort.signal,
      credentials: input.withCredentials ? "include" : "omit",
      redirect: "follow",
      mode: "cors",
    });
    const text = await res.text();
    const out: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      out[key] = value;
    });
    return {
      status: res.status,
      statusText: res.statusText,
      headers: out,
      body: text,
      elapsedMs: Math.round(performance.now() - started),
      sizeBytes: new Blob([text]).size,
      // "basic" is same-origin — everything else went through the CORS filter
      headersComplete: res.type === "basic",
    };
  } catch (err) {
    throw await describeSendFailure(err, url);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Is anything answering on that address at all?
 *
 * A `no-cors` GET is a simple request: no preflight, and the browser resolves it
 * with an opaque response whenever the server replied — CORS headers or not. So it
 * separates the two failures that otherwise look identical: "nothing is listening
 * on that port" (rejects) from "it answered and the browser threw the answer away"
 * (resolves). Without this the page can only guess, and it guesses wrong half the
 * time — which is the whole reason `Failed to fetch` is so hated.
 */
async function somethingIsListening(url: URL): Promise<boolean> {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 3_000);
  try {
    await fetch(url.toString(), {
      method: "GET",
      mode: "no-cors",
      credentials: "omit",
      redirect: "follow",
      signal: abort.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * A blocked browser fetch throws one indistinguishable `TypeError: Failed to fetch`
 * whether the cause was CORS, mixed content or nothing listening. The browser knows
 * which; it will not tell the page. So we reconstruct the three from what IS
 * knowable — the page's own scheme, the target's scheme, and whether the host is
 * one only this machine can reach — rather than showing the user a message that
 * names none of them.
 */
async function describeSendFailure(err: unknown, url: URL): Promise<Error> {
  if (err instanceof BrowserSendError) return err;
  if (err instanceof DOMException && err.name === "AbortError") {
    return new BrowserSendError("Request timed out", "Raise the timeout, or check the target is running.", "timeout");
  }
  if (!(err instanceof TypeError)) {
    return err instanceof Error ? err : new Error(String(err));
  }

  const origin = typeof window === "undefined" ? "this page" : window.location.origin;
  const pageIsHttps = typeof window !== "undefined" && window.location.protocol === "https:";
  const pageIsLocal = typeof window !== "undefined" && isLocalHost(window.location.hostname);

  // http://localhost and http://127.0.0.1 are "potentially trustworthy" and are NOT
  // mixed content; a private LAN address over http from an https page is.
  if (pageIsHttps && url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    return new BrowserSendError(
      "The browser blocked this request as mixed content",
      `This page is https and the target is http://${url.hostname}. Use https, use http://localhost, or send it from the server.`,
      "mixed-content",
    );
  }

  const listening = await somethingIsListening(url);

  if (!listening) {
    // A public page reaching a private address is also refused BEFORE any of the
    // target's own headers matter (Private Network Access), and that refusal looks
    // exactly like a closed port — so it is named here rather than in the CORS branch.
    const pna =
      !pageIsLocal && isLocalHost(url.hostname)
        ? ` This page is served from ${origin}, a public origin, so Chrome also applies Private Network Access: reaching a private address needs the target to answer the preflight with "Access-Control-Allow-Private-Network: true".`
        : "";
    return new BrowserSendError(
      `Nothing answered on ${url.host}`,
      `Check the port and that the service is running — "curl ${url.origin}" from a terminal on this machine settles it.${pna}`,
      "unreachable",
    );
  }

  return new BrowserSendError(
    `${url.host} answered, but the browser refused to show you the response`,
    `That is CORS: the response carried no "Access-Control-Allow-Origin: ${origin}" (or "*"). Add it to the target. ` +
      `A JSON body or an auth header makes this a preflighted request, so it must also answer OPTIONS with ` +
      `"Access-Control-Allow-Methods" and "Access-Control-Allow-Headers: content-type, authorization". ` +
      `Cookies are not sent, so "Access-Control-Allow-Credentials" is not needed.`,
    "cors",
  );
}

const isLoopbackHost = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname.endsWith(".localhost") ||
  hostname === "::1" ||
  hostname === "[::1]" ||
  /^127\./.test(hostname);

/**
 * Hosts the platform's server cannot reach on the user's behalf: the SSRF guard
 * refuses them, and past the guard the name would resolve on the WRONG machine.
 * Used to offer the browser send before the server one fails.
 */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isLoopbackHost(h)) return true;
  if (h === "0.0.0.0" || h === "::" || h.endsWith(".local") || h === "host.docker.internal") return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m = /^172\.(\d+)\./.exec(h);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (/^f[cd]/.test(h) && h.includes(":")) return true; // fc00::/7 unique-local
  return false;
}

/** The hostname of a URL that may still contain unresolved text; "" when unparseable. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
