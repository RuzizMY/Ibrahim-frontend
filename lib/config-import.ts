// Config-file import — turn a file a developer already has into variable rows.
//
// The point is that nobody retypes forty keys: a `.env`, a Spring
// `application.properties`/`.yml`, or a `.NET appsettings.json` already holds
// the configuration, so the UI reads it and fills the form.
//
// Two rules shape everything here:
//
//   · Parsing happens in the BROWSER. The file is never uploaded — the values
//     leave the page only through the same variable/secret endpoints a typed row
//     uses, so importing a file grants no new path for a credential to travel.
//   · A parser that half-understands a file is worse than one that refuses it.
//     Anything this cannot represent as a flat key/value pair (a YAML list, a
//     block scalar, an anchor) is REPORTED as a warning and dropped, never
//     guessed at — a silently mangled DATABASE_URL is a production incident.

export type ConfigFormat = "dotenv" | "properties" | "yaml" | "json";

export interface ParsedEntry {
  /** the environment-variable name this becomes */
  key: string;
  value: string;
  /** what the file called it — `spring.datasource.url` for `SPRING_DATASOURCE_URL` */
  sourceKey: string;
  /** heuristic: this looks like a credential and should default to the vault */
  secret: boolean;
}

export interface ParseResult {
  format: ConfigFormat;
  entries: ParsedEntry[];
  /** what was skipped, and why — shown to the reader, never swallowed */
  warnings: string[];
}

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Spring's relaxed binding, which is also how every 12-factor runtime spells a
 * nested key on the environment: dots and dashes become underscores, the whole
 * thing uppercases. `spring.datasource.url` → `SPRING_DATASOURCE_URL`.
 */
export function toEnvKey(raw: string): string {
  const upper = raw
    .trim()
    .replace(/[.\-/[\]]+/g, "_")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  // a key that starts with a digit is not a legal variable name anywhere
  return /^[0-9]/.test(upper) ? `_${upper}` : upper;
}

/** Names that mean "this is a credential" — the default, still overridable. */
const SECRET_HINTS = [
  "PASSWORD",
  "PASSWD",
  "PWD",
  "SECRET",
  "TOKEN",
  "APIKEY",
  "API_KEY",
  "ACCESS_KEY",
  "PRIVATE_KEY",
  "PRIVATEKEY",
  "CREDENTIAL",
  "CLIENT_SECRET",
  "AUTH",
  "JWT",
  "SIGNING",
  "SALT",
  "CERT",
  "DSN",
  "CONNECTION_STRING",
];

export function looksSecret(key: string, value = ""): boolean {
  const k = key.toUpperCase();
  if (SECRET_HINTS.some((hint) => k.includes(hint))) return true;
  // a URI that carries an inline password is a secret whatever it is called
  return /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(value);
}

/** Extension first (it is the authoritative signal), then the content's shape. */
export function detectFormat(filename: string, text: string): ConfigFormat {
  const name = filename.toLowerCase();
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".yml") || name.endsWith(".yaml")) return "yaml";
  if (name.endsWith(".properties") || name.endsWith(".ini") || name.endsWith(".cfg")) return "properties";
  if (name === ".env" || name.startsWith(".env") || name.endsWith(".env")) return "dotenv";

  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  // `key:` with nothing after it only happens in YAML; `k=v` is dotenv/properties
  if (/^\s*[\w.\-]+:\s*$/m.test(text) && !/^\s*[\w.\-]+\s*=/m.test(text)) return "yaml";
  if (/^\s*export\s+\w+=/m.test(text) || /^\s*[A-Z][A-Z0-9_]*\s*=/m.test(text)) return "dotenv";
  return "properties";
}

// ── .env ─────────────────────────────────────────────────────────────────────

/**
 * dotenv, as the runtimes actually read it: `export` prefixes, `#` comments,
 * single/double quotes (double quotes carry escapes and may span lines), and an
 * unquoted value ending at an inline ` #`.
 */
