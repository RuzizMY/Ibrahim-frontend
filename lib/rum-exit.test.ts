import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * docs/ANALYTICS.md R1 exit check — "lost-on-exit rate < 2% in a test harness".
 *
 * A real headless Chromium walks RUNS pages. Each page loads the served `public/rum/rum.js`,
 * records 1–30 `Rum.track()` events at random moments, and then LEAVES at a random moment
 * between 30 ms and 1.5 s — mostly long before the SDK's 5 s flush timer, so what arrives
 * arrived through the exit path (visibilitychange / pagehide → sendBeacon). The next page's
 * URL carries how many events the last one recorded; a local collector counts what arrived.
 *
 * Needs a Chromium: RUM_HARNESS_CHROME, or Playwright's cached headless shell. Skipped
 * without one.
 */

const RUNS = Number(process.env.RUM_HARNESS_RUNS ?? 60);
const KEY = `rum_${"h".repeat(32)}`;

function findChrome(): string | null {
  if (process.env.RUM_HARNESS_CHROME) return process.env.RUM_HARNESS_CHROME;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  const linux = join(homedir(), ".cache/ms-playwright");
  for (const root of [cache, linux]) {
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
const sdk = readFileSync(new URL("../public/rum/rum.js", import.meta.url), "utf8");

function pageHtml(i: number): string {
  return `<!doctype html><html><body><p>run ${i}</p>
<script src="/rum.js"></script>
<script>
  Rum.init({ key: "${KEY}", endpoint: location.origin + "/collect", env: "harness" });
  var count = 1 + Math.floor(Math.random() * 30);
  var leaveAt = 30 + Math.floor(Math.random() * 1470);
  var made = 0, gone = false;
  for (var n = 0; n < count; n++) {
    setTimeout(function () { if (gone) return; made++; Rum.track("h${i}", { n: made }); }, Math.floor(Math.random() * leaveAt));
  }
  setTimeout(function () {
    gone = true;
    location.href = "/run?i=${i + 1}&prev=${i}&made=" + made;
  }, leaveAt);
</script></body></html>`;
}

describe.skipIf(!chrome)("rum.js exit harness (real Chromium)", () => {
  it(`loses < 2% of events across ${RUNS} page exits`, async () => {
    const made = new Map<number, number>();
    const got = new Map<number, Set<string>>();
    let finish: () => void;
    const finished = new Promise<void>((r) => (finish = r));

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const u = new URL(req.url ?? "/", "http://x");
      if (u.pathname === "/rum.js") {
        res.writeHead(200, { "content-type": "application/javascript" }).end(sdk);
        return;
      }
      if (u.pathname === "/collect") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          try {
            for (const e of JSON.parse(body).events as Array<{ type: string; name?: string; id: string }>) {
              const m = e.type === "action" && /^h(\d+)$/.exec(e.name ?? "");
              if (!m) continue;
              const run = Number(m[1]);
              if (!got.has(run)) got.set(run, new Set());
              got.get(run)!.add(e.id); // a resent event counts once, as the server's dedup would
            }
          } catch {
            /* a malformed body is a lost batch, which the count shows */
          }
          res.writeHead(202, { "access-control-allow-origin": "*" }).end("{}");
        });
        return;
      }
      if (u.pathname === "/run") {
        const i = Number(u.searchParams.get("i") ?? 0);
        if (u.searchParams.has("prev")) made.set(Number(u.searchParams.get("prev")), Number(u.searchParams.get("made")));
        if (i >= RUNS) {
          res.writeHead(200, { "content-type": "text/html" }).end("<p>done</p>");
          setTimeout(() => finish(), 1000); // let the last beacons land
          return;
        }
        res.writeHead(200, { "content-type": "text/html" }).end(pageHtml(i));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const profile = mkdtempSync(join(tmpdir(), "rum-harness-"));
    const proc = spawn(chrome!, [
      "--headless",
      "--no-first-run",
      "--disable-gpu",
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${port}/run?i=0`,
    ]);
    try {
      await Promise.race([
        finished,
        new Promise((_, reject) => setTimeout(() => reject(new Error("harness timed out")), 240_000)),
      ]);
    } finally {
      proc.kill("SIGKILL");
      server.close();
      rmSync(profile, { recursive: true, force: true });
    }

    let total = 0;
    let arrived = 0;
    for (const [run, n] of made) {
      total += n;
      arrived += Math.min(n, got.get(run)?.size ?? 0);
    }
    const lost = total ? (total - arrived) / total : 1;
    console.log(`rum exit harness: ${made.size} pages, ${arrived}/${total} events arrived, ${(lost * 100).toFixed(2)}% lost`);
    expect(made.size).toBe(RUNS);
    expect(total).toBeGreaterThan(RUNS);
    expect(lost).toBeLessThan(0.02);
  }, 300_000);

  // R3 — the page's own backend trace, named by the server in Server-Timing, reaches the
  // page view in a real browser (serverTiming is exposed to secure contexts; 127.0.0.1 is one)
  it("puts the Server-Timing traceparent of the HTML response on the page view", async () => {
    const tid = "4bf92f3577b34da6a3ce929d0e0e4736";
    type View = { type: string; trace?: { id: string; span_id?: string } };
    const seen: { view: View | null } = { view: null };
    let done: () => void;
    const arrived = new Promise<void>((r) => (done = r));
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const u = new URL(req.url ?? "/", "http://x");
      if (u.pathname === "/rum.js") return void res.writeHead(200, { "content-type": "application/javascript" }).end(sdk);
      if (u.pathname === "/collect") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          try {
            const pv = (JSON.parse(body).events as View[]).find((e) => e.type === "page_view");
            if (pv) {
              seen.view = pv;
              done();
            }
          } catch {
            /* ignore */
          }
          res.writeHead(202, { "access-control-allow-origin": "*" }).end("{}");
        });
        return;
      }
      if (u.pathname === "/page") {
        res
          .writeHead(200, {
            "content-type": "text/html",
            "server-timing": `db;dur=12, traceparent;desc="00-${tid}-00f067aa0ba902b7-01"`,
          })
          .end(`<!doctype html><script src="/rum.js"></script><script>
  Rum.init({ key: "${KEY}", endpoint: location.origin + "/collect", env: "harness" });
  setTimeout(function () { location.href = "/gone"; }, 200);
</script>`);
        return;
      }
      res.writeHead(200, { "content-type": "text/html" }).end("<p>gone</p>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const profile = mkdtempSync(join(tmpdir(), "rum-harness-"));
    const proc = spawn(chrome!, ["--headless", "--no-first-run", "--disable-gpu", `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/page`]);
    try {
      await Promise.race([arrived, new Promise((_, reject) => setTimeout(() => reject(new Error("no page view arrived")), 30_000))]);
    } finally {
      proc.kill("SIGKILL");
      server.close();
      rmSync(profile, { recursive: true, force: true });
    }
    expect(seen.view?.trace).toEqual({ id: tid, span_id: "00f067aa0ba902b7" });
  }, 60_000);
});
