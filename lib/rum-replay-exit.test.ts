import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

/**
 * docs/ANALYTICS.md R4 exit check, in a real headless Chromium:
 *   1. a fixture page with text, inputs and a card form is recorded with nothing readable,
 *      except the region the app unmasked (and never a password inside it);
 *   2. with replay off, the recorder is never fetched and no replay byte is sent;
 *   3. a recording carrying a `<script>`, `onerror=`/`onload=` handlers and a srcdoc iframe
 *      renders in `public/rum/player.html` and none of it runs.
 *
 * The page talks to a local stand-in for the ingest (`/api/rum/v1/{config,events,replay}`).
 * Needs a Chromium: RUM_HARNESS_CHROME, or Playwright's cached headless shell.
 */

const KEY = `rum_${"r".repeat(32)}`;
const PUB = (f: string) => readFileSync(new URL(`../public/rum/${f}`, import.meta.url));

function findChrome(): string | null {
  if (process.env.RUM_HARNESS_CHROME) return process.env.RUM_HARNESS_CHROME;
  for (const root of [join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")]) {
    if (!existsSync(root)) continue;
    for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const sub of ["chrome-mac/headless_shell", "chrome-mac-arm64/headless_shell", "chrome-linux/headless_shell"]) {
        const p = join(root, dir, sub);
        if (existsSync(p)) return p;
      }
    }
  }
  return null;
}
const chrome = findChrome();

const SECRETS = ["Alice Wonderland", "alice@example.com", "4111111111111111", "4111 1111 1111 1111", "123", "hunter2", "Late Bob", "Mrs Secret Title", "s3cr3t-token"];

const FIXTURE = (replayOn: boolean) => `<!doctype html><html><head><title>Checkout</title></head><body>
<h1 data-rum-unmask>Public headline</h1>
<p title="Mrs Secret Title">Hello Alice Wonderland, your email is alice@example.com</p>
<a href="/reset?token=s3cr3t-token">reset</a>
<form id="card">
  <input id="name" autocomplete="cc-name">
  <input id="num" autocomplete="cc-number" inputmode="numeric">
  <input id="cvc" autocomplete="cc-csc">
  <div data-rum-unmask><input id="pw" type="password"><input id="note" value=""></div>
</form>
<script src="/rum/rum.js"></script>
<script>
  Rum.init({ key: "${KEY}", endpoint: location.origin + "/api/rum/v1/events", env: "harness"${replayOn ? "" : ""} });
  function type(id, v) { var el = document.getElementById(id); el.focus(); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }
  setTimeout(function () {
    type("name", "Alice Wonderland"); type("num", "4111 1111 1111 1111"); type("cvc", "123");
    type("pw", "hunter2"); type("note", "visible note");
    var p = document.createElement("p"); p.textContent = "Late Bob"; document.body.appendChild(p);
  }, 600);
  setTimeout(function () { location.href = "/done"; }, 1800);
</script></body></html>`;

/** a hostile recording: everything in it would run if the player let it */
function hostileEvents(): unknown[] {
  const t = Date.now();
  let id = 1;
  const el = (tagName: string, attributes: Record<string, string>, childNodes: unknown[] = []) => ({ type: 2, tagName, attributes, childNodes, id: ++id });
  const text = (textContent: string) => ({ type: 3, textContent, id: ++id });
  const body = el("body", {}, [
    el("p", {}, [text("rendered marker")]),
    el("img", { src: "x", onerror: "top.postMessage('pwned:onerror','*');top.document.title='pwned'" }),
    el("script", {}, [text("top.postMessage('pwned:script','*');top.document.title='pwned'")]),
    el("svg", { onload: "top.postMessage('pwned:svg','*')" }),
    el("iframe", { srcdoc: "<script>top.postMessage('pwned:srcdoc','*')</script>" }),
    el("a", { href: "javascript:top.postMessage('pwned:href','*')" }, [text("link")]),
  ]);
  const doc = { type: 0, id: 1, childNodes: [{ type: 1, name: "html", publicId: "", systemId: "", id: ++id }, el("html", {}, [el("head", {}), body])] };
  return [
    { type: 4, timestamp: t, data: { href: "https://victim.test/", width: 800, height: 600 } },
    { type: 2, timestamp: t + 1, data: { node: doc, initialOffset: { left: 0, top: 0 } } },
    {
      type: 3,
      timestamp: t + 300,
      data: {
        source: 0,
        texts: [],
        attributes: [],
        removes: [],
        adds: [{ parentId: (body as { id: number }).id, nextId: null, node: { type: 2, tagName: "img", attributes: { src: "y", onerror: "top.postMessage('pwned:late','*')" }, childNodes: [], id: 9000 } }],
      },
    },
    { type: 3, timestamp: t + 1500, data: { source: 1, positions: [{ x: 1, y: 1, id: 1, timeOffset: 0 }] } },
  ];
}

const PLAYER_HOST = `<!doctype html><html><head><title>host</title></head><body>
<iframe id="pl" src="/rum/player.html" style="width:800px;height:600px"></iframe>
<script>
  var seen = [], meta = null, frame = document.getElementById("pl");
  addEventListener("message", function (ev) {
    var d = ev.data;
    if (typeof d === "string") seen.push(d);
    else if (d && d.type === "ready") frame.contentWindow.postMessage({ type: "load", events: EVENTS }, location.origin);
    else if (d && d.type === "meta") { meta = d; frame.contentWindow.postMessage({ type: "play" }, location.origin); }
  });
  setTimeout(function () {
    var rendered = false, tags = [];
    try {
      var inner = frame.contentDocument.querySelector("#stage iframe");
      var b = inner && inner.contentDocument && inner.contentDocument.body;
      rendered = !!b && b.textContent.indexOf("rendered marker") >= 0;
      tags = b ? Array.prototype.map.call(b.children, function (c) { return c.tagName.toLowerCase(); }) : [];
    } catch (e) { tags = ["error:" + e.message]; }
    fetch("/result", { method: "POST", body: JSON.stringify({ seen: seen, title: document.title, meta: !!meta, rendered: rendered, tags: tags }) });
  }, 3000);
</script></body></html>`;

