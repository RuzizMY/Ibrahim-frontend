// docs/ANALYTICS.md R1 + R4 — build the served RUM files from sdk/rum/:
//   public/rum/rum.js          ← sdk/rum/rum.js, minified with the terser Next.js ships
//   public/rum/rum-replay.js   ← sdk/rum/rum-replay.js + @rrweb/record, bundled with rolldown
//   public/rum/player.html     ← sdk/rum/player.js + @rrweb/replay, inlined into one page whose
//                                CSP allows exactly that script (by sha256) and nothing remote
// `--check` exits 1 when a served file is not what its source builds to.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { minify } = require("next/dist/compiled/terser");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export async function buildRumSdk() {
  const src = readFileSync(here("../sdk/rum/rum.js"), "utf8");
  const out = await minify(src, {
    ecma: 5,
    compress: { passes: 2 },
    mangle: true,
    format: { comments: false, preamble: "/*! Ibrahim RUM — source: sdk/rum/rum.js */" },
  });
  return out.code + "\n";
}

async function bundle(entry, banner) {
  const { build } = await import("rolldown");
  const res = await build({
    input: here(entry),
    write: false,
    logLevel: "silent",
    output: { format: "iife", minify: true, postBanner: banner, comments: { legal: false } },
  });
  return res.output[0].code;
}

/** the lazily loaded recorder — rrweb 2.3.1 is MIT; its licence travels in the banner */
export async function buildRumReplay() {
  return bundle(
    "../sdk/rum/rum-replay.js",
    "/*! Ibrahim RUM replay — source: sdk/rum/rum-replay.js · includes rrweb (MIT, github.com/rrweb-io/rrweb) */",
  );
}

/**
 * The player page. `script-src` names the inline bundle's hash and nothing else; the rrweb
 * iframe inherits this policy, so a recorded <script>/onerror has no way to run even if its
 * own sandbox were somehow lifted. `connect-src 'none'`: the player never fetches — the
 * parent page hands it the events.
 */
export async function buildRumPlayer() {
  const js = (await bundle("../sdk/rum/player.js", "/*! Ibrahim replay player · includes rrweb (MIT) */")).replace(
    /<\/script/gi,
    "<\\/script",
  );
  const css = readFileSync(here("../node_modules/@rrweb/replay/dist/style.min.css"), "utf8").replace(/\/\*#.*?\*\//g, "");
  const hash = createHash("sha256").update(js, "utf8").digest("base64");
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "media-src 'none'",
    "connect-src 'none'",
    "frame-src 'self' about:",
    "child-src 'self' about:",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Session replay</title>
<style>${css}
html,body{margin:0;height:100%;background:#0a0a0a;overflow:hidden}
#stage{position:relative;width:100%;height:100%;overflow:hidden}
#stage .replayer-wrapper{position:absolute;transform-origin:0 0}
#stage iframe{border:0;background:#fff;pointer-events:none}
</style></head>
<body><div id="stage"></div><script>${js}</script></body></html>
`;
}

const targets = [
  ["rum.js", buildRumSdk],
  ["rum-replay.js", buildRumReplay],
  ["player.html", buildRumPlayer],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  let stale = false;
  for (const [name, fn] of targets) {
    const code = await fn();
    const target = here(`../public/rum/${name}`);
    if (process.argv.includes("--check")) {
      let served = "";
      try {
        served = readFileSync(target, "utf8");
      } catch {}
      if (served !== code) {
        console.error(`public/rum/${name} is stale — run npm run build:rum`);
        stale = true;
      }
    } else {
      writeFileSync(target, code);
    }
    console.log(`${name} ${code.length} B, ${gzipSync(code).length} B gzipped`);
  }
  if (stale) process.exit(1);
}
