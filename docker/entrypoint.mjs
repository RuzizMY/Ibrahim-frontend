// Container entrypoint: point a prebuilt image at THIS install, then start Next.
//
// The image is built with placeholder origins (see Dockerfile). Next has already
// inlined them into client chunks, server chunks and prerendered HTML/RSC payloads, so
// the only place left to set them is the files themselves. This runs once per container
// start, before the server listens.
//
//   IBRAHIM_API_URL   the backend origin the BROWSER calls (required)
//   IBRAHIM_SITE_URL  where this frontend is served (OpenGraph / canonical); optional
//
// The NEXT_PUBLIC_* spellings are accepted too, so one env file works for `next dev`
// and for the container.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const API_PLACEHOLDER = "https://ibrahim-api-url.placeholder.invalid";
const SITE_PLACEHOLDER = "https://ibrahim-site-url.placeholder.invalid";
const SITE_FALLBACK = "http://localhost:3003"; // lib/site-url.ts FALLBACK

function fail(message) {
  console.error(`ibrahim-frontend: ${message}`);
  process.exit(1);
}

/** An http(s) origin, optionally with a path prefix; no trailing slash, no query. */
function origin(name, raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${name} is not a URL: ${JSON.stringify(raw)} (expected e.g. https://api.example.com)`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") fail(`${name} must be http(s)`);
  if (url.search || url.hash || url.username || url.password) {
    fail(`${name} must be an origin (and optional path), without query, fragment or credentials`);
  }
  // The value lands inside JS string literals and HTML; `new URL` has already
  // percent-encoded quotes, angle brackets, backslashes and whitespace.
  return (url.origin + url.pathname).replace(/\/+$/, "");
}

async function* textFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "cache") yield* textFiles(path);
    } else if (/\.(js|mjs|cjs|html|rsc|json|body|meta|txt|xml|webmanifest)$/.test(entry.name)) {
      yield path;
    }
  }
}

async function rewrite(pairs) {
  let changed = 0;
  const files = [join(ROOT, "server.js")];
  for await (const path of textFiles(join(ROOT, ".next"))) files.push(path);
  for (const path of files) {
    const before = await readFile(path, "utf8");
    let after = before;
    for (const [from, to] of pairs) after = after.split(from).join(to);
    if (after !== before) {
      await writeFile(path, after);
      changed += 1;
    }
  }
  return changed;
}

const apiRaw = (process.env.IBRAHIM_API_URL || process.env.NEXT_PUBLIC_IBRAHIM_API_URL || "").trim();
const siteRaw = (process.env.IBRAHIM_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").trim();

const serverJs = await readFile(join(ROOT, "server.js"), "utf8").catch(() =>
  fail("server.js not found — this entrypoint runs from a Next standalone build"),
);
// Probe a client chunk dir rather than trusting server.js alone: a container that was
// stopped and started again has already been rewritten and has nothing left to do.
let hasPlaceholder = serverJs.includes(API_PLACEHOLDER);
if (!hasPlaceholder) {
  for await (const path of textFiles(join(ROOT, ".next"))) {
    const text = await readFile(path, "utf8");
    if (text.includes(API_PLACEHOLDER) || text.includes(SITE_PLACEHOLDER)) {
      hasPlaceholder = true;
      break;
    }
  }
}

if (hasPlaceholder) {
  // Refuse to start rather than serve a UI whose every request goes to a host that
  // cannot exist: that failure shows up as a login page that never answers.
  if (!apiRaw) fail("IBRAHIM_API_URL is required (the backend origin, e.g. https://api.example.com)");
  const api = origin("IBRAHIM_API_URL", apiRaw);
  const site = siteRaw ? new URL(origin("IBRAHIM_SITE_URL", siteRaw)).origin : SITE_FALLBACK;
  if (!siteRaw) console.warn(`ibrahim-frontend: IBRAHIM_SITE_URL not set — link previews will name ${SITE_FALLBACK}`);
  const changed = await rewrite([
    [API_PLACEHOLDER, api],
    [SITE_PLACEHOLDER, site],
  ]);
  console.log(`ibrahim-frontend: API ${api} · site ${site} (${changed} files)`);
} else if (apiRaw) {
  console.log("ibrahim-frontend: origins were baked in at build time — IBRAHIM_API_URL is ignored");
}

await import(pathToFileURL(join(ROOT, "server.js")).href);