function parseDotenv(text: string): ParseResult {
  const entries: ParsedEntry[] = [];
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const bare = line.trim();
    if (bare === "" || bare.startsWith("#")) continue;

    line = line.replace(/^\s*export\s+/, "");
    const eq = line.indexOf("=");
    if (eq === -1) {
      warnings.push(`Line ${i + 1}: no "=" — skipped`);
      continue;
    }

    const key = line.slice(0, eq).trim();
    let rest = line.slice(eq + 1).trim();

    if (!ENV_KEY_RE.test(key)) {
      warnings.push(`Line ${i + 1}: "${key}" is not a valid variable name — skipped`);
      continue;
    }

    let value: string;
    const quote = rest[0];
    if (quote === '"' || quote === "'") {
      // a quoted value may run past this line; collect until the closing quote
      let body = rest.slice(1);
      let closed = false;
      const closes = (s: string) => {
        // an escaped quote does not close a double-quoted value
        const re = quote === '"' ? /(^|[^\\])"/ : /'/;
        return re.test(s);
      };
      while (!closed) {
        const idx = findClosing(body, quote);
        if (idx >= 0) {
          body = body.slice(0, idx);
          closed = true;
          break;
        }
        if (i + 1 >= lines.length) break;
        i++;
        body += `\n${lines[i]}`;
        if (!closes(body)) continue;
      }
      if (!closed) {
        warnings.push(`Line ${i + 1}: unterminated quote — skipped`);
        continue;
      }
      value = quote === '"' ? unescapeDoubleQuoted(body) : body;
    } else {
      const hash = rest.search(/\s#/);
      if (hash >= 0) rest = rest.slice(0, hash);
      value = rest.trim();
    }

    entries.push({ key, value, sourceKey: key, secret: looksSecret(key, value) });
  }

  return { format: "dotenv", entries, warnings };
}

/** Index of the closing quote, honouring `\"` inside a double-quoted value. */
function findClosing(body: string, quote: string): number {
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== quote) continue;
    if (quote === '"' && i > 0 && body[i - 1] === "\\") continue;
    return i;
  }
  return -1;
}

function unescapeDoubleQuoted(s: string): string {
  return s
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

// ── application.properties (java.util.Properties) ────────────────────────────

/**
 * `.properties` as the JDK reads it: `#`/`!` comments, `=`, `:` or whitespace as
 * the separator, a trailing backslash continuing the logical line, and `\uXXXX`
 * plus `\:`/`\=`/`\n` escapes in the value.
 */
function parseProperties(text: string): ParseResult {
  const entries: ParsedEntry[] = [];
  const warnings: string[] = [];
  const raw = text.split(/\r?\n/);

  // fold continuation lines first, so the separator scan below sees whole records
  const logical: { text: string; line: number }[] = [];
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i]!;
    const bare = line.trimStart();
    if (bare === "" || bare.startsWith("#") || bare.startsWith("!")) continue;
    const startLine = i + 1;
    while (endsWithOddBackslash(line) && i + 1 < raw.length) {
      line = line.replace(/\\$/, "") + raw[++i]!.trimStart();
    }
    logical.push({ text: line, line: startLine });
  }

  for (const record of logical) {
    const sep = findPropertySeparator(record.text);
    if (sep.index === -1) {
      warnings.push(`Line ${record.line}: no key/value separator — skipped`);
      continue;
    }
    const sourceKey = unescapeProperty(record.text.slice(0, sep.index).trim());
    const value = unescapeProperty(record.text.slice(sep.index + sep.length).trim());
    if (!sourceKey) {
      warnings.push(`Line ${record.line}: empty key — skipped`);
      continue;
    }
    const key = toEnvKey(sourceKey);
    entries.push({ key, value, sourceKey, secret: looksSecret(`${sourceKey} ${key}`, value) });
  }

  return { format: "properties", entries, warnings };
}

function endsWithOddBackslash(s: string): boolean {
  const m = s.match(/\\+$/);
  return !!m && m[0].length % 2 === 1;
}

/** First unescaped `=`/`:`, or the first run of whitespace if neither appears. */
function findPropertySeparator(s: string): { index: number; length: number } {
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "=" || c === ":") return { index: i, length: 1 };
  }
  const ws = s.trimStart().search(/\s/);
  if (ws === -1) return { index: -1, length: 0 };
  const offset = s.length - s.trimStart().length;
  return { index: offset + ws, length: 1 };
}

