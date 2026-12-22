import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

/**
 * docs/ANALYTICS.md R1 — the browser SDK (`sdk/rum/rum.js` → `public/rum/rum.js`).
 *
 * The served file runs inside a vm context built to look like a page: window, document,
 * history, sessionStorage, sendBeacon, fetch. `localStorage` and `document.cookie` are
 * traps — touching either fails the test (the R1 exit check). The real-browser exit
 * harness is `lib/rum-exit.test.ts`.
 */

const SERVED = new URL("../public/rum/rum.js", import.meta.url);
const code = readFileSync(SERVED, "utf8");
const KEY = `rum_${"k".repeat(32)}`;
const ENDPOINT = "https://ingest.test/api/v1/rum/v1/events";

type Listener = (ev: Record<string, unknown>) => void;
interface Sent {
  via: "beacon" | "fetch";
  url: string;
  body: { session: { id: string }; app: Record<string, unknown>; events: Array<Record<string, any>>; context?: unknown };
  headers?: unknown;
}

function page(
  opts: {
    href?: string;
    fetchStatus?: number;
    slowMs?: number;
    noBeacon?: boolean;
    navigation?: Record<string, unknown>;
    /** what GET /rum/v1/config answers (R4); default replay off */
    replay?: Record<string, unknown> | null;
  } = {},
) {
  const listeners: Record<string, Listener[]> = {};
  const on = (target: string) => (type: string, fn: Listener) => {
    (listeners[`${target}:${type}`] ??= []).push(fn);
  };
  const fire = (target: string, type: string, ev: Record<string, unknown> = {}) =>
    (listeners[`${target}:${type}`] ?? []).forEach((fn) => fn({ type, ...ev }));

  const sent: Sent[] = [];
  const appFetches: Array<{ url: string; init?: any }> = [];
  const timers: Array<() => void> = [];
  const store = new Map<string, string>();
  const forbidden: string[] = [];
  let clock = 0;
  const loc = new URL(opts.href ?? "https://shop.test/products/42?utm_source=mail&email=a@b.co#frag");

  const configs: string[] = [];
  const scripts: string[] = [];
  const CONFIG = ENDPOINT.replace(/\/events$/, "/config");
  const fetchImpl = async (url: string, init?: any) => {
    if (String(url).startsWith(CONFIG)) {
      configs.push(String(url));
      const body = { replay: opts.replay ?? { enabled: false } };
      return { ok: true, status: 200, json: async () => body };
    }
    if (String(url).startsWith(ENDPOINT)) {
      sent.push({ via: "fetch", url: String(url), body: JSON.parse(init.body), headers: init.headers });
      return { status: opts.fetchStatus ?? 202, headers: { get: () => null } };
    }
    appFetches.push({ url: String(url), init });
    clock += opts.slowMs ?? 10;
    return { status: 200 };
  };

  const document: Record<string, unknown> = {
    referrer: "https://www.google.com/",
    visibilityState: "visible",
    currentScript: null,
    addEventListener: on("doc"),
    createElement: (tag: string) => ({ tag, src: "" }),
    head: { appendChild: (el: { tag: string; src: string }) => void scripts.push(el.src) },
  };
  Object.defineProperty(document, "cookie", {
    get: () => (forbidden.push("cookie read"), ""),
    set: () => forbidden.push("cookie write"),
  });

  const win: Record<string, unknown> = {
    document,
    location: loc,
    navigator: {
      webdriver: false,
      sendBeacon: opts.noBeacon
        ? undefined
        : (url: string, body: string) => (sent.push({ via: "beacon", url, body: JSON.parse(body) }), true),
    },
    history: {
      pushState(_s: unknown, _t: unknown, u: string) {
        loc.href = new URL(u, loc.href).href;
      },
      replaceState(_s: unknown, _t: unknown, u: string) {
        loc.href = new URL(u, loc.href).href;
      },
    },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    fetch: fetchImpl,
    crypto: webcrypto,
    performance: {
      now: () => clock,
      getEntriesByType: (t: string) => (t === "navigation" && opts.navigation ? [opts.navigation] : []),
    },
    console,
    URL,
    URLSearchParams,
    Headers,
    Request,
    setTimeout: (fn: () => void) => (timers.push(fn), timers.length),
    clearTimeout: () => {},
    addEventListener: on("win"),
  };
  Object.defineProperty(win, "localStorage", { get: () => (forbidden.push("localStorage"), undefined) });
  win.window = win;

  const ctx = vm.createContext(win);
  vm.runInContext(code, ctx);
  const Rum = (win as any).Rum;
  const events = () => sent.flatMap((s) => s.body.events);
  const exit = () => {
    (document as any).visibilityState = "hidden";
    fire("doc", "visibilitychange");
    fire("win", "pagehide", { persisted: false });
  };
  const runTimers = () => timers.splice(0).forEach((t) => t());
  return {
    Rum,
    win,
    fire,
    sent,
    events,
    exit,
    store,
    forbidden,
    appFetches,
    configs,
    scripts,
    runTimers,
    advance: (ms: number) => (clock += ms),
  };
}