interface Run {
  config: unknown;
  replays: Array<{ query: URLSearchParams; text: string }>;
  fetched: string[];
  result?: Record<string, unknown>;
}

async function drive(start: string, run: Run, routes: (u: URL, res: ServerResponse) => boolean): Promise<void> {
  let finish: () => void;
  const finished = new Promise<void>((r) => (finish = r));
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url ?? "/", "http://x");
    run.fetched.push(u.pathname);
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      if (u.pathname.startsWith("/rum/")) {
        const f = u.pathname.slice(5);
        const type = f.endsWith(".html") ? "text/html" : "application/javascript";
        try {
          res.writeHead(200, { "content-type": type }).end(PUB(f));
        } catch {
          res.writeHead(404).end();
        }
        return;
      }
      if (u.pathname === "/api/rum/v1/config") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(run.config));
        return;
      }
      if (u.pathname === "/api/rum/v1/events") {
        res.writeHead(202).end("{}");
        return;
      }
      if (u.pathname === "/api/rum/v1/replay") {
        const text = u.searchParams.get("enc") === "gzip" ? gunzipSync(body).toString("utf8") : body.toString("utf8");
        run.replays.push({ query: u.searchParams, text });
        res.writeHead(201).end("{}");
        return;
      }
      if (u.pathname === "/result") {
        run.result = JSON.parse(body.toString("utf8"));
        res.writeHead(200).end();
        setTimeout(() => finish(), 200);
        return;
      }
      if (u.pathname === "/done") {
        res.writeHead(200, { "content-type": "text/html" }).end("<p>done</p>");
        setTimeout(() => finish(), 1500); // the last beacons land
        return;
      }
      if (!routes(u, res)) res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const profile = mkdtempSync(join(tmpdir(), "rum-replay-"));
  const proc = spawn(chrome!, ["--headless", "--no-first-run", "--disable-gpu", `--user-data-dir=${profile}`, `http://127.0.0.1:${port}${start}`]);
  try {
    await Promise.race([finished, new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), 30_000))]);
  } finally {
    proc.kill("SIGKILL");
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

const ON = { replay: { enabled: true, sampleRate: 1, onErrorSampleRate: 0, allowUnmask: true, maxDurationMs: 1_800_000, maxBytes: 20_971_520 } };

describe.skipIf(!chrome)("session replay (real Chromium)", () => {
  it("records a fixture page with text, inputs and a card form and nothing readable unless unmasked", async () => {
    const run: Run = { config: ON, replays: [], fetched: [] };
    await drive("/fixture", run, (u, res) => {
      if (u.pathname !== "/fixture") return false;
      res.writeHead(200, { "content-type": "text/html" }).end(FIXTURE(true));
      return true;
    });
    expect(run.fetched).toContain("/rum/rum-replay.js");
    expect(run.replays.length).toBeGreaterThan(0);
    const all = run.replays.map((r) => r.text).join("\n");
    const events = run.replays.flatMap((r) => JSON.parse(r.text) as Array<{ type: number }>);
    expect(events.some((e) => e.type === 2)).toBe(true); // a full snapshot, so it can replay
    for (const s of SECRETS) expect(all, `"${s}" leaked into a segment`).not.toContain(s);
    // the unmasked region replays as written — the switch works, and is the only way in
    expect(all).toContain("Public headline");
    expect(all).toContain("visible note");
    expect(all).toContain("/reset"); // the link keeps its path, not its token
    expect(run.replays.every((r) => r.query.get("session") && r.query.get("seq") !== null)).toBe(true);
  }, 60_000);

  it("with replay off, never fetches the recorder and sends no replay byte", async () => {
    const run: Run = { config: { replay: { enabled: false } }, replays: [], fetched: [] };
    await drive("/fixture", run, (u, res) => {
      if (u.pathname !== "/fixture") return false;
      res.writeHead(200, { "content-type": "text/html" }).end(FIXTURE(false));
      return true;
    });
    expect(run.fetched).toContain("/api/rum/v1/config");
    expect(run.fetched).not.toContain("/rum/rum-replay.js");
    expect(run.fetched).not.toContain("/api/rum/v1/replay");
    expect(run.replays).toEqual([]);
  }, 60_000);

  it("renders a hostile recording in the player and runs none of its scripts or handlers", async () => {
    const run: Run = { config: ON, replays: [], fetched: [] };
    await drive("/host", run, (u, res) => {
      if (u.pathname !== "/host") return false;
      res.writeHead(200, { "content-type": "text/html" }).end(PLAYER_HOST.replace("EVENTS", JSON.stringify(hostileEvents()).replace(/</g, "\\u003c")));
      return true;
    });
    const r = run.result!;
    expect(r).toBeDefined();
    expect(r.meta).toBe(true);
    expect(r.rendered).toBe(true); // it DID rebuild the page — so nothing ran because nothing may
    expect(r.seen).toEqual([]);
    expect(r.title).toBe("host");
    // the player fetched nothing from inside the recording (the images were "x" and "y")
    expect(run.fetched.filter((p) => p === "/x" || p === "/y" || p.includes("pwned"))).toEqual([]);
  }, 60_000);
});