function unescapeProperty(s: string): string {
  return s
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\([:=#!\\ ])/g, "$1");
}

// ── application.yml (a deliberate subset) ────────────────────────────────────

/**
 * Nested maps of scalars — which is what a Spring `application.yml` is — and
 * nothing else. Lists, block scalars and anchors are named in the warnings and
 * dropped: a config UI that flattens `- ` items into a comma string would be
 * inventing a value the framework never had.
 */
function parseYaml(text: string): ParseResult {
  const entries: ParsedEntry[] = [];
  const warnings: string[] = [];
  const stack: { indent: number; key: string }[] = [];
  const lines = text.split(/\r?\n/);
  let skippingBlock: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const line = rawLine.replace(/\t/g, "  ");
    const bare = line.trim();
    const indent = line.length - line.trimStart().length;

    // inside a block scalar we skipped: swallow everything more indented
    if (skippingBlock !== null) {
      if (bare !== "" && indent <= skippingBlock) skippingBlock = null;
      else continue;
    }

    if (bare === "" || bare.startsWith("#")) continue;
    if (bare === "---") {
      stack.length = 0;
      continue;
    }
    if (bare.startsWith("- ") || bare === "-") {
      const path = stack.map((s) => s.key).join(".");
      warnings.push(`Line ${i + 1}: list under "${path || "root"}" — lists are not variables, skipped`);
      continue;
    }

    const colon = findYamlColon(bare);
    if (colon === -1) {
      warnings.push(`Line ${i + 1}: not a "key: value" pair — skipped`);
      continue;
    }

    const key = stripQuotes(bare.slice(0, colon).trim());
    const rest = stripComment(bare.slice(colon + 1).trim());

    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop();

    if (rest === "") {
      stack.push({ indent, key });
      continue;
    }
    if (rest === "|" || rest === ">" || rest.startsWith("|") || rest.startsWith(">")) {
      warnings.push(`Line ${i + 1}: "${key}" is a block scalar — skipped`);
      skippingBlock = indent;
      continue;
    }
    if (rest.startsWith("&") || rest.startsWith("*")) {
      warnings.push(`Line ${i + 1}: "${key}" uses an anchor/alias — skipped`);
      continue;
    }
    if (rest.startsWith("[") || rest.startsWith("{")) {
      warnings.push(`Line ${i + 1}: "${key}" is an inline collection — skipped`);
      continue;
    }

    const sourceKey = [...stack.map((s) => s.key), key].join(".");
    const value = stripQuotes(rest);
    entries.push({
      key: toEnvKey(sourceKey),
      value,
      sourceKey,
      secret: looksSecret(sourceKey, value),
    });
  }

  return { format: "yaml", entries, warnings };
}

/** The `:` that separates key from value — not one inside a quoted key. */
function findYamlColon(s: string): number {
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === ":" && (i + 1 >= s.length || /\s/.test(s[i + 1]!))) return i;
  }
  return -1;
}

function stripComment(s: string): string {
  if (s.startsWith('"') || s.startsWith("'")) return s;
  const hash = s.search(/\s#/);
  return hash === -1 ? s : s.slice(0, hash).trim();
}

function stripQuotes(s: string): string {
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    const body = s.slice(1, -1);
    return s.startsWith('"') ? unescapeDoubleQuoted(body) : body;
  }
  return s;
}

// ── appsettings.json / config.json ───────────────────────────────────────────

/** Nested objects flatten by path; a scalar array flattens by index, the way
 *  .NET's configuration binder addresses one. */
function parseJson(text: string): ParseResult {
  const warnings: string[] = [];
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (err) {
    return {
      format: "json",
      entries: [],
      warnings: [`Not valid JSON: ${err instanceof Error ? err.message : "parse failed"}`],
    };
  }

  const entries: ParsedEntry[] = [];
  const walk = (node: unknown, path: string[]) => {
    if (node === null) {
      push(path, "");
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, i) => {
        if (item !== null && typeof item === "object") {
          warnings.push(`"${path.join(".")}[${i}]" is an object inside an array — skipped`);
          return;
        }
        walk(item, [...path, String(i)]);
      });
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, [...path, k]);
      return;
    }
    push(path, String(node));
  };
  const push = (path: string[], value: string) => {
    const sourceKey = path.join(".");
    if (!sourceKey) return;
    entries.push({
      key: toEnvKey(sourceKey),
      value,
      sourceKey,
      secret: looksSecret(sourceKey, value),
    });
  };

  walk(root, []);
  return { format: "json", entries, warnings };
}

// ── entry point ──────────────────────────────────────────────────────────────

export function parseConfigText(text: string, format: ConfigFormat): ParseResult {
  switch (format) {
    case "dotenv":
      return parseDotenv(text);
    case "properties":
      return parseProperties(text);
    case "yaml":
      return parseYaml(text);
    case "json":
      return parseJson(text);
  }
}

/**
 * Parse a file by name + contents, then drop duplicate keys — a later
 * definition wins, which is what every one of these formats does at load time.
 */
export function parseConfigFile(filename: string, text: string): ParseResult {
  const format = detectFormat(filename, text);
  const result = parseConfigText(text, format);
  return { ...result, entries: dedupe(result.entries) };
}

function dedupe(entries: ParsedEntry[]): ParsedEntry[] {
  const byKey = new Map<string, ParsedEntry>();
  for (const e of entries) byKey.set(e.key, e);
  return [...byKey.values()];
}

export const CONFIG_FILE_ACCEPT =
  ".env,.env.local,.env.production,.properties,.yml,.yaml,.json,.conf,.cfg,.ini,.txt,text/plain";

export const FORMAT_LABEL: Record<ConfigFormat, string> = {
  dotenv: ".env",
  properties: "Java properties",
  yaml: "YAML",
  json: "JSON",
};