const init = (p: ReturnType<typeof page>, extra: Record<string, unknown> = {}) =>
  p.Rum.init({ key: KEY, endpoint: ENDPOINT, env: "production", version: "1.2.3", ...extra });

describe("served file", () => {
  it("is what the source builds to, within 6 KB gzipped, and names no persistent storage", async () => {
    const { buildRumSdk } = await import("../scripts/build-rum-sdk.mjs");
    expect(await buildRumSdk()).toBe(code);
    expect(gzipSync(code).length).toBeLessThanOrEqual(6 * 1024);
    expect(code).not.toMatch(/localStorage|cookie|indexedDB/);
  });
});

describe("Rum SDK", () => {
  let p: ReturnType<typeof page>;
  beforeEach(() => {
    p = page();
  });

  it("sends a scrubbed page view and its view_end through sendBeacon on exit, and nothing persistent", () => {
    init(p);
    p.exit();
    // the hide flushes the page view, the pagehide the view_end — both as beacons
    expect(p.sent.map((s) => s.via)).toEqual(["beacon", "beacon"]);
    const [s] = p.sent;
    expect(s!.url).toBe(`${ENDPOINT}?key=${KEY}`);
    expect(s!.body.app).toEqual({ env: "production", version: "1.2.3" });
    const [view, end] = p.events();
    expect(view!.type).toBe("page_view");
    expect(view!.page).toEqual({ url: "https://shop.test/products/42?utm_source=mail", referrer: "https://www.google.com/" });
    expect(view!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(end!.type).toBe("view_end");
    expect(typeof end!.view.duration_ms).toBe("number");
    expect(JSON.stringify(p.sent)).not.toContain("a@b.co");
    expect(p.forbidden).toEqual([]);
    expect([...p.store.keys()]).toEqual(["_ibr_rum"]);
  });

  it("turns SPA navigations into view_end + page_view, ignoring a hash or a filtered query change", () => {
    init(p);
    (p.win.history as any).pushState(null, "", "/products/42?utm_source=mail&email=x@y.z#other");
    (p.win.history as any).pushState(null, "", "/cart");
    p.fire("win", "popstate");
    p.exit();
    const types = p.events().map((e) => `${e.type} ${e.page?.url ?? ""}`);
    expect(types).toEqual([
      "page_view https://shop.test/products/42?utm_source=mail",
      "view_end https://shop.test/products/42?utm_source=mail",
      "page_view https://shop.test/cart",
      "view_end https://shop.test/cart",
    ]);
  });

  it("captures errors and rejections, track() and named clicks, and identify() on later events", () => {
    init(p);
    p.fire("win", "error", { error: Object.assign(new Error("boom"), { name: "TypeError" }), message: "boom" });
    p.fire("win", "unhandledrejection", { reason: "nope" });
    p.Rum.track("checkout_submit", { items: 3 });
    p.fire("doc", "click", {
      target: { closest: () => ({ getAttribute: () => "buy-now" }) },
    });
    p.Rum.identify("user-7");
    p.Rum.track("after");
    p.exit();
    const ev = p.events();
    const err = ev.find((e) => e.type === "error" && e.error.source === "error")!;
    expect(err.error).toMatchObject({ message: "boom", type: "TypeError", source: "error" });
    expect(err.error.stack).toContain("boom");
    expect(ev.find((e) => e.error?.source === "unhandledrejection")!.error.message).toBe("nope");
    expect(ev.find((e) => e.name === "checkout_submit")).toMatchObject({ type: "action", props: { items: 3 } });
    expect(ev.find((e) => e.name === "buy-now")!.action).toEqual({ target: '[data-rum-name="buy-now"]' });
    expect(ev.find((e) => e.type === "identify")!.user).toEqual({ id: "user-7" });
    expect(ev.find((e) => e.name === "after")!.user).toEqual({ id: "user-7" });
    expect(ev.find((e) => e.name === "checkout_submit")!.user).toBeUndefined();
    expect(p.Rum.getSessionId()).toBe(p.sent[0]!.body.session.id);
  });

  it("injects traceparent only for traceOrigins, and reports slow requests with the trace id", async () => {
    p = page({ slowMs: 1500 });
    init(p, { traceOrigins: ["https://api.shop.test"] });
    await (p.win.fetch as any)("https://api.shop.test/orders?token=secret", { method: "post" });
    await (p.win.fetch as any)("https://cdn.other.test/x.json");
    const [api, other] = p.appFetches;
    const tp = (api!.init.headers as Headers).get("traceparent")!;
    expect(tp).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(other!.init).toBeUndefined();
    p.exit();
    const res = p.events().filter((e) => e.type === "resource");
    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({
      resource: { url: "https://api.shop.test/orders", method: "POST", status: 200, kind: "fetch" },
      trace: { id: tp.split("-")[1], span_id: tp.split("-")[2] },
    });
    expect(res[1]!.trace).toBeUndefined();
  });

  it("stamps the HTML response's Server-Timing traceparent on the first page view only (R3)", () => {
    const tid = "4bf92f3577b34da6a3ce929d0e0e4736";
    p = page({
      navigation: {
        serverTiming: [
          { name: "db", description: "" },
          { name: "traceparent", description: `00-${tid}-00f067aa0ba902b7-01` },
        ],
      },
    });
    init(p);
    (p.win.history as any).pushState(null, "", "/cart");
    p.exit();
    const views = p.events().filter((e) => e.type === "page_view");
    expect(views[0]!.trace).toEqual({ id: tid, span_id: "00f067aa0ba902b7" });
    expect(views[1]!.trace).toBeUndefined(); // an SPA view was not served by that response
  });

  it("ignores a malformed or all-zero Server-Timing traceparent", () => {
    p = page({
      navigation: {
        serverTiming: [{ name: "traceparent", description: `00-${"0".repeat(32)}-${"1".repeat(16)}-01` }],
      },
    });
    init(p);
    p.exit();
    expect(p.events().find((e) => e.type === "page_view")!.trace).toBeUndefined();
  });

  it("does not report fast, successful requests", async () => {
    init(p);
    await (p.win.fetch as any)("https://api.shop.test/fast");
    p.exit();
    expect(p.events().some((e) => e.type === "resource")).toBe(false);
  });

  it("flushes by timer with fetch, and stops for good after a 403 (origin refused / key revoked)", async () => {
    p = page({ fetchStatus: 403 });
    init(p);
    p.runTimers();
    await new Promise((r) => setTimeout(r, 0));
    expect(p.sent.map((s) => s.via)).toEqual(["fetch"]);
    p.Rum.track("later");
    p.exit();
    expect(p.sent).toHaveLength(1);
  });

  it("keeps a failed batch and sends it again later", async () => {
    p = page({ fetchStatus: 503 });
    init(p);
    p.runTimers();
    await new Promise((r) => setTimeout(r, 0));
    p.exit();
    const views = p.events().filter((e) => e.type === "page_view");
    expect(views).toHaveLength(2); // the 503'd attempt and the beacon that carried it again
    expect(views[0]!.id).toBe(views[1]!.id); // same id — the server dedups
  });

  it("falls back to fetch keepalive without sendBeacon", () => {
    p = page({ noBeacon: true });
    init(p);
    p.exit();
    expect(p.sent.length).toBeGreaterThan(0);
    expect(p.sent.every((s) => s.via === "fetch")).toBe(true);
    expect(p.events().map((e) => e.type)).toEqual(["page_view", "view_end"]);
  });

  it("installs nothing for a session sampled out, and keeps that decision for the session", () => {
    init(p, { sampleRate: 0 });
    p.Rum.track("x");
    p.exit();
    expect(p.sent).toEqual([]);
    expect(JSON.parse(p.store.get("_ibr_rum")!).on).toBe(false);
    // nothing is recorded, so there is no session for a support report to link to
    expect(p.Rum.getSessionId()).toBeNull();
  });

  it("rotates the session after 30 minutes idle, carrying identify()", () => {
    init(p);
    p.Rum.identify("u1");
    const first = p.Rum.getSessionId();
    const s = JSON.parse(p.store.get("_ibr_rum")!);
    s.last -= 31 * 60_000;
    p.store.set("_ibr_rum", JSON.stringify(s));
    // a new page in the same tab reads the stored session
    const q = page();
    q.store.set("_ibr_rum", JSON.stringify(s));
    init(q);
    expect(q.Rum.getSessionId()).not.toBe(first);
    q.Rum.track("t");
    q.exit();
    expect(q.events().find((e) => e.name === "t")!.user).toEqual({ id: "u1" });
  });

  it("keeps the session across a reload within 30 minutes", () => {
    init(p);
    const id = p.Rum.getSessionId();
    const q = page();
    q.store.set("_ibr_rum", p.store.get("_ibr_rum")!);
    init(q);
    expect(q.Rum.getSessionId()).toBe(id);
  });

  it("refuses to start without a key or endpoint", () => {
    p.Rum.init({ key: KEY });
    p.Rum.track("x");
    expect(p.Rum.getSessionId()).toBeNull();
  });
});

describe("replay bootstrap (R4)", () => {
  const flushAsync = () => new Promise((r) => setTimeout(r, 0));
  const ON = { enabled: true, sampleRate: 1, onErrorSampleRate: 0, allowUnmask: false, maxDurationMs: 1_800_000, maxBytes: 20_971_520 };

  it("asks the server once per session, and with replay off never loads the recorder", async () => {
    const p = page();
    init(p, { replayScript: "https://cdn.test/rum-replay.js" });
    await flushAsync();
    expect(p.configs).toEqual([`https://ingest.test/api/v1/rum/v1/config?key=${KEY}`]);
    expect(p.scripts).toEqual([]);
    expect(JSON.parse(p.store.get("_ibr_rum")!).r.m).toBe("x");
  });

  it("loads the recorder from beside rum.js when the session is drawn into the sample", async () => {
    const p = page({ replay: ON });
    init(p, { replayScript: "https://cdn.test/rum-replay.js" });
    await flushAsync();
    expect(p.scripts).toEqual(["https://cdn.test/rum-replay.js"]);
    const handle = (p.Rum as any)._rp;
    expect(handle.mode).toBe("f");
    expect(handle.root).toBe("https://ingest.test/api/v1/rum/v1");
    expect(handle.conf).toEqual({ allowUnmask: false, maxDurationMs: 1_800_000, maxBytes: 20_971_520 });
    // batches say so once a segment is stored
    handle.active();
    p.exit();
    expect(p.sent.at(-1)!.body.session).toEqual(expect.objectContaining({ replay: true }));
  });

  it("never loads it for a page that opted out, or for a session sampled out of replay", async () => {
    const off = page({ replay: ON });
    init(off, { replay: false, replayScript: "https://cdn.test/rum-replay.js" });
    await flushAsync();
    expect(off.configs).toEqual([]);
    expect(off.scripts).toEqual([]);

    const unsampled = page({ replay: { ...ON, sampleRate: 0, onErrorSampleRate: 0 } });
    init(unsampled, { replayScript: "https://cdn.test/rum-replay.js" });
    await flushAsync();
    expect(unsampled.scripts).toEqual([]);
  });

  it("buffer mode hands every error to the recorder", async () => {
    const p = page({ replay: { ...ON, sampleRate: 0, onErrorSampleRate: 1 } });
    init(p, { replayScript: "https://cdn.test/rum-replay.js" });
    await flushAsync();
    const handle = (p.Rum as any)._rp;
    expect(handle.mode).toBe("b");
    let calls = 0;
    handle.onError = () => calls++;
    p.Rum.error(new Error("boom"));
    expect(calls).toBe(1);
  });
});
