"use client";

// `/docs` — one page, every topic a new user needs, jump links on the left.
// Content is static on purpose: this is product documentation, not data.
// Screenshots are placeholders (<DocImage file=…>) until real ones land in `public/docs/`.

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader, Pill, StatusPill } from "@/components/ops";
import { cn } from "@/lib/utils";
import { API_BASE } from "@/lib/api/config";
import {
  Callout,
  CodeBlock,
  CodeTabs,
  DefList,
  DocImage,
  DocSection,
  DocSubheading,
  Kbd,
  Step,
  Steps,
  type CodeTab,
} from "@/components/docs/DocPrimitives";
import { IBRAHIMCTL_INSTALL_SH, ZERO_TO_RUNNING_TOC, ZeroToRunning } from "@/components/docs/ZeroToRunning";

type TocItem = { id: string; title: string };
type TocGroup = { group: string; items: TocItem[] };

const TOC: TocGroup[] = [
  {
    group: "Start here",
    items: [
      { id: "introduction", title: "Introduction" },
      { id: "getting-started", title: "Getting started" },
      { id: "self-host", title: "Self-host on Kubernetes" },
      { id: "first-steps", title: "Your first 15 minutes" },
      { id: "core-concepts", title: "Core concepts" },
      { id: "navigating", title: "Finding your way around" },
    ],
  },
  {
    group: "Zero to running",
    items: ZERO_TO_RUNNING_TOC,
  },
  {
    group: "Set up",
    items: [
      { id: "workspace", title: "Workspace, members & roles" },
      { id: "install-agent", title: "Install a Fleet Agent" },
    ],
  },
  {
    group: "Data",
    items: [
      { id: "connections", title: "Data sources" },
      { id: "query-consoles", title: "Query consoles" },
    ],
  },
  {
    group: "Ship",
    items: [
      { id: "deploy-targets", title: "Deploy targets" },
      { id: "deploy-app", title: "Deploy an application" },
      { id: "pipelines", title: "Pipelines & builds" },
      { id: "build-hosts", title: "Build hosts & parallel builds" },
      { id: "releases", title: "Releases, promotion & rollback" },
      { id: "domains-scaling", title: "Domains, env vars & scaling" },
      { id: "performance", title: "Load testing" },
    ],
  },
  {
    group: "Observe",
    items: [
      { id: "logs-traces", title: "Logs, traces & events" },
      { id: "services", title: "Service monitoring" },
      { id: "real-users", title: "Real users (RUM)" },
      { id: "session-replay", title: "Session replay" },
      { id: "alerts", title: "Alerts & incidents" },
      { id: "alerts-delivery", title: "Alerts for CI/CD & apps" },
      { id: "auto-fix", title: "Auto-Fix" },
    ],
  },
  {
    group: "Automate",
    items: [
      { id: "workflows", title: "Workflows" },
      { id: "state-machines", title: "State machines" },
    ],
  },
  {
    group: "Analyze",
    items: [
      { id: "datasets", title: "Datasets" },
      { id: "visualizations", title: "Visualizations" },
      { id: "dashboards", title: "Dashboards" },
      { id: "sharing", title: "Sharing, embedding & access" },
    ],
  },
  {
    group: "Machine learning",
    items: [
      { id: "models", title: "Model Registry" },
      { id: "feature-store", title: "Feature extraction & store" },
      { id: "experiments-training", title: "Experiments & training" },
    ],
  },
  {
    group: "Infrastructure",
    items: [
      { id: "fleet", title: "Servers" },
      { id: "kubernetes", title: "Kubernetes" },
      { id: "cloud-cost", title: "Cloud & cost" },
      { id: "cloudflare", title: "Cloudflare" },
    ],
  },
  {
    group: "APIs",
    items: [
      { id: "api-catalog", title: "API Catalog" },
      { id: "api-client", title: "API Client" },
      { id: "api-runner", title: "Environments & runner" },
      { id: "mock-servers", title: "Mock servers & SQL endpoints" },
    ],
  },
  {
    group: "More tools",
    items: [
      { id: "assistant", title: "AI assistant" },
      { id: "mcp-connections", title: "Connect agents with MCP" },
    ],
  },
  {
    group: "Support desk",
    items: [
      { id: "support", title: "Overview & SLAs" },
      { id: "support-widget", title: "Embed the website widget" },
      { id: "support-channels", title: "Channels" },
      { id: "support-cases", title: "Replies, notes & commits" },
      { id: "support-trackers", title: "Trackers — Jira, Notion, ClickUp" },
      { id: "support-ai", title: "AI triage & correlation" },
      { id: "support-answers", title: "Answering questions" },
      { id: "support-automation", title: "Automate with workflows" },
      { id: "support-portal", title: "Customer portal & settings" },
    ],
  },
  {
    group: "Reference",
    items: [
      { id: "security", title: "Security essentials" },
      { id: "troubleshooting", title: "Troubleshooting" },
      { id: "faq", title: "FAQ" },
      { id: "glossary", title: "Glossary" },
    ],
  },
];

// Where the ibrahimctl release lives (defined beside the tutorial that also uses it).
const INSTALL_SH = IBRAHIMCTL_INSTALL_SH;

const ALL_IDS = TOC.flatMap((g) => g.items.map((i) => i.id));

// Per-framework OpenTelemetry setup, rendered for one of two destinations: straight to
// this deployment's OTLP endpoint (a write-only ingest token lives in the app), or to the
// Fleet Agent on the same host (127.0.0.1:4318 HTTP, :4317 gRPC — no token in the app).
//
// The direct endpoint is built from NEXT_PUBLIC_IBRAHIM_API_URL, so the page shows the host
// it was built for instead of a placeholder. It equals `GET /telemetry/ingest` → `otlpEndpoint`
// whenever ingest shares the API host (TELEMETRY_INGEST_URL unset); a split ingest host is only
// knowable signed in, which is why Add data → Direct OTLP reads it from the API instead.
// SDKs append `/v1/<signal>` themselves, so this stops at `/otlp`.
const OTLP_ENDPOINT = `${API_BASE}/otlp`;

type OtlpMode = "direct" | "agent";
type OtlpTarget = { endpoint: string; token: boolean };

const OTLP_TARGETS: Record<OtlpMode, OtlpTarget> = {
  direct: { endpoint: OTLP_ENDPOINT, token: true },
  agent: { endpoint: "http://127.0.0.1:4318", token: false },
};

/** The auth-header line for a direct send, on its own line; nothing when the agent receives. */
const authLine = (t: OtlpTarget, line: string) => (t.token ? `\n${line}` : "");

function otelExamples(t: OtlpTarget): CodeTab[] {
  const tabs: CodeTab[] = [
    {
      id: "nodejs",
      label: "Node.js",
      blocks: [
        {
          title: "1. Install",
          lang: "bash",
          code: `npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node`,
        },
        {
          title: "2. Run with instrumentation — no code change",
          lang: "bash",
          code: `export OTEL_SERVICE_NAME=orders-api
export OTEL_EXPORTER_OTLP_ENDPOINT=${t.endpoint}${authLine(t, `export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <ingest token>"`)}
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
export OTEL_TRACES_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production

node --require @opentelemetry/auto-instrumentations-node/register server.js`,
        },
        {
          title: "Using pm2? Add it to ecosystem.config.cjs",
          lang: "js",
          code: `module.exports = {
  apps: [{
    name: "orders-api",
    script: "server.js",
    node_args: "--require @opentelemetry/auto-instrumentations-node/register",
    env: {
      OTEL_SERVICE_NAME: "orders-api",
      OTEL_EXPORTER_OTLP_ENDPOINT: "${t.endpoint}",${authLine(t, `      OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer <ingest token>",`)}
    },
  }],
};`,
        },
      ],
      note: (
        <>
          Covers Express, Koa, <code>http</code>, <code>pg</code>, <code>mysql2</code>, Redis, MongoDB and the pino / winston
          loggers automatically — log lines get <code>trace_id</code> and <code>span_id</code>, which powers <strong>View Trace</strong>.
        </>
      ),
    },
    {
      id: "nextjs",
      label: "Next.js",
      blocks: [
        {
          title: "1. Install",
          lang: "bash",
          code: `npm install @vercel/otel @opentelemetry/api @opentelemetry/api-logs @opentelemetry/sdk-logs @opentelemetry/instrumentation`,
        },
        {
          title: "2. Create instrumentation.ts in the project root (or src/)",
          lang: "ts",
          code: `import { registerOTel } from "@vercel/otel";

export function register() {
  registerOTel({ serviceName: "web-frontend" });
}`,
        },
        {
          title: "3. Point it at Ibrahim — .env.production",
          lang: "bash",
          code: `OTEL_EXPORTER_OTLP_ENDPOINT=${t.endpoint}${authLine(t, `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <ingest token>`)}
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production`,
        },
      ],
      note: (
        <>
          Next.js 15 loads <code>instrumentation.ts</code> automatically (13.4–14 also need{" "}
          <code>experimental.instrumentationHook: true</code> in <code>next.config</code>). You get server-side spans: route
          handlers, server components, middleware and outgoing <code>fetch</code> calls.
        </>
      ),
    },
    {
      id: "fastify",
      label: "Fastify",
      blocks: [
        {
          title: "1. Install",
          lang: "bash",
          code: `npm install @opentelemetry/sdk-node @opentelemetry/auto-instrumentations-node \\
  @opentelemetry/exporter-trace-otlp-proto @fastify/otel`,
        },
        {
          title: "2. Create instrumentation.cjs",
          lang: "js",
          code: `const { NodeSDK } = require("@opentelemetry/sdk-node");
const { getNodeAutoInstrumentations } = require("@opentelemetry/auto-instrumentations-node");
const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-proto");
const { FastifyOtelInstrumentation } = require("@fastify/otel");

const sdk = new NodeSDK({
  traceExporter: new OTLPTraceExporter(), // reads OTEL_EXPORTER_OTLP_ENDPOINT
  instrumentations: [
    // @fastify/otel is the maintained Fastify instrumentation — turn the old one off
    getNodeAutoInstrumentations({ "@opentelemetry/instrumentation-fastify": { enabled: false } }),
    new FastifyOtelInstrumentation({ registerOnInitialization: true }),
  ],
});

sdk.start();
process.on("SIGTERM", () => sdk.shutdown().finally(() => process.exit(0)));`,
        },
        {
          title: "3. Load it before your server",
          lang: "bash",
          code: `export OTEL_SERVICE_NAME=orders-api
export OTEL_EXPORTER_OTLP_ENDPOINT=${t.endpoint}${authLine(t, `export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <ingest token>"`)}
export OTEL_LOGS_EXPORTER=otlp
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production

node --require ./instrumentation.cjs server.js`,
        },
      ],
      note: (
        <>
          Every route becomes a span named after its route pattern (<code>GET /orders/:id</code>), and Fastify’s built-in pino
          logger gets <code>trace_id</code> / <code>span_id</code> on each line.
        </>
      ),
    },
    {
      id: "litestar",
      label: "Litestar",
      blocks: [
        {
          title: "1. Install",
          lang: "bash",
          code: `pip install "litestar[opentelemetry]" opentelemetry-distro opentelemetry-exporter-otlp
opentelemetry-bootstrap -a install   # adds instrumentations for the libraries you use (httpx, asyncpg, sqlalchemy…)`,
        },
        {
          title: "2. Add the plugin — app.py",
          lang: "python",
          code: `from litestar import Litestar, get
from litestar.plugins.opentelemetry import OpenTelemetryConfig, OpenTelemetryPlugin


@get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


app = Litestar(
    route_handlers=[health],
    plugins=[OpenTelemetryPlugin(OpenTelemetryConfig())],
)`,
        },
        {
          title: "3. Run",
          lang: "bash",
          code: `export OTEL_SERVICE_NAME=orders-api
export OTEL_EXPORTER_OTLP_ENDPOINT=${t.endpoint}${authLine(t, `export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <ingest token>"`)}
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
export OTEL_TRACES_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED=true
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production

opentelemetry-instrument uvicorn app:app --host 0.0.0.0 --port 8000`,
        },
      ],
      note: (
        <>
          On older Litestar 2.x the import is <code>litestar.contrib.opentelemetry</code>. Don’t combine{" "}
          <code>opentelemetry-instrument</code> with <code>--reload</code> — the reloader’s child process starts without it.
        </>
      ),
    },
    {
      id: "quarkus",
      label: "Quarkus",
      blocks: [
        {
          title: "1. Add the extension",
          lang: "bash",
          code: `./mvnw quarkus:add-extension -Dextensions="opentelemetry"`,
        },
        {
          title: "2. Configure — src/main/resources/application.properties",
          lang: "properties",
          code: `quarkus.application.name=orders-service
${
  t.token
    ? `quarkus.otel.exporter.otlp.endpoint=${t.endpoint}
quarkus.otel.exporter.otlp.protocol=http/protobuf
quarkus.otel.exporter.otlp.headers=authorization=Bearer \${IBRAHIM_INGEST_TOKEN}`
    : `# gRPC to the agent on this host (Quarkus' default protocol)
quarkus.otel.exporter.otlp.endpoint=http://127.0.0.1:4317`
}
quarkus.otel.resource.attributes=deployment.environment=production

# also send logs and metrics (build-time switches)
quarkus.otel.logs.enabled=true
quarkus.otel.metrics.enabled=true`,
        },
      ],
      note: (
        <>
          No code change: REST endpoints, the REST client, JDBC datasources, Kafka and gRPC are traced out of the box — in JVM
          and native mode.
        </>
      ),
    },
    {
      id: "springboot",
      label: "Spring Boot",
      blocks: [
        {
          title: "1. Download the Java agent",
          lang: "bash",
          code: `curl -L -o opentelemetry-javaagent.jar \\
  https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/latest/download/opentelemetry-javaagent.jar`,
        },
        {
          title: "2. Run your jar with it",
          lang: "bash",
          code: `export OTEL_SERVICE_NAME=billing-service
export OTEL_EXPORTER_OTLP_ENDPOINT=${t.endpoint}${authLine(t, `export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <ingest token>"`)}
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production

java -javaagent:./opentelemetry-javaagent.jar -jar target/billing-service.jar`,
        },
        {
          title: "In a container — Dockerfile",
          lang: "dockerfile",
          code: `ADD https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/latest/download/opentelemetry-javaagent.jar /otel/agent.jar
ENV JAVA_TOOL_OPTIONS="-javaagent:/otel/agent.jar"
ENV OTEL_SERVICE_NAME=billing-service`,
        },
      ],
      note: (
        <>
          The agent sends traces, metrics and Logback / Log4j logs with no code change — Spring MVC, WebFlux, JDBC, JPA,
          RestTemplate, WebClient and Kafka included. Prefer a dependency over an agent? Use{" "}
          <code>io.opentelemetry.instrumentation:opentelemetry-spring-boot-starter</code> with the same <code>OTEL_*</code> variables.
        </>
      ),
    },
    {
      id: "php",
      label: "PHP",
      blocks: [
        {
          title: "1. Install the extension (enable it in php.ini)",
          lang: "bash",
          code: `pecl install opentelemetry
# php.ini
extension=opentelemetry`,
        },
        {
          title: "2. Add the SDK and the auto-instrumentation for your framework",
          lang: "bash",
          code: `composer require open-telemetry/sdk open-telemetry/exporter-otlp php-http/guzzle7-adapter

composer require open-telemetry/opentelemetry-auto-laravel   # Laravel
composer require open-telemetry/opentelemetry-auto-slim      # Slim
composer require open-telemetry/opentelemetry-auto-psr15     # any PSR-15 app`,
        },
        {
          title: "3. Set the environment — e.g. php-fpm pool (www.conf)",
          lang: "ini",
          code: `env[OTEL_PHP_AUTOLOAD_ENABLED] = true
env[OTEL_SERVICE_NAME] = shop-web
env[OTEL_TRACES_EXPORTER] = otlp
env[OTEL_EXPORTER_OTLP_ENDPOINT] = ${t.endpoint}${authLine(t, `env[OTEL_EXPORTER_OTLP_HEADERS] = "Authorization=Bearer <ingest token>"`)}
env[OTEL_EXPORTER_OTLP_PROTOCOL] = http/protobuf
env[OTEL_PROPAGATORS] = baggage,tracecontext
env[OTEL_RESOURCE_ATTRIBUTES] = deployment.environment=production`,
        },
      ],
      note: (
        <>
          Set these in the server environment, not Laravel’s <code>.env</code> — the SDK starts before the framework reads
          it. For logs, add <code>open-telemetry/opentelemetry-logger-monolog</code> and set{" "}
          <code>OTEL_LOGS_EXPORTER=otlp</code>.
        </>
      ),
    },
  ];
  return tabs.map((tab) => ({ ...tab, prompt: otelPrompt(tab, t) }));
}

// What an AI coding assistant needs beyond the reference snippets: the traps each stack
// has that a generic "add OpenTelemetry" answer gets wrong.
const OTEL_PROMPT_HINTS: Record<string, string[]> = {
  nodejs: [
    "Use @opentelemetry/auto-instrumentations-node so Express, Koa, http, pg, mysql2, Redis, MongoDB, pino and winston are covered without code changes.",
    "The instrumentation must load before any application code: `--require .../register` for CommonJS, `--import @opentelemetry/auto-instrumentations-node/register` for ESM, or NODE_OPTIONS when the start command cannot change.",
    "If the app runs under pm2, put the flag in node_args and the OTEL_* variables in the ecosystem file's env.",
  ],
  nextjs: [
    "Use @vercel/otel from an instrumentation.ts in the project root (or src/). Next.js 15 loads it automatically; 13.4–14 also need experimental.instrumentationHook: true.",
    "This is server-side instrumentation only. Never expose the token through a NEXT_PUBLIC_ variable — it must stay out of the browser bundle.",
    "Set the OTEL_* variables in the server runtime environment (hosting provider settings or .env.production), not in client code.",
  ],
  fastify: [
    "Use @fastify/otel (FastifyOtelInstrumentation) and disable @opentelemetry/instrumentation-fastify in getNodeAutoInstrumentations — running both double-instruments every route.",
    "Load instrumentation.cjs with --require before fastify is imported, or instrumentation will silently not apply.",
    "Keep Fastify's built-in pino logger so each log line carries trace_id and span_id.",
  ],
  litestar: [
    "Add OpenTelemetryPlugin(OpenTelemetryConfig()) to the Litestar app. On older Litestar 2.x the import is litestar.contrib.opentelemetry.",
    "Run under opentelemetry-instrument and run opentelemetry-bootstrap -a install so installed libraries (httpx, asyncpg, sqlalchemy…) are instrumented.",
    "Do not combine opentelemetry-instrument with uvicorn --reload — the reloader's child process starts uninstrumented.",
    "Set OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED=true so standard logging is exported with trace context.",
  ],
  quarkus: [
    "Use the quarkus-opentelemetry extension and configure it in application.properties; quarkus.otel.logs.enabled and quarkus.otel.metrics.enabled are build-time switches.",
    "Read the token through property expansion (${IBRAHIM_INGEST_TOKEN}) rather than writing it into application.properties.",
    "It must work in both JVM and native mode — avoid adding a Java agent.",
  ],
  springboot: [
    "Prefer the OpenTelemetry Java agent (-javaagent, or JAVA_TOOL_OPTIONS in a container image). If a dependency is preferred, use io.opentelemetry.instrumentation:opentelemetry-spring-boot-starter with the same OTEL_* variables.",
    "Logback / Log4j logs should be exported and carry trace_id and span_id.",
    "If there is a Dockerfile, update it so the agent is present in the image and loaded at startup.",
  ],
  php: [
    "Install the opentelemetry PHP extension (pecl) and the auto-instrumentation package for this framework (Laravel, Slim, or PSR-15), plus open-telemetry/sdk and open-telemetry/exporter-otlp.",
    "Set the OTEL_* variables in the server environment (php-fpm pool, container, or web server) — not in Laravel's .env, because the SDK starts before the framework reads it.",
    "For logs, add open-telemetry/opentelemetry-logger-monolog and set OTEL_LOGS_EXPORTER=otlp.",
  ],
};

/** A self-contained brief an AI coding assistant can act on for one framework tab. */
function otelPrompt(tab: CodeTab, t: OtlpTarget): string {
  const destination = t.token
    ? [
        `- OTLP endpoint: ${t.endpoint} (a base URL — the SDK appends /v1/traces, /v1/logs and /v1/metrics itself, so do not add them).`,
        "- Protocol: http/protobuf.",
        '- Authentication: header "Authorization: Bearer <token>", set through OTEL_EXPORTER_OTLP_HEADERS. Read the token from an environment variable named IBRAHIM_INGEST_TOKEN; never hard-code it or commit it.',
      ]
    : [
        `- OTLP endpoint: ${t.endpoint} — an Ibrahim Fleet Agent runs on the same host and receives OTLP (HTTP on 4318, gRPC on 4317).`,
        "- Protocol: http/protobuf (gRPC to 127.0.0.1:4317 is fine where it is the framework default).",
        "- No authentication header and no token in the app — the agent authenticates to Ibrahim itself.",
      ];

  const reference = tab.blocks
    .map((b) => `${b.title ? `${b.title}\n` : ""}\`\`\`${b.lang}\n${b.code}\n\`\`\``)
    .join("\n\n");

  return [
    `Integrate OpenTelemetry into this ${tab.label} application so it sends traces and logs to Ibrahim, an OTLP-compatible observability platform.`,
    "",
    "## Destination",
    ...destination,
    "- Set service.name (OTEL_SERVICE_NAME) to this application's real name, and deployment.environment through OTEL_RESOURCE_ATTRIBUTES.",
    "",
    "## Requirements",
    "- Inspect the project first: framework and version, package manager, entry point, and how it is started in production. Adapt the reference below to it rather than copying it blindly.",
    "- Prefer auto-instrumentation and standard OTEL_* environment variables over hand-written exporter code.",
    "- Export traces and logs; log lines must carry trace_id and span_id so logs link to their traces.",
    ...(OTEL_PROMPT_HINTS[tab.id] ?? []).map((h) => `- ${h}`),
    "- Only add instrumentation. Do not change application behavior, existing log formats, or unrelated dependencies.",
    "",
    "## When you are done, tell me",
    "- Which files you changed and why.",
    "- Which environment variables to set, per environment (local, staging, production).",
    "- How to verify: start the app, make one request, then find the service in Ibrahim → Traces and its lines in Ibrahim → Logs.",
    "",
    "## Reference setup (from the Ibrahim docs)",
    reference,
  ].join("\n");
}

/** The framework tabs with a destination switch above them — direct is the default. */
function OtelExamples() {
  const [mode, setMode] = useState<OtlpMode>("direct");
  const tabs = useMemo(() => otelExamples(OTLP_TARGETS[mode]), [mode]);
  const options: { id: OtlpMode; label: string }[] = [
    { id: "direct", label: "Direct to Ibrahim" },
    { id: "agent", label: "Via Fleet Agent" },
  ];
  return (
    <div className="space-y-3">
      <div role="tablist" className="inline-flex gap-1 rounded-lg border border-border bg-elev-2 p-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={mode === o.id}
            onClick={() => setMode(o.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              mode === o.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {mode === "direct" ? (
        <p className="text-[13px] text-muted-foreground">
          Sends straight to <Kbd>{OTLP_ENDPOINT}</Kbd>. Create a write-only token in{" "}
          <strong>Servers → Connect → An application</strong> and put it where the examples say <Kbd>{"<ingest token>"}</Kbd>.
        </p>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Sends to the Fleet Agent on the same host (<Kbd>127.0.0.1:4318</Kbd>), so no token lives in your app.
        </p>
      )}
      <CodeTabs tabs={tabs} />
    </div>
  );
}

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  history.replaceState(null, "", `#${id}`);
}

/** Tracks the section nearest the top of the scroller for the TOC highlight. */
function useActiveSection() {
  const [active, setActive] = useState<string>(ALL_IDS[0]);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "0px 0px -70% 0px", threshold: 0 },
    );
    ALL_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    // The app shell scrolls <main>, not the window, so a deep link needs a nudge.
    const hash = window.location.hash.slice(1);
    if (hash && ALL_IDS.includes(hash)) {
      requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
    }
    return () => observer.disconnect();
  }, []);
  return active;
}

function TocNav({
  active,
  filter,
  onNavigate,
}: {
  active: string;
  filter: string;
  onNavigate?: () => void;
}) {
  const q = filter.trim().toLowerCase();
  const groups = useMemo(
    () =>
      TOC.map((g) => ({
        ...g,
        items: q ? g.items.filter((i) => i.title.toLowerCase().includes(q) || g.group.toLowerCase().includes(q)) : g.items,
      })).filter((g) => g.items.length > 0),
    [q],
  );

  if (groups.length === 0) {
    return <p className="px-2 py-4 text-xs text-fg-subtle">No topic matches “{filter}”.</p>;
  }

  return (
    <nav className="space-y-4">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="mb-1 px-2 text-xs font-medium text-fg-subtle">
            {g.group}
          </p>
          <ul className="space-y-0.5">
            {g.items.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(item.id);
                    onNavigate?.();
                  }}
                  className={cn(
                    "flex h-9 items-center truncate rounded-md px-2 text-[13px] transition-colors",
                    active === item.id
                      ? "bg-elev-3 text-foreground"
                      : "text-muted-foreground hover:bg-elev-3 hover:text-foreground",
                  )}
                >
                  {item.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** A clickable card on the introduction that jumps to a section. */
function JumpCard({ id, title, body }: { id: string; title: string; body: string }) {
  return (
    <a
      href={`#${id}`}
      onClick={(e) => {
        e.preventDefault();
        scrollToSection(id);
      }}
      className="surface-highlight block rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong hover:bg-elev-2"
    >
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{body}</p>
    </a>
  );
}

export default function DocsPage() {
  const active = useActiveSection();
  const [filter, setFilter] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const activeTitle = TOC.flatMap((g) => g.items).find((i) => i.id === active)?.title;
  // /docs is public (see AppLayout): a visitor gets no sidebar, so the page brings its own header.
  const { isAuthenticated } = useAuth();

  return (
    <>
    {!isAuthenticated && (
      <header className="border-b border-border bg-card px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <Link href="/docs" className="flex items-center gap-2.5">
            <Image src="/brand/svg/ibrahim-horizontal.svg" alt="Ibrahim" width={123} height={28} className="dark:hidden" />
            <Image src="/brand/svg/ibrahim-horizontal-reversed.svg" alt="Ibrahim" width={123} height={28} className="hidden dark:block" />
            <span className="text-[13px] text-fg-subtle">Docs</span>
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" render={<Link href="/login" />}>
              Sign in
            </Button>
            <Button size="sm" render={<Link href="/register" />}>
              Create account
            </Button>
          </div>
        </div>
      </header>
    )}
    <div className="p-3 sm:p-4">
      <PageHeader
        className="mx-auto mb-8 max-w-6xl"
        title="Documentation"
        description="Every topic a new user needs — set up, ship, observe and automate — on one page."
      />
      <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[230px_minmax(0,1fr)]">
        {/* Table of contents — sticky on desktop */}
        <aside className="hidden lg:block">
          <div className="sticky top-0 max-h-[calc(100vh-7rem)] space-y-4 overflow-y-auto pb-6 pr-1">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter topics"
                className="h-8 pl-8 text-[13px]"
              />
            </div>
            <TocNav active={active} filter={filter} />
          </div>
        </aside>

        <div className="min-w-0">
          {/* Table of contents — collapsible on small screens */}
          <div className="sticky top-0 z-10 -mx-4 mb-6 border-b border-border bg-background px-4 py-2 sm:-mx-6 sm:px-6 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="flex h-9 w-full items-center justify-between text-[13px]"
            >
              <span className="text-fg-subtle">
                On this page: <span className="font-medium text-foreground">{activeTitle}</span>
              </span>
              <ChevronDown className={cn("size-4 text-fg-subtle transition-transform", mobileOpen && "rotate-180")} />
            </button>
            {mobileOpen && (
              <div className="max-h-[60vh] overflow-y-auto py-3">
                <TocNav active={active} filter="" onNavigate={() => setMobileOpen(false)} />
              </div>
            )}
          </div>

          <article className="max-w-3xl space-y-10 pb-24">
            {/* ─── Start here ─────────────────────────────────────────── */}
            <DocSection id="introduction" eyebrow="Start here" title="Welcome to Ibrahim">
              <p>
                Ibrahim is <strong>one place to build, ship, run and watch your software</strong>. Instead of
                stitching together a CI service, a hosting platform, a workflow scheduler, a metrics dashboard, a log
                search tool and an on-call pager, you get all of them in one UI that shares the same workspace,
                members, credentials and data.
              </p>
              <DocImage alt="Ibrahim overview dashboard" src="/docs/overview.webp" file="overview.webp" caption="The overview dashboard you land on after signing in." />
              <DefList
                rows={[
                  ["CI / CD", "Pipelines, builds, test results, security scans — instead of GitHub Actions."],
                  ["Hosting & deploys", "Deploy to your own servers, Kubernetes, Docker Swarm, Vercel or Railway."],
                  ["Orchestration", "DAG workflows with retries, backfills and schedules — instead of Airflow / Prefect."],
                  ["Service monitoring", "HTTP probes, Prometheus scrapes and PromQL queries with SLOs and error budgets — instead of Grafana + Prometheus alerting."],
                  ["Logs & traces", "Search, live tail and trace waterfalls on our own pipeline — instead of Kibana."],
                  ["Alerting", "Alert rules, escalation, incidents, Slack / Teams / PagerDuty delivery."],
                  ["Data", "Manage every data source in one place and query Postgres, MySQL, Elasticsearch and MongoDB safely."],
                  ["Analytics", "Datasets, 25+ visualization types and a drag-and-drop dashboard studio with sharing and embedding."],
                  ["APIs", "API Catalog, a Postman-style client, environments, a runner, mock servers and SQL-backed endpoints."],
                  ["Machine learning", "Model Registry, feature extraction pipelines, experiments and training jobs."],
                  ["Support desk", "Website widget, email and chat channels, AI triage, workflows and a customer portal — tied to your deploys and traces."],
                ]}
              />
              <p>Not sure where to begin? Pick what you want to do first:</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <JumpCard id="zero-overview" title="Zero to running" body="Servers → Kubernetes → Ibrahim → agents → your first deployed app." />
                <JumpCard id="getting-started" title="Run Ibrahim" body="Start the backend and this web app on your machine." />
                <JumpCard id="deploy-app" title="Deploy an app" body="Go from a git repository to a running URL." />
                <JumpCard id="install-agent" title="Monitor a server" body="Install the agent and get metrics, logs and traces." />
                <JumpCard id="services" title="Monitor with Prometheus" body="Probe a URL, scrape an exporter or run PromQL." />
                <JumpCard id="connections" title="Connect your data" body="Add a database and explore it in a console." />
                <JumpCard id="dashboards" title="Build a dashboard" body="Turn a dataset into charts and share them." />
                <JumpCard id="mock-servers" title="Mock or publish an API" body="Fake an endpoint, or serve a SQL query as one." />
                <JumpCard id="models" title="Register a model" body="Track versions, stages and monitor it in production." />
              </div>
            </DocSection>

            <DocSection id="getting-started" eyebrow="Start here" title="Getting started">
              <p>
                Ibrahim is two parts: the <strong>API service</strong> (<Kbd>ibrahim-service</Kbd>, Fastify + PostgreSQL)
                and this <strong>web app</strong> (Next.js). If your team already runs Ibrahim, skip to{" "}
                <a href="#first-steps" onClick={(e) => { e.preventDefault(); scrollToSection("first-steps"); }} className="text-primary hover:underline">
                  Your first 15 minutes
                </a>
                .
              </p>

              <DocSubheading>What you need</DocSubheading>
              <ul className="list-disc space-y-1 pl-5">
                <li>Node.js 20+ and npm</li>
                <li>Docker (for Redis, Elasticsearch and MinIO in development, and for pipeline build jobs)</li>
                <li>A PostgreSQL database — Supabase Postgres works out of the box</li>
              </ul>

              <Steps>
                <Step title="Start the supporting services">
                  <p>From the <Kbd>ibrahim-service</Kbd> folder, bring up Redis, Elasticsearch and MinIO:</p>
                  <CodeBlock lang="bash" code={`cd backend-service/ibrahim-service\ndocker compose up -d`} />
                </Step>
                <Step title="Configure the API">
                  <p>Copy the example environment file and fill in the essentials:</p>
                  <CodeBlock
                    lang="bash"
                    code={`cp .env.example .env

# essentials
DATABASE_URL=postgresql://…            # your Supabase / Postgres connection string
REDIS_URL=redis://localhost:6379
ES_URL=http://localhost:9200
VAULT_MASTER_KEY=$(openssl rand -base64 32)
CORS_ORIGINS=http://localhost:3003     # must match the web app origin exactly
ALLOW_REGISTRATION=1                   # 0 = invite-only`}
                  />
                  <Callout kind="warning" title="Keep the vault key safe">
                    <Kbd>VAULT_MASTER_KEY</Kbd> encrypts every stored secret. Losing it means every saved credential must
                    be re-entered; leaking it exposes them.
                  </Callout>
                </Step>
                <Step title="Create the database tables and start the API">
                  <CodeBlock lang="bash" code={`npm install\nnpm run db:migrate\nnpm run dev:all      # API + background worker on :3000`} />
                </Step>
                <Step title="Start the web app">
                  <CodeBlock
                    lang="bash"
                    code={`cd website/ibrahim\nnpm install\n# optional — defaults to http://localhost:3000\necho "NEXT_PUBLIC_IBRAHIM_API_URL=http://localhost:3000" > .env.local\nnpm run dev          # http://localhost:3003`}
                  />
                </Step>
                <Step title="Create your account">
                  <p>
                    Open <Kbd>http://localhost:3003/register</Kbd>, create an account and a workspace. The first person
                    in a workspace is its owner.
                  </p>
                  <DocImage alt="Register page" src="/docs/register.webp" file="register.webp" />
                </Step>
              </Steps>
            </DocSection>

            <DocSection id="self-host" eyebrow="Start here" title="Self-host on Kubernetes">
              <p>
                One command installs the whole platform — API, workers, web app and, if you want them, the data stores —
                onto a Kubernetes cluster you already have. It asks eight questions, shows what it is about to do, and
                waits for your go-ahead. Starting from empty servers, with no cluster yet? Follow{" "}
                <a href="#zero-overview" onClick={(e) => { e.preventDefault(); scrollToSection("zero-overview"); }} className="text-primary hover:underline">
                  Zero to running
                </a>{" "}
                instead — it builds the cluster first and ends with a deployed app.
              </p>

              <DocSubheading>What you need</DocSubheading>
              <ul className="list-disc space-y-1 pl-5">
                <li>A Kubernetes cluster with an ingress controller. A single-node k3s is enough to start.</li>
                <li><Kbd>kubectl</Kbd> and <Kbd>helm</Kbd> on the machine you run the command from, pointed at that cluster</li>
                <li>
                  Hostnames for the web app, the API and telemetry ingest — for example <Kbd>app.example.com</Kbd>,{" "}
                  <Kbd>api.example.com</Kbd> and <Kbd>ingest.example.com</Kbd> — with DNS pointing at the cluster’s ingress
                </li>
                <li>cert-manager, or your own certificate, for HTTPS</li>
              </ul>

              <Steps>
                <Step title="Run the installer">
                  <CodeBlock lang="bash" code={`curl -fsSL ${INSTALL_SH} | sh -s -- plane install`} />
                  <p>
                    It downloads <Kbd>ibrahimctl</Kbd>, checks its checksum and starts asking. On a bare Linux server
                    with no cluster, run it as root and it offers to install k3s first.
                  </p>
                </Step>
                <Step title="Answer the questions">
                  <p>Pressing Enter on every question gives a working install with everything inside the cluster.</p>
                  <DefList
                    rows={[
                      ["Size", "Small (one copy of each service) or highly available (two copies, autoscaling, needs 2+ nodes)."],
                      ["Web addresses", "The hostnames above, which ingress controller, and where certificates come from."],
                      ["Database", "PostgreSQL inside the cluster, or your own (Supabase, RDS…). Your own needs the vector and pg_trgm extensions."],
                      ["Redis", "Inside the cluster, or your own. Queues can use a second Redis so a cache spike never costs a job."],
                      ["Object storage", "SeaweedFS inside the cluster, or your own S3, R2, MinIO or Wasabi bucket."],
                      ["Telemetry store", "Elasticsearch or ClickHouse for logs, traces and metrics — inside the cluster or your own."],
                      ["Features", "Which modules to switch on. All of them by default."],
                      ["Sign-up", "Whether the register page is open. Leave it open for the first account, close it later."],
                    ]}
                  />
                </Step>
                <Step title="Create the first account">
                  <p>
                    When it finishes it prints the address. Open <Kbd>https://&lt;your-app-host&gt;/register</Kbd> and
                    create an account and a workspace.
                  </p>
                </Step>
                <Step title="Back up the encryption key">
                  <p>The installer generates the key that encrypts every stored credential. Copy it somewhere safe now:</p>
                  <CodeBlock
                    lang="bash"
                    code={`kubectl -n ibrahim get secret ibrahim-env -o jsonpath='{.data.VAULT_MASTER_KEY}' | base64 -d`}
                  />
                </Step>
              </Steps>

              <Callout kind="warning" title="Data stores inside the cluster are a quick start">
                Each one is a single copy on a single disk, with no backups. That is fine for trying Ibrahim and for
                small teams who back the disks up themselves. For data you cannot lose, pick “my own” for the database
                and object storage and let a managed service keep the copies.
              </Callout>

              <DocSubheading>Add another cluster</DocSubheading>
              <p>
                Once the platform is up, any other cluster reports to it by running the agent. Create a join token in{" "}
                <strong>Servers → Connect</strong>, then on the other cluster:
              </p>
              <CodeBlock
                lang="bash"
                code={`curl -fsSL ${INSTALL_SH} | sh -s -- kube join \\
  --url https://api.example.com/api/v1 --join-token ibrjoin_…`}
              />
              <p>Its nodes appear under Servers within a minute.</p>

              <DocSubheading>Upgrade or change an answer</DocSubheading>
              <p>
                Run <Kbd>ibrahimctl plane install</Kbd> again. Your previous answers are the defaults, the encryption key
                and database passwords are kept, and the running platform is upgraded in place.
              </p>

              <DocSubheading>Install without questions</DocSubheading>
              <p>For CI or a repeatable setup, put the answers in a file. <Kbd>--dry-run</Kbd> writes the plan and changes nothing.</p>
              <CodeBlock
                lang="yaml"
                code={`# answers.yaml
size: small                      # small | ha
hosts:
  app: app.example.com
  api: api.example.com
  ingest: ingest.example.com
ingress: { className: nginx, clusterIssuer: letsencrypt }
postgres: { mode: external, url: postgresql://user:pass@host:5432/db }
redis: { mode: bundled }
telemetry: { store: es, mode: bundled }     # store: es | clickhouse
objectStorage:
  mode: external
  endpoint: https://s3.ap-southeast-1.amazonaws.com
  region: ap-southeast-1
  bucket: my-bucket
  accessKey: …
  secretKey: …`}
              />
              <CodeBlock lang="bash" code={`ibrahimctl plane install --answers answers.yaml --yes --dry-run   # review the plan\nibrahimctl plane install --answers answers.yaml --yes`} />

              <DocSubheading>Good to know</DocSubheading>
              <ul className="list-disc space-y-1 pl-5">
                <li>Use HTTPS. Sign-in from a browser does not work over plain HTTP.</li>
                <li>Keep the web app and the API under one domain (<Kbd>app.example.com</Kbd> and <Kbd>api.example.com</Kbd>), or sign-in fails.</li>
                <li>
                  Pipeline builds need somewhere to run Docker: a Docker host the workers can reach, or a server with a
                  Fleet Agent. The installer does not set one up.
                </li>
                <li>The installer does not install an ingress controller or cert-manager.</li>
              </ul>
            </DocSection>

            <DocSection id="first-steps" eyebrow="Start here" title="Your first 15 minutes">
              <p>A short path that touches the parts most teams use every day.</p>
              <Steps>
                <Step title="Invite your team">
                  <p><strong>Settings → Members</strong>. Add people by email and pick a role.</p>
                </Step>
                <Step title="Connect your git provider">
                  <p><strong>Settings → Integrations → Git</strong>. Press <strong>Connect with GitHub</strong> (or GitLab, Bitbucket), or paste a token. Needed before an application can build from a repository.</p>
                </Step>
                <Step title="Add a server">
                  <p>
                    <strong>Servers → Connect</strong>. Copy the one-line install and run it on a host. It appears
                    online within seconds with CPU, memory and disk charts.
                  </p>
                </Step>
                <Step title="Deploy something">
                  <p><strong>My Apps → New application</strong>. Pick a repository, confirm the detected settings, press <strong>Create and deploy</strong>.</p>
                </Step>
                <Step title="Watch it">
                  <p>In the app’s sidebar open <strong>Monitoring → Health</strong> and <strong>Logs &amp; traces</strong>, then add an alert rule.</p>
                </Step>
              </Steps>
              <DocImage alt="Checklist of first steps completed" file="first-steps.webp" />
            </DocSection>

            <DocSection id="core-concepts" eyebrow="Start here" title="Core concepts">
              <p>A handful of words show up everywhere. Knowing them makes the rest of the product obvious.</p>
              <DefList
                rows={[
                  ["Workspace", "Your team’s space. Everything — apps, servers, dashboards, secrets — belongs to one workspace. Switch workspaces from the top bar."],
                  ["Application", "Something you deploy: a repository plus its environments, pipeline, domains and releases."],
                  ["Environment", "A copy of an application — e.g. staging and production — each with its own variables and deploy target."],
                  ["Deploy target", "Where an application runs: a server, a Kubernetes cluster, Docker Swarm, Vercel or Railway."],
                  ["Release", "An immutable build output. The same release is promoted from staging to production — never rebuilt."],
                  ["Fleet Agent", "A small program on your server that sends metrics, logs and traces and can receive approved commands."],
                  ["Connection", "Saved credentials for a database or service (Postgres, Elasticsearch, Telegram…). Secrets stay on the server."],
                  ["Monitored service", "Anything Ibrahim watches for uptime, errors and latency — with an SLO and alert rules."],
                ]}
              />
              <DocImage alt="Diagram: workspace → applications → environments → releases" file="concepts-diagram.webp" />
            </DocSection>

            <DocSection id="navigating" eyebrow="Start here" title="Finding your way around">
              <p>The screen has three regions:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Sidebar (left)</strong> — the modules you use every day, grouped by what you are doing, with search (<Kbd>⌘K</Kbd>) at the top and settings, theme and sign out at the foot. Collapse it to an icon rail. Opening one object (an app, a server, a cluster) turns the sidebar into that object’s pages.</li>
                <li><strong>Top bar</strong> — the workspace switcher, a switcher for the object you have open, the time range, the assistant, and the app launcher (the grid icon) for everything else: Workflows, Auto-Fix, Dashboards, Charts, Datasets, Models, Pages, Integrations and these docs.</li>
                <li><strong>Detail drawer (right)</strong> — opens when you click a row for more detail. Press <Kbd>Esc</Kbd> to close.</li>
              </ul>
              <DocImage alt="Annotated app layout: sidebar, top bar, detail drawer" file="layout-annotated.webp" />
              <Callout kind="tip">Look for <strong>Explain this</strong> buttons on apps, alerts, traces and clusters — they open the AI assistant already focused on what you are looking at.</Callout>
            </DocSection>

            {/* ─── Zero to running ────────────────────────────────────── */}
            <ZeroToRunning />

            {/* ─── Set up ─────────────────────────────────────────────── */}
            <DocSection id="workspace" eyebrow="Set up" title="Workspace, members & roles">
              <DefList
                rows={[
                  ["Owner", "Full control, including deleting the workspace."],
                  ["Admin", "Manages members, credentials, deploy targets and approvals."],
                  ["Editor", "Creates and changes apps, dashboards, workflows and alert rules."],
                  ["Viewer", "Read-only access."],
                ]}
              />
              <DocSubheading>Adding a member</DocSubheading>
              <p>
                <strong>Settings → Members → Add member</strong>. If the email has no account yet, you set a starting password
                and share it with them. Admins can reset a member’s password; doing so signs them out everywhere.
              </p>
              <DocSubheading>API tokens</DocSubheading>
              <p>
                <strong>Settings → API tokens</strong> creates scoped tokens for scripts and CI. A token is shown once —
                copy it immediately. Give each token only the scopes it needs.
              </p>
              <DocImage alt="Settings → Members tab" src="/docs/settings-members.webp" file="settings-members.webp" />
            </DocSection>

            <DocSection id="install-agent" eyebrow="Set up" title="Install a Fleet Agent">
              <p>
                The agent is a single binary, <Kbd>ibrahim-agent</Kbd>, for Linux, Windows, macOS, Docker and Kubernetes.
                It sends host metrics, collects logs, receives OpenTelemetry traces from apps on the same host, and runs
                commands you approve.
              </p>
              <Steps>
                <Step title="Create an enrollment token">
                  <p><strong>Servers → Connect</strong>, then pick what you are connecting (a server, Docker host, Kubernetes cluster or an application) and, for a server, its operating system. The wizard shows the exact command with your token filled in.</p>
                  <Callout kind="note" title="Which token?">
                    <Kbd>ibrjoin_…</Kbd> enrolls <strong>one</strong> host. <Kbd>ibrfleet_…</Kbd> enrolls many — always use a fleet token for Kubernetes.
                  </Callout>
                  <DocImage alt="Add data wizard — choose platform" src="/docs/add-data-wizard.webp" file="add-data-wizard.webp" />
                </Step>
                <Step title="Run the install on your host">
                  <p className="font-medium text-foreground">Linux or macOS — one command</p>
                  <CodeBlock
                    lang="bash"
                    code={`curl -fsSL ${API_BASE}/agent/install.sh | sudo sh -s -- \\
  --url ${API_BASE} \\
  --join-token ibrfleet_… \\
  --environment production`}
                  />
                  <p>
                    The script picks the right build for the OS and CPU, downloads it from Ibrahim, checks its sha256,
                    installs it to <Kbd>/usr/local/bin</Kbd>, enrolls and registers a systemd (Linux) or launchd (macOS)
                    service. Running it again is safe. Add <Kbd>--allow-terminal</Kbd> / <Kbd>--allow-script</Kbd> to
                    opt into the browser terminal and scripts; <Kbd>--uninstall</Kbd> removes it.
                  </p>
                  <p className="font-medium text-foreground">Docker</p>
                  <CodeBlock
                    lang="bash"
                    code={`docker run -d --name ibrahim-agent --restart unless-stopped \\
  --pid host \\
  -e IBRAHIM_URL="${API_BASE}" \\
  -e IBRAHIM_JOIN_TOKEN="ibrfleet_…" \\
  -e IBRAHIM_ENVIRONMENT="production" \\
  -p 127.0.0.1:4317:4317 -p 127.0.0.1:4318:4318 \\
  -v /var/run/docker.sock:/var/run/docker.sock:ro \\
  -v /var/lib/docker/containers:/var/lib/docker/containers:ro \\
  -v /proc:/host/proc:ro \\
  -v ibrahim-agent-state:/var/lib/ibrahim \\
  ghcr.io/ibrahim/agent:latest`}
                  />
                  <p className="font-medium text-foreground">Kubernetes</p>
                  <CodeBlock
                    lang="bash"
                    code={`helm install ibrahim ./deploy/helm/ibrahim-agent \\
  --namespace ibrahim --create-namespace \\
  --set ibrahim.url="${API_BASE}" \\
  --set ibrahim.joinToken="ibrfleet_…" \\
  --set ibrahim.environment="production" \\
  --set ibrahim.clusterName="prod-eu-1"   # must match the cluster name in Ibrahim`}
                  />
                  <p className="font-medium text-foreground">Windows (PowerShell as Administrator)</p>
                  <CodeBlock
                    lang="powershell"
                    code={`& ([scriptblock]::Create((irm ${API_BASE}/agent/install.ps1))) \`
  -Url ${API_BASE} \`
  -JoinToken ibrfleet_… \`
  -Environment production`}
                  />
                </Step>
                <Step title="Confirm it is online">
                  <p>The host appears in <strong>Servers</strong> as <StatusPill status="ok">online</StatusPill> and the wizard moves on to “telemetry arriving”.</p>
                  <DocImage alt="Servers list with a new online node" src="/docs/fleet-online.webp" file="fleet-online.webp" />
                </Step>
              </Steps>
              <Callout kind="tip" title="No agent possible?">
                Send telemetry straight from your app with OpenTelemetry — see{" "}
                <a href="#logs-traces" onClick={(e) => { e.preventDefault(); scrollToSection("logs-traces"); }} className="text-primary hover:underline">Logs, traces & events</a>.
              </Callout>
            </DocSection>

            {/* ─── Data ───────────────────────────────────────────────── */}
            <DocSection id="connections" eyebrow="Data" title="Data sources">
              <p>
                <strong>Data sources</strong> is where you manage every connection Ibrahim uses — databases to query,
                storage to read files from, channels to notify, git providers to build from. Open it from{" "}
                <strong>All Connections</strong> in the sidebar or <strong>Settings → Integrations → Data sources</strong>. Passwords,
                tokens and keys go to the server-side vault and are never sent back to the browser.
              </p>
              <DefList
                rows={[
                  ["Databases & search", "Elasticsearch · PostgreSQL · MySQL · MongoDB · Supabase"],
                  ["Storage & files", "MinIO / S3-compatible storage · Google Drive (service account)"],
                  ["Notifications", "Telegram · Email (SMTP) · Resend · Slack · Microsoft Teams · WhatsApp · Twilio · SendGrid · PagerDuty"],
                  ["Git", "GitHub · GitLab · Bitbucket"],
                  ["Integrations", "Stripe · Salesforce · any HTTP API with a bearer token"],
                ]}
              />
              <Steps>
                <Step title="Add a connection">Choose a type and fill in the form — host and database for Postgres, node URL and API key for Elasticsearch, a bot token for Telegram.</Step>
                <Step title="Press Test">Ibrahim reaches the source with those credentials and marks it <StatusPill status="ok">connected</StatusPill> or <StatusPill status="error">error</StatusPill>.</Step>
                <Step title="Use it everywhere">
                  The same connection powers the query consoles, datasets and dashboards, SQL-backed API endpoints, alert
                  channels, workflow tasks and support channels — you never enter the credentials twice.
                </Step>
              </Steps>
              <DocImage alt="Data sources list with connection status" src="/docs/data-sources-list.webp" file="data-sources-list.webp" />
              <DocImage alt="New connection form with Test button" src="/docs/connection-form.webp" file="connection-form.webp" />
              <Callout kind="note" title="Deleting a connection that is in use">
                Ibrahim refuses to delete a connection that a dataset, alert channel or support channel still depends on,
                and names what is using it.
              </Callout>
            </DocSection>

            <DocSection id="query-consoles" eyebrow="Data" title="Query consoles">
              <p>Once a database is connected, it appears in the sidebar tree. Pick a table, index or collection to explore it.</p>
              <DefList
                rows={[
                  ["SQL Console", "Write PostgreSQL / MySQL queries with autocomplete. Save scripts to a library (⌘S), rename, duplicate and search them."],
                  ["SQL Discover", "Browse a table’s rows with filters and sorting — no SQL needed."],
                  ["Elasticsearch", "Discover (search, histogram, field filters, saved searches) · Indices · Cluster health · Index dashboard with settings editor and actions (refresh, flush, force-merge, rollover, shrink) · Dev console."],
                  ["MongoDB", "Query a collection with filters and projections."],
                ]}
              />
              <CodeBlock
                lang="sql"
                code={`-- SQL Console: revenue per day for the last 30 days
SELECT date_trunc('day', created_at) AS day,
       sum(total_amount)             AS revenue
FROM orders
WHERE created_at > now() - interval '30 days'
GROUP BY 1
ORDER BY 1;`}
              />
              <Callout title="Safe on production">
                Console queries run in a <strong>read-only</strong> transaction with a row limit and a statement timeout,
                so exploring a production database cannot change or lock it.
              </Callout>
              <DocImage alt="SQL Console with saved scripts rail" src="/docs/sql-console.webp" file="sql-console.webp" />
              <DocImage alt="Elasticsearch Discover" src="/docs/es-discover.webp" file="es-discover.webp" />
            </DocSection>

            {/* ─── Ship ───────────────────────────────────────────────── */}
            <DocSection id="deploy-targets" eyebrow="Ship" title="Deploy targets">
              <p>
                A deploy target answers <strong>where</strong> an application runs. Ibrahim does not own servers — it
                deploys onto infrastructure you already have. Create targets in <strong>Settings → Deploy targets</strong>.
              </p>
              <DefList
                rows={[
                  ["Fleet agent", "A host already running the agent. No extra credential needed. Easiest start."],
                  ["SSH", "Any Linux server reachable over SSH."],
                  ["Kubernetes", "Any cluster — a single-node k3s works fine. Supports weighted canary releases."],
                  ["Docker Swarm", "A Swarm manager."],
                  ["Vercel / Railway", "Hosted platforms, using your account token."],
                ]}
              />
              <Callout kind="tip" title="Set a default">
                Mark one target <strong>Make default</strong> and every new application uses it automatically — you name the machine once per workspace, not once per app.
              </Callout>
              <Callout kind="warning" title="Fleet agent targets need an approval">
                Deploys on an agent host run as an approved script. An admin who did not create the service approves it once in <strong>the app’s Settings → Environments page</strong>. Editing the script revokes the approval.
              </Callout>
              <DocImage alt="New deploy target dialog" src="/docs/deploy-target-new.webp" file="deploy-target-new.webp" />
            </DocSection>

            <DocSection id="deploy-app" eyebrow="Ship" title="Deploy an application">
              <Steps>
                <Step title="Start the wizard">
                  <p><strong>My Apps → New application</strong>. Two steps: <strong>Pick the source</strong> (a repository from your git connection, or an existing image) → <strong>Confirm &amp; deploy</strong>.</p>
                  <DocImage alt="New application — pick a repository" src="/docs/app-new-repo.webp" file="app-new-repo.webp" />
                </Step>
                <Step title="Review what was detected">
                  <p>
                    Ibrahim reads the repository and writes a short summary — framework, build command, start command,
                    where it runs and <strong>how</strong> it runs. Every line has a <strong>Change</strong> link.
                  </p>
                  <DefList
                    rows={[
                      ["Container", "Built into an image and run as a container (default)."],
                      ["Script", "Runs as a plain process — pm2, systemd, a Python venv or your own script. No registry needed."],
                      ["Static", "Built files served as a static site."],
                    ]}
                  />
                  <DocImage alt="New application — detected settings as sentences" src="/docs/app-new-review.webp" file="app-new-review.webp" />
                  <p>
                    <strong>Monorepo?</strong> The folder line lists the real packages of a pnpm, npm / yarn, turbo, nx
                    or lerna workspace — or the top-level folders of a repository that simply keeps{" "}
                    <Kbd>backend/</Kbd> beside <Kbd>frontend/</Kbd>. Pick one and the build command is written so the
                    packages it imports are built too. A committed <Kbd>Dockerfile</Kbd> in that folder is found and used.
                  </p>
                </Step>
                <Step title="Create and deploy">
                  <p>Press <strong>Create and deploy</strong> (production asks for its name typed back). The first build starts immediately and that deploy’s own page opens with a live timeline: build → release → deploy → healthy. With no target yet the button is <strong>Create application</strong>.</p>
                  <DocImage alt="Application overview with live deploy timeline" src="/docs/app-deploy-timeline.webp" file="app-deploy-timeline.webp" />
                </Step>
              </Steps>
              <Callout title="When a deploy fails">
                The app shows a one-line notice with <strong>Details</strong>. The deploy’s own page explains the failure in plain language and, where it can, offers an <strong>Auto-fix</strong>; switch its deploy log between <strong>Simple</strong> and <strong>Technical</strong> for detail.
              </Callout>
              <Callout kind="warning" title="Builds on your laptop, fails here with “Module not found”">
                Builds run on Linux, where file names are <strong>case-sensitive</strong>. macOS and Windows are not, so an
                import of <Kbd>./Dno.module.css</Kbd> finds a file named <Kbd>DNo.module.css</Kbd> locally and fails in the
                build. Make the import match the file name exactly, commit and deploy again.
              </Callout>
              <p>
                Opening an application lists its pages in the sidebar, in four groups: <strong>Overview</strong> ·{" "}
                <strong>Monitoring</strong> (Health, Logs &amp; traces, Security, Performance, Real users) ·{" "}
                <strong>Deploys</strong> (Deployments, Pipeline, CI health) · <strong>Settings</strong> (General, Domains,
                Environments, Scaling &amp; storage, Relationships, RUM setup). The top bar switches to a sibling app.
              </p>
            </DocSection>

            <DocSection id="pipelines" eyebrow="Ship" title="Pipelines & builds">
              <p>
                Each application has a pipeline, edited visually in <strong>Pipeline</strong> or as YAML. Start from a
                template, then add steps.
              </p>
              <DefList
                rows={[
                  ["Retry / timeout / continue on error", "Per step, under “When this step fails”."],
                  ["Test report", "Reads JUnit XML so failing tests show on the build."],
                  ["Services", "Sidecar Postgres / Redis / Kafka for tests, reachable by name."],
                  ["Scan", "Container, filesystem, secret and dependency scanning that can stop the build."],
                  ["HTTP test", "Checks the deployed environment after a deploy."],
                  ["Performance test", "Runs a saved load test and fails the build when its pass rules — or its baseline — are not met."],
                  ["Approvals", "Pause before production until someone approves."],
                ]}
              />
              <p>
                <strong>Deployments</strong> lists every attempt — deploys, and builds that deployed nothing. Open one to see
                its build: steps, logs, test results, security findings and artifacts, with retry and cancel.
              </p>
              <DocImage alt="Pipeline canvas with jobs and steps" src="/docs/pipeline-canvas.webp" file="pipeline-canvas.webp" />
              <DocImage alt="Build detail with test results and security card" src="/docs/build-detail.webp" file="build-detail.webp" />
            </DocSection>

            <DocSection id="build-hosts" eyebrow="Ship" title="Build hosts — BuildKit & parallel builds">
              <p>
                Pipeline jobs and image builds run on a <strong>build host</strong>: a Linux machine with Docker that the
                pipeline worker reaches through <Kbd>DOCKER_HOST</Kbd>. This section covers switching image builds to
                BuildKit, running several builds at once, adding a second build host, and keeping the disk clean.
              </p>

              <DocSubheading id="build-hosts-how">How a build runs</DocSubheading>
              <DefList
                rows={[
                  ["Pipeline worker", <>The <Kbd>ibrahim-worker</Kbd> process. It takes builds off the queue (up to 5 at once per worker) and drives them over <Kbd>DOCKER_HOST</Kbd>.</>],
                  ["Build host", "Runs the job containers, the image builds and the pushes. One worker talks to one build host."],
                  ["Classic builder", <>The Docker daemon’s own builder. Only <Kbd>PIPELINE_DOCKER_BUILD_SLOTS</Kbd> builds (default 1) run at once per host, because parallel classic builds can corrupt the daemon’s image store.</>],
                  ["BuildKit", <>A <Kbd>buildkitd</Kbd> container on the build host. Builds run in parallel up to <Kbd>PIPELINE_BUILDKIT_CONCURRENCY</Kbd> (default 4), with a registry layer cache shared by every build of the app.</>],
                ]}
              />

              <DocSubheading id="build-hosts-buildkit">Switch to BuildKit</DocSubheading>
              <Steps>
                <Step title="Write the buildkitd config on the build host">
                  <CodeBlock
                    lang="bash"
                    code={`sudo mkdir -p /etc/ibrahim
sudo tee /etc/ibrahim/buildkitd.toml > /dev/null <<'EOF'
[worker.oci]
  enabled = true
  # build steps run at once across all builds — keep it near the host's core count (nproc)
  max-parallelism = 4
  # garbage-collect the local build cache past ~20 GB
  gc = true
  gckeepstorage = 20000

[worker.containerd]
  enabled = false
EOF`}
                  />
                </Step>
                <Step title="Start buildkitd on a private Docker network">
                  <CodeBlock
                    lang="bash"
                    code={`docker network create ibrahim-build
docker volume create buildkitdata
docker run -d --name buildkitd --restart unless-stopped --privileged \\
  --network ibrahim-build \\
  -v buildkitdata:/var/lib/buildkit \\
  -v /etc/ibrahim/buildkitd.toml:/etc/buildkit/buildkitd.toml:ro \\
  moby/buildkit:v0.18.2 --addr tcp://0.0.0.0:1234 --config /etc/buildkit/buildkitd.toml`}
                  />
                  <Callout kind="warning" title="Do not publish port 1234">
                    Plain TCP to buildkitd lets anyone who reaches it run builds as root on that host. The worker never
                    dials buildkitd itself: a short-lived helper container on the build host does, over the{" "}
                    <Kbd>ibrahim-build</Kbd> network. That is why the address is the container name, not the host’s IP.
                  </Callout>
                </Step>
                <Step title="Point the pipeline worker at it">
                  <p>In the worker’s environment (<Kbd>.env</Kbd>, or the <Kbd>env</Kbd> block of its pm2 app):</p>
                  <CodeBlock
                    lang="bash"
                    code={`PIPELINE_IMAGE_BUILDER=buildkit
PIPELINE_BUILDKIT_ADDR=tcp://buildkitd:1234
PIPELINE_BUILDKIT_NETWORK=ibrahim-build
PIPELINE_BUILDKIT_CONCURRENCY=4
PIPELINE_DOCKER_BUILD_SLOTS=1`}
                  />
                  <Callout kind="warning" title="No comments on the same line">
                    Write <Kbd>PIPELINE_IMAGE_BUILDER=buildkit</Kbd>, never{" "}
                    <Kbd>PIPELINE_IMAGE_BUILDER=buildkit # faster</Kbd>. The env loader can keep the comment as part of
                    the value, and the setting is then ignored. Put comments on their own line.
                  </Callout>
                </Step>
                <Step title="Restart the worker">
                  <CodeBlock lang="bash" code={`pm2 restart ibrahim-worker --update-env`} />
                  <p>
                    Applications do not need to be redeployed. The next build of each app uses BuildKit. To try it on one
                    app first, leave <Kbd>PIPELINE_IMAGE_BUILDER=classic</Kbd> and set{" "}
                    <Kbd>builder: buildkit</Kbd> under <Kbd>with</Kbd> on that app’s <Kbd>docker-build</Kbd> step.
                  </p>
                </Step>
              </Steps>

              <DocSubheading id="build-hosts-verify">Check that builds use BuildKit</DocSubheading>
              <p>Open a build’s log. The image step says which builder ran and why:</p>
              <CodeBlock
                lang="text"
                code={`image builder: buildkit (from PIPELINE_IMAGE_BUILDER)     ← BuildKit
image builder: … — building with the classic builder      ← fell back; the reason is on the line`}
              />
              <p>On the build host, see buildkitd’s cache grow (it listens on TCP only, so pass the address):</p>
              <CodeBlock lang="bash" code={`docker exec buildkitd buildctl --addr tcp://127.0.0.1:1234 du`} />
              <p>
                The first BuildKit build of an app logs a cache import <Kbd>not found</Kbd>. That is expected: the cache
                tag <Kbd>:buildcache-buildkit</Kbd> does not exist yet. From the second build, unchanged steps show{" "}
                <Kbd>CACHED</Kbd>.
              </p>

              <DocSubheading id="build-hosts-speed">Monitor build speed</DocSubheading>
              <p>
                Every image build records its builder, time queued, time building, steps run, steps cached and whether it
                spilled or fell back. Read them per builder and per app over a window:
              </p>
              <CodeBlock lang="bash" code={`GET ${API_BASE}/ci/image-builds?from=2026-12-01T00:00:00Z&to=2026-12-19T00:00:00Z`} />
              <DefList
                rows={[
                  ["Queue time high", "Builds wait for a slot. Add slots only if the host has idle CPU and disk; otherwise add a build host."],
                  ["Build time high, few cached steps", <>The cache is not reused. Check <Kbd>.dockerignore</Kbd> and the order of <Kbd>COPY</Kbd> lines in the Dockerfile.</>],
                  ["Fallbacks", "buildkitd did not answer. Check the container is running and on the ibrahim-build network."],
                ]}
              />
              <p>
                Install the <a href="#install-agent" onClick={(e) => { e.preventDefault(); scrollToSection("install-agent"); }} className="text-primary hover:underline">Fleet Agent</a>{" "}
                on each build host so its CPU, memory, disk and load show under <strong>Servers</strong>. Load average per
                core above 1 means the host is oversubscribed and more slots will make every build slower.
              </p>

              <DocSubheading id="build-hosts-concurrency">How many builds at once</DocSubheading>
              <p>
                Every setting below can also be changed in <strong>Settings → Server → Server settings</strong> without a
                restart. A value written in the server’s <Kbd>.env</Kbd> wins there and shows as “set by environment” —
                remove the line to manage it from the page.
              </p>
              <DefList
                rows={[
                  [<Kbd key="c">PIPELINE_BUILDKIT_CONCURRENCY</Kbd>, "Builds that run on one buildkitd at the same time. Start at 2 on a 4-core host, 4 on 8 cores."],
                  [<Kbd key="m">max-parallelism</Kbd>, <>In <Kbd>buildkitd.toml</Kbd>. Build steps across all those builds. Keep it near the core count.</>],
                  [<Kbd key="s">PIPELINE_DOCKER_BUILD_SLOTS</Kbd>, "Classic builds only. Leave at 1."],
                  [<Kbd key="w">PIPELINE_DOCKER_SLOT_WAIT_MS</Kbd>, "How long a build waits for a slot before failing. Default 10 minutes."],
                  [<Kbd key="t">PIPELINE_JOB_TIMEOUT_MS</Kbd>, "Longest a job may run, not counting time queued. Default 15 minutes. Raise it for large monorepo images."],
                ]}
              />
              <Callout kind="tip" title="More slots do not make a busy host faster">
                When a host is already at full CPU or disk, a third or fourth parallel build only stretches every build and
                pushes them past the job timeout. Make each build cheaper first — a <Kbd>.dockerignore</Kbd> that leaves
                out <Kbd>.git</Kbd>, caches and logs, and building only the app you ship in a monorepo — then add a build host.
              </Callout>

              <DocSubheading id="build-hosts-second">Add a second build host</DocSubheading>
              <Callout kind="tip" title="Easiest: add it in Settings → Server → Build hosts">
                A workspace owner can add a host there with its <Kbd>ssh://</Kbd> address and SSH key, press{" "}
                <strong>Test connection</strong>, and save. One worker then places runs across every host in the list — the
                host a project used last while it has a free slot, else the next free one — so no second worker is needed.
                Do steps 1–3 below on the machine first; skip step 4. Raise <strong>Runs per worker</strong> in{" "}
                <strong>Server settings</strong> to the total runs your hosts take.
              </Callout>
              <p>
                Without the registry, one worker drives one build host (its <Kbd>DOCKER_HOST</Kbd>), so a second host gets its
                own worker. Builds are taken from the same queue by whichever worker is free.
              </p>
              <Steps>
                <Step title="Create the machine">
                  <p>Ubuntu 22.04 or 24.04, 4+ cores, a fast SSD (on AWS: gp3) of 100 GB or more. Install Docker:</p>
                  <CodeBlock
                    lang="bash"
                    code={`curl -fsSL https://get.docker.com | sudo sh
sudo tee /etc/docker/daemon.json > /dev/null <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
EOF
sudo systemctl restart docker`}
                  />
                </Step>
                <Step title="Let the control plane in over SSH">
                  <p>Create a user in the <Kbd>docker</Kbd> group and give it the public half of the worker’s SSH key:</p>
                  <CodeBlock
                    lang="bash"
                    code={`sudo useradd -m -s /bin/bash -G docker ibrahim-build
sudo mkdir -p /home/ibrahim-build/.ssh
echo "<public key of the worker's DOCKER_SSH_KEY_PATH>" | sudo tee /home/ibrahim-build/.ssh/authorized_keys
sudo chown -R ibrahim-build: /home/ibrahim-build/.ssh && sudo chmod 600 /home/ibrahim-build/.ssh/authorized_keys`}
                  />
                  <p>Allow port 22 from the control plane only, then test from the control plane:</p>
                  <CodeBlock lang="bash" code={`DOCKER_HOST=ssh://ibrahim-build@<B-IP> docker info --format '{{.ServerVersion}}'`} />
                </Step>
                <Step title="Start buildkitd with its own name">
                  <p>
                    Same config and network as the first host, but name the container <Kbd>buildkitd-b</Kbd>. Slots are
                    counted per address, so two hosts both using <Kbd>tcp://buildkitd:1234</Kbd> would share one set of slots.
                  </p>
                  <CodeBlock
                    lang="bash"
                    code={`docker network create ibrahim-build
docker volume create buildkitdata
docker run -d --name buildkitd-b --restart unless-stopped --privileged \\
  --network ibrahim-build \\
  -v buildkitdata:/var/lib/buildkit \\
  -v /etc/ibrahim/buildkitd.toml:/etc/buildkit/buildkitd.toml:ro \\
  moby/buildkit:v0.18.2 --addr tcp://0.0.0.0:1234 --config /etc/buildkit/buildkitd.toml`}
                  />
                </Step>
                <Step title="Run a second worker for builds only">
                  <p>Add it to <Kbd>ecosystem.config.cjs</Kbd> beside <Kbd>ibrahim-worker</Kbd>:</p>
                  <CodeBlock
                    lang="js"
                    code={`{
  name: "ibrahim-worker-b",
  script: "dist/worker.js",
  args: "--role pipeline",
  env: {
    NODE_ENV: "production",
    DOCKER_HOST: "ssh://ibrahim-build@<B-IP>",
    DOCKER_SSH_KEY_PATH: "/home/ubuntu/.ssh/ibrahim_build",
    PIPELINE_IMAGE_BUILDER: "buildkit",
    PIPELINE_BUILDKIT_ADDR: "tcp://buildkitd-b:1234",
    PIPELINE_BUILDKIT_NETWORK: "ibrahim-build",
    PIPELINE_BUILDKIT_CONCURRENCY: "4",
    DB_POOL_MAX_WORKER: "10",
  },
},`}
                  />
                  <CodeBlock lang="bash" code={`pm2 start ecosystem.config.cjs --only ibrahim-worker-b && pm2 save`} />
                  <p>
                    Values in <Kbd>env</Kbd> win over <Kbd>.env</Kbd>, so the rest (database, Redis, registry) is shared.
                    Every worker opens its own database pool — check the total stays under your database or pooler limit.
                  </p>
                </Step>
              </Steps>
              <Callout kind="note" title="What to expect">
                A build is not pinned to a host: an app can build on A one time and B the next. The first build of each app on
                the new host has a cold local cache, but still imports the shared registry cache, so only that first build is
                slower. “Debug this job” sessions run on the API’s own <Kbd>DOCKER_HOST</Kbd>.
              </Callout>

              <DocSubheading id="build-hosts-cleanup">Clean up old images</DocSubheading>
              <p>
                Build hosts collect base images, leftover containers, job networks and anonymous volumes. Ibrahim does not
                prune them, so add a nightly job on each build host. buildkitd cleans its own cache through{" "}
                <Kbd>gckeepstorage</Kbd>.
              </p>
              <CodeBlock
                lang="bash"
                code={`sudo tee /usr/local/sbin/ibrahim-build-cleanup.sh > /dev/null <<'EOF'
#!/bin/sh
set -eu
docker container prune -f --filter "until=24h"
docker image prune -a -f --filter "until=168h"
# anonymous volumes only — named dependency-cache volumes are kept (never add -a)
docker volume prune -f
docker network prune -f --filter "until=24h"
docker network inspect ibrahim-build >/dev/null 2>&1 || docker network create ibrahim-build
docker builder prune -f --filter "until=168h"
EOF
sudo chmod 755 /usr/local/sbin/ibrahim-build-cleanup.sh

# every day at 03:00 host time — pick an hour with no builds
echo '0 3 * * * root /usr/local/sbin/ibrahim-build-cleanup.sh >> /var/log/ibrahim-build-cleanup.log 2>&1' \\
  | sudo tee /etc/cron.d/ibrahim-build-cleanup`}
              />
              <Callout kind="warning" title="Never prune volumes with -a or --volumes">
                <Kbd>docker volume prune -a</Kbd> and <Kbd>docker system prune --volumes</Kbd> delete the dependency
                caches and can delete <Kbd>buildkitdata</Kbd>. If an app also deploys onto the build host itself from a
                local image tag (no registry), leave the image prune out — it could remove that app’s image.
              </Callout>
            </DocSection>

            <DocSection id="releases" eyebrow="Ship" title="Releases, promotion & rollback">
              <p>
                Every successful build creates a <strong>release</strong>: version, commit, image digest and artifacts.
                Releases never change.
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Promote</strong> — ship the exact release running in staging to production, without rebuilding.</li>
                <li><strong>Rollback</strong> — redeploy the previous release in one click from <strong>Deployments</strong>.</li>
                <li><strong>Where each version runs</strong> — Deployments opens with one lane per environment (dev → staging → production): the release it serves now and the one move, <strong>Promote to …</strong> or <strong>Roll back</strong>. Switch to <strong>Releases</strong> above the history for every release.</li>
                <li><strong>Revoke</strong> — block a bad release from being deployed again. Anything already running is untouched.</li>
                <li><strong>Canary</strong> — on Kubernetes, shift a percentage of traffic and roll back automatically if error rate or latency get worse.</li>
              </ul>
              <DocImage alt="Deployments tab — releases list with Promote and Rollback" src="/docs/releases.webp" file="releases.webp" />
            </DocSection>

            <DocSection id="domains-scaling" eyebrow="Ship" title="Domains, env vars & scaling">
              <DocSubheading>Environment variables & secrets</DocSubheading>
              <p><strong>App → Settings → Environments</strong>. Secrets are stored encrypted. Compare two environments before promoting to spot a missing variable.</p>
              <DocSubheading>Domains</DocSubheading>
              <p><strong>App → Settings → Domains</strong>. Add a domain, point DNS as shown, and Ibrahim checks it and issues SSL. With Cloudflare connected you also see edge traffic and can purge cache for that host.</p>
              <DocSubheading>Scaling</DocSubheading>
              <p><strong>App → Settings → Scaling &amp; storage</strong>. Set a fixed instance count or autoscaling limits, add persistent disks, and see whether the app survives a server failure.</p>
              <DocImage alt="Domains tab with DNS check and certificate status" src="/docs/app-domains.webp" file="app-domains.webp" />
            </DocSection>

            {/* ─── Observe ────────────────────────────────────────────── */}
            <DocSection id="performance" eyebrow="Ship" title="Load testing">
              <p>
                <strong>Load testing</strong> sends simulated visitors at a service and tells you whether it coped. A test is
                saved once and run many times; every run keeps its own copy of the test, so editing a test never rewrites
                an old result.
              </p>
              <Steps>
                <Step title="Approve the destination">
                  A run is refused unless the host is a verified domain of your workspace or an admin approved it in{" "}
                  <strong>Load testing → Advanced → Approved test destinations</strong>. This stops anyone pointing load at a host you do not own.
                </Step>
                <Step title="Build the scenario">
                  <p>
                    <strong>Load testing → Test an app</strong>. Pick the pages, the kind of traffic, how many visitors and your goals; requests, scripts and sign-in are under Advanced setup on the saved test.
                    Import an existing collection from the Endpoint Runner if you have one.
                  </p>
                  <DefList
                    rows={[
                      ["Save values", "Take a value from a response (a token, an id) and use it in later steps as {{name}}."],
                      ["Checks", "Assert on status, body, a header or response time. A failed check is listed by name on the run."],
                      ["Authentication", "Bearer, basic, API key or OAuth2 client credentials — the same editor as the API Client."],
                      ["Test data", "An uploaded CSV; each virtual user takes its own row."],
                      ["Generated values", "{{$uuid}} and friends for unique input on every pass."],
                    ]}
                  />
                </Step>
                <Step title="Shape the load and the goals">
                  <strong>Simulated traffic</strong> ramps virtual users up and down. <strong>Performance goals</strong> sets the thresholds — p95 latency, error
                  rate, requests per second — that decide whether the run passed.
                </Step>
                <Step title="Choose where it runs">
                  The platform’s own Docker host needs no setup. Add your own in{" "}
                  <strong>Load testing → Advanced → Where traffic comes from</strong>: a Docker daemon by address, or a namespace on a connected
                  Kubernetes cluster. <strong>Runs on → Several</strong> splits one run across generators by weight and
                  merges the result.
                </Step>
                <Step title="Run and read it">
                  The run page is live: requests per second, latency percentiles, error share and the mix of status codes.
                  When it ends you get a verdict per pass rule and the failed checks by name.
                </Step>
              </Steps>
              <DocImage alt="Performance run — live charts and verdict" src="/docs/performance-run.webp" file="performance-run.webp" />
              <DocSubheading>See what the load did to the system</DocSubheading>
              <p>
                <strong>What to watch</strong> on a test names an application, a host or a monitored service. The run page
                then shows that system’s traces, error logs and metrics for the run window, and the run appears as a marker
                on its charts. These are shown as happening <em>during</em> the run — not as proof the run caused them.
              </p>
              <DocSubheading>Baselines and regressions</DocSubheading>
              <p>
                Press <strong>Compare future results with this</strong> on a good run. Later runs are compared against it, and the table says
                when the two runs are not like for like (different version, users, generator or environment).
              </p>
              <DocSubheading>Browser journeys</DocSubheading>
              <p>
                Add a <strong>Browser journey</strong> — open, click, type, expect — and a few real browsers repeat it beside
                the requests. The result adds web vitals (LCP, FCP, TTFB, INP, CLS), which you can also use as pass rules.
              </p>
              <DocSubheading>Automate it</DocSubheading>
              <DefList
                rows={[
                  ["In a pipeline", "Add the Performance test step; a failed verdict fails the build."],
                  ["On a schedule", "A workflow with a cron trigger and the loadtest action."],
                  ["As an alert", "Alerts → New alert rule → Performance test: run failures, p95, error rate or a regression."],
                ]}
              />
              <Callout kind="note" title="Limits apply everywhere">
                Caps on users, duration and request rate — tighter for production, which also asks for confirmation — are
                checked on every run, however it was started. A pipeline step or a workflow can only name a saved test; it
                cannot raise a limit.
              </Callout>
            </DocSection>

            <DocSection id="logs-traces" eyebrow="Observe" title="Logs, traces & events">
              <DefList
                rows={[
                  [<Link key="l" href="/logs" className="text-primary hover:underline">Logs</Link>, "Search, histogram, facets and live tail over everything agents and apps send."],
                  [<Link key="t" href="/traces" className="text-primary hover:underline">Traces</Link>, "Request waterfalls, span detail, related logs and a service map."],
                  [<Link key="e" href="/events" className="text-primary hover:underline">Events</Link>, "What the platform recorded — deploys, alert firings, agent restarts, audit entries."],
                ]}
              />
              <Callout>Every search needs a <strong>time range</strong> (up to 7 days for logs and traces, 90 days for events). This keeps queries fast for everyone.</Callout>
              <DocSubheading id="instrument-your-app">Send traces and logs from your app</DocSubheading>
              <p>
                Ibrahim speaks standard <strong>OpenTelemetry</strong>, so any language works. Choose where your app sends,
                then pick your stack.
              </p>
              <OtelExamples />
              <DocImage alt="Logs explorer with histogram and facets" src="/docs/logs-explorer.webp" file="logs-explorer.webp" />
              <DocImage alt="Trace waterfall" src="/docs/trace-waterfall.webp" file="trace-waterfall.webp" />
            </DocSection>

            <DocSection id="services" eyebrow="Observe" title="Service monitoring — Prometheus, PromQL & probes">
              <p>
                <strong>Monitoring → Services</strong> watches anything you run — a website, an API, a database, a host, a
                model. Ibrahim collects its numbers on an interval, charts them, tracks an <strong>SLO</strong> and error
                budget, and alerts when it breaks. You do <strong>not</strong> need Grafana, and you don’t need a Prometheus
                server unless you already have one.
              </p>
              <DocSubheading>Six ways to collect metrics</DocSubheading>
              <DefList
                rows={[
                  ["HTTP probe", "Call a URL every N seconds. Checks status (200, 2xx, 200-299), a word in the body, response time and page size — or read numbers out of a JSON response."],
                  ["Prometheus scrape", "Scrape a /metrics endpoint directly — node_exporter, postgres_exporter, your app’s own exporter. No Prometheus server needed."],
                  ["PromQL", "Query an existing Prometheus, Thanos, Mimir, Cortex or VictoriaMetrics with any PromQL expression."],
                  ["Elasticsearch", "Average a numeric field from an index on a connected Elasticsearch."],
                  ["Telemetry", "Use the logs, traces and metrics Ibrahim already collects for a service.name — no target to reach."],
                  ["Model", "Call volume, errors and latency of a model in the Model Registry."],
                ]}
              />

              <DocSubheading>Start from a template</DocSubheading>
              <p>Templates fill in the metrics and panels for common software, so a new service has a useful dashboard immediately:</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Website uptime",
                  "JSON API endpoint",
                  "HTTP service (RED)",
                  "Host (node_exporter)",
                  "Process runtime",
                  "PostgreSQL",
                  "MySQL",
                  "Redis",
                  "MongoDB",
                  "NGINX",
                  "JVM / Spring Boot (Micrometer)",
                  "Kubernetes workload",
                  "RabbitMQ",
                  "Blackbox uptime probe",
                  "App metrics from Elasticsearch",
                ].map((t) => (
                  <Pill key={t}>{t}</Pill>
                ))}
              </div>

              <DocSubheading>Create a service</DocSubheading>
              <Steps>
                <Step title="Add a service">Monitoring → Services → <strong>Add service</strong>, give it a name and environment.</Step>
                <Step title="Choose a template or a collection type">Enter the URL, pick the auth (none, bearer, basic) and the interval (from 5 seconds).</Step>
                <Step title="Map metrics">
                  Each metric key reads one thing — a series name, a PromQL expression, a field. Name it, choose a unit
                  (%, ms, bytes, ops…) and how to aggregate (avg, sum, min, max, last, p95). The keys{" "}
                  <Kbd>requests</Kbd>, <Kbd>errors</Kbd> and <Kbd>latency</Kbd> power the SLO and status.
                  <p>
                    Not sure what the target exposes? Press <strong>Browse metrics</strong>: Ibrahim reads the target’s own
                    list, grouped by name with its labels. Drag a metric into the mapping — a sensible expression is
                    suggested — and press ▶ on any row to evaluate it against the target right now.
                  </p>
                </Step>
                <Step title="Set the SLO">Targets for p95 latency (ms), error rate (%) and uptime (%).</Step>
                <Step title="Save">The service page shows status, uptime, error budget and panels from 15 minutes to 7 days.</Step>
              </Steps>

              <DocSubheading>Mapping examples</DocSubheading>
              <CodeTabs
                tabs={[
                  {
                    id: "promql",
                    label: "PromQL",
                    blocks: [
                      { title: "Prometheus URL", lang: "text", code: `http://prometheus.internal:9090` },
                      {
                        title: "Metric → expression",
                        lang: "json",
                        code: `{
  "requests": {
    "expr": "sum(rate(http_requests_total{job=\\"orders-api\\"}[5m]))",
    "unit": "ops", "agg": "avg"
  },
  "errors": {
    "expr": "sum(rate(http_requests_total{job=\\"orders-api\\",status=~\\"5..\\"}[5m]))",
    "unit": "ops", "agg": "avg"
  },
  "latency": {
    "expr": "histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{job=\\"orders-api\\"}[5m]))) * 1000",
    "unit": "ms", "agg": "p95"
  },
  "cpu": {
    "expr": "100 * (1 - avg(rate(node_cpu_seconds_total{mode=\\"idle\\"}[5m])))",
    "unit": "percent", "agg": "avg"
  }
}`,
                      },
                    ],
                    note: <>Works the same against Thanos, Mimir, Cortex and VictoriaMetrics — Ibrahim calls their Prometheus-compatible query API.</>,
                  },
                  {
                    id: "prometheus",
                    label: "Prometheus scrape",
                    blocks: [
                      { title: "Exporter URL", lang: "text", code: `http://10.0.0.12:9187/metrics   # postgres_exporter` },
                      {
                        title: "Metric → series name",
                        lang: "json",
                        code: `{
  "connections": { "expr": "pg_stat_database_numbackends", "unit": "count", "agg": "sum" },
  "memory":      { "expr": "process_resident_memory_bytes", "unit": "bytes", "agg": "last" },
  "up":          { "expr": "pg_up", "agg": "last" }
}`,
                      },
                    ],
                    note: <>Ibrahim reads the text exposition format directly, so any exporter works without running Prometheus.</>,
                  },
                  {
                    id: "http",
                    label: "HTTP probe",
                    blocks: [
                      {
                        title: "Check settings",
                        lang: "text",
                        code: `URL             https://shop.example.com/health
Method          GET
Expect status   2xx
Body contains   "ok"
Timeout         10s
Interval        60s`,
                      },
                      {
                        title: "Optional — read business numbers from the JSON body",
                        lang: "json",
                        code: `{
  "latency":      { "expr": "probe.latency_ms", "unit": "ms", "agg": "p95" },
  "queue_depth":  { "expr": "data.queue.pending", "unit": "count", "agg": "last" },
  "orders_today": { "expr": "$.stats.orders.0.total", "unit": "count", "agg": "last" }
}`,
                      },
                    ],
                    note: <>With no mapping, a probe records checks, failures, response time, availability, status code and page size automatically.</>,
                  },
                  {
                    id: "elasticsearch",
                    label: "Elasticsearch",
                    blocks: [
                      { title: "Source", lang: "text", code: `Connection   logs-cluster\nIndex        app-metrics-*\nTime field   @timestamp` },
                      {
                        title: "Metric → numeric field",
                        lang: "json",
                        code: `{
  "latency":  { "expr": "response_time_ms", "unit": "ms", "agg": "p95" },
  "requests": { "expr": "request_count", "unit": "count", "agg": "sum" }
}`,
                      },
                    ],
                  },
                  {
                    id: "telemetry",
                    label: "Telemetry",
                    blocks: [
                      { title: "Service", lang: "text", code: `service.name   payment-service\nenvironment    production` },
                      {
                        title: "Metric → expression over logs, traces or metrics",
                        lang: "json",
                        code: `{
  "requests": { "from": "traces",  "expr": "count()",                    "unit": "count" },
  "errors":   { "from": "logs",    "expr": "rate(severity>=ERROR)",      "unit": "percent" },
  "latency":  { "from": "traces",  "expr": "p95(durationMs)",            "unit": "ms" },
  "cpu":      { "from": "metrics", "expr": "avg(system.cpu.utilization)", "unit": "percent" }
}`,
                      },
                    ],
                    note: <>Services that already send traces appear under <strong>Detected</strong> — promote one and this is filled in for you.</>,
                  },
                ]}
              />
              <DocImage alt="New service — template and collection type" src="/docs/service-new.webp" file="service-new.webp" />
              <DocImage alt="Service detail with SLO, uptime and panels" src="/docs/service-slo.webp" file="service-slo.webp" />
              <Callout kind="tip">Every service metric can drive an alert rule — open the service and press <strong>New alert rule</strong>.</Callout>
            </DocSection>

            <DocSection id="real-users" eyebrow="Observe" title="Real users — what visitors of your app experienced">
              <p>
                Real-user monitoring (RUM) answers an ops question: <em>is the app slow or broken for the people using it,
                since which deploy, and which backend request caused it?</em> A small script (<code className="font-mono text-xs">rum.js</code>,
                under 5 KB) in your pages sends page views, errors, Web Vitals and slow requests to Ibrahim. Open it from{" "}
                the app’s sidebar, <strong>Monitoring → Real users</strong>; its pages are tabs inside that one entry
                (Overview · Sessions · Pages · Errors · Visitors). <strong>Monitoring → Real users</strong> in the main
                sidebar compares every app side by side. It is listed for web and static apps (and container apps once
                they have a key), not for APIs or workers.
              </p>
              <Steps>
                <Step title="Create a key">
                  The app’s <strong>Settings → RUM setup → Create key</strong>. List the origins your site is served from (for example{" "}
                  <code className="font-mono text-xs">https://shop.example.com</code>). The key starts with{" "}
                  <code className="font-mono text-xs">rum_</code>; it is public by design — it can only send data, only for this
                  app, and only from those origins.
                </Step>
                <Step title="Paste the snippet">
                  <p>Into every page&apos;s <code className="font-mono text-xs">&lt;head&gt;</code> — the RUM setup page fills in your key and endpoint:</p>
                  <CodeBlock
                    lang="html"
                    code={`<script src="https://<ibrahim>/rum/rum.js" defer
  data-key="rum_…"
  data-endpoint="https://<ingest host>"
  data-env="production"
  data-version="$IBRAHIM_SHA"></script>`}
                  />
                </Step>
                <Step title="Stamp the version">
                  Set <code className="font-mono text-xs">data-version</code> to the commit sha or release version you deploy.
                  That is what draws deploy markers on the charts and tells you “users first ran it 4 min after the deploy”.
                </Step>
                <Step title="Open Overview">Sessions, error rate and Web Vitals p75 appear within a minute of the first visit.</Step>
              </Steps>
              <DefList
                rows={[
                  ["Overview", "Sessions, page views, share of sessions with an error, Web Vitals p75, deploy markers, slowest page loads."],
                  ["Sessions", "Filter by has error, slow LCP, signed-in user, page or recorded. One session opens as a timeline of views, clicks, errors and slow requests."],
                  ["Pages", "Views, time on page, errors and LCP / INP / CLS per page."],
                  ["Errors", "Grouped by message, newest stack, and the session each one happened in."],
                  ["Visitors", "Sessions, page views, bounce, referrers, devices, countries — the fifth tab under Real users."],
                ]}
              />
              <DocSubheading>Configure in code</DocSubheading>
              <CodeBlock
                lang="html"
                code={`<script src="https://<ibrahim>/rum/rum.js"></script>
<script>
  Rum.init({
    key: "rum_…",
    endpoint: "https://<ingest host>",
    env: "production",
    version: "1.4.2",
    sampleRate: 1,                          // share of sessions kept (whole sessions only)
    traceOrigins: ["https://api.example.com"], // traceparent added to these requests only
  });
  Rum.identify(user.id);                    // after sign-in — support can find this person's sessions
  Rum.track("checkout_submit", { plan: "pro" });
</script>`}
              />
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Clicks</strong> — add <code className="font-mono text-xs">data-rum-name=&quot;checkout&quot;</code> to an element to record clicks on it. Nothing else is recorded; button text never is.</li>
                <li><strong>Backend trace</strong> — requests to <code className="font-mono text-xs">traceOrigins</code> carry a <code className="font-mono text-xs">traceparent</code> header, so a slow request links to its trace. Your API&apos;s CORS must allow that header.</li>
                <li><strong>Page load → trace</strong> — have the server that renders the HTML send <code className="font-mono text-xs">Server-Timing: traceparent;desc=&quot;00-&lt;trace&gt;-&lt;span&gt;-01&quot;</code>. Overview → Slowest page loads then opens the backend trace in one click.</li>
                <li><strong>Support</strong> — a report filed through the support widget carries the RUM session, so the case links to what the user did.</li>
              </ul>
              <DocSubheading>Privacy</DocSubheading>
              <ul className="list-disc space-y-1 pl-5">
                <li>No cookie, no <code className="font-mono text-xs">localStorage</code>, no cross-visit id. The session lives in <code className="font-mono text-xs">sessionStorage</code> and ends with the tab, after 30 minutes idle or 4 hours.</li>
                <li>Query strings are dropped except <code className="font-mono text-xs">utm_*</code>; ids, emails and tokens in paths become <code className="font-mono text-xs">:id</code>; emails, JWTs and card numbers in text are replaced — in the browser and again on the server.</li>
                <li>IP addresses are only used, truncated, for rate limiting and are never stored. Country comes from your CDN header when there is one.</li>
                <li>Bots are counted, not stored. Data is kept 30 days.</li>
              </ul>
              <Callout kind="warning" title="Consent">
                If your visitors must consent before analytics run (for example EU visitors), load <code className="font-mono text-xs">rum.js</code> only after they agree.
              </Callout>
              <Callout kind="note">
                RUM is for ops and engineering. Funnels, retention, revenue and A/B tests are product analytics — use a dedicated tool for those.{" "}
                <code className="font-mono text-xs">Rum.getSessionId()</code> lets that tool store our session id beside its own events.
              </Callout>
              <DocImage alt="Real users overview — sessions, errors, Web Vitals and deploy markers" file="rum-overview.webp" />
              <DocImage alt="One real-user session — timeline beside the replay" file="rum-session.webp" />
            </DocSection>

            <DocSection id="session-replay" eyebrow="Observe" title="Session replay">
              <p>
                Replay shows what a user saw when something broke — the page, the clicks, the scroll — beside the session&apos;s
                timeline, the two moving together. It is <strong>off by default</strong>, per application.
              </p>
              <Steps>
                <Step title="Turn it on">
                  The app’s <strong>Settings → RUM setup → Session replay</strong> (admin). Needs object storage configured on the platform.
                </Step>
                <Step title="Choose how much to record">
                  <strong>Full sessions</strong> — a share of all sessions (default 0%). <strong>On error</strong> — the rest keep the
                  last 30–60 s in memory and upload it only if an error happens (default 10%). On-error gets you the minute before the failure without recording everyone.
                </Step>
                <Step title="Choose who may watch">Admins only by default, or editors too. Every viewing is audited.</Step>
              </Steps>
              <DefList
                rows={[
                  ["Masked by default", "All text and every input value is masked in the browser — it never leaves the device. Images, video, canvas and iframes show as empty boxes."],
                  ["Unmask on purpose", <>Allow unmasking in settings, then mark regions with <code className="font-mono text-xs">data-rum-unmask</code>. Passwords, card fields and one-time codes are never unmasked.</>],
                  ["Block a region", <>Add <code className="font-mono text-xs">data-rum-block</code> to show it as an empty box.</>],
                  ["Opt a page out", <><code className="font-mono text-xs">data-replay=&quot;off&quot;</code> on the script tag. A page can only turn replay off, never on.</>],
                  ["Limits", "A recording stops at 30 minutes or 20 MB; per app 2,000 recorded sessions and 5 GB a day. Recordings are kept 30 days."],
                  ["Safe to watch", "The player runs the recording with scripts blocked and no network — a recorded page can never run code in Ibrahim."],
                ]}
              />
              <CodeBlock
                lang="html"
                code={`<h1 data-rum-unmask>Order history</h1>   <!-- shown as written -->
<div data-rum-block>…</div>                <!-- an empty box -->`}
              />
              <Callout kind="tip">In <strong>Sessions</strong>, filter <strong>Recorded</strong> to see only sessions with a replay. A missing piece of a recording shows as a gap on the scrubber, never filled in.</Callout>
            </DocSection>

            <DocSection id="alerts" eyebrow="Observe" title="Alerts & incidents">
              <p><strong>Alerts → New alert rule</strong>, then pick what to watch:</p>
              <DefList
                rows={[
                  ["Services", "Error rate, latency, uptime of a monitored service."],
                  ["Applications", "The same, for the service an application is bound to."],
                  ["Logs", "Count of matching log lines — including “logs went quiet”."],
                  ["Traces", "Error spans, error rate, p95/p99 latency."],
                  ["Business metric", "A number from a dataset, e.g. orders per hour."],
                  ["Other rules", "Combine rules that already exist — fire when all (or any) of them fire."],
                  ["Performance test", "A test’s runs failing, or its latest p95, error rate or regression against the baseline."],
                  ["CI health", "Builds failing, jobs turning broken or flaky, runners queueing, jobs getting slower."],
                  ["Deployments", "A deploy failed, was rolled back, or is stuck."],
                  ["Real users", "Visitors hitting errors, a Web Vital getting slow, traffic dropping."],
                  ["Kubernetes", "Clusters unreachable, nodes not ready, crashlooping pods, unavailable replicas, expiring certificates."],
                  ["Backups", "A host backup is overdue or failing."],
                ]}
              />
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Warn earlier</strong> — a softer threshold that notifies before the real one.</li>
                <li><strong>Channels</strong> — email, Telegram, Slack, Teams, WhatsApp, PagerDuty; with escalation steps.</li>
                <li><strong>Open an incident</strong> — firing creates an incident in <strong>Incidents</strong> with a timeline, and repeat firings add to it.</li>
                <li><strong>Also open in…</strong> — open the incident in Jira, Notion or ClickUp too. One record per incident, never one per alert; repeat firings become a comment.</li>
                <li>From the alert table you can <strong>acknowledge</strong> or <strong>silence</strong> a firing alert.</li>
              </ul>
              <Callout kind="tip">In Logs press <strong>Alert on this search</strong>, in Traces <strong>Alert on these spans</strong>, to turn the current query into a rule.</Callout>
              <DocImage alt="New alert rule sheet" src="/docs/alert-rule.webp" file="alert-rule.webp" />
            </DocSection>

            <DocSection id="alerts-delivery" eyebrow="Observe" title="Alerts for CI/CD & applications">
              <p>
                Three rule kinds watch the path from commit to user: <strong>CI health</strong> (did it build),{" "}
                <strong>Deployments</strong> (did it ship) and <strong>Real users</strong> (do people see it working). Each reads
                the same rows its page draws from, so a rule never disagrees with the screen. Start from{" "}
                <strong>Alerts → New alert rule</strong> and pick the kind.
              </p>

              <DocSubheading>CI health</DocSubheading>
              <p>Scope to one pipeline or one job, or leave it open for every build; window from 1 hour to 14 days.</p>
              <DefList
                rows={[
                  ["Success rate below", "Share of finished job executions that passed (canceled ones don’t count). Default < 90%."],
                  ["Failed executions", "Jobs that ended in an error. A quiet window is a real 0. Default > 0."],
                  ["Broken or flaky jobs", "Jobs whose health is broken, flaky, degraded or a possible flake — pick which. Default > 0."],
                  ["p95 queue time", "How long builds waited for a runner. Default > 120 s."],
                  ["Slower than before", "Median job duration against the window just before it. Default > 20%."],
                ]}
              />
              <Callout kind="tip">On <strong>CI</strong>, open a job and press <strong>Alert on this job</strong> to start a broken-or-flaky rule for it.</Callout>

              <DocSubheading>Deployments</DocSubheading>
              <p>Scope to one application and/or one environment, or leave both open to watch every deploy.</p>
              <DefList
                rows={[
                  ["A deployment failed", "Deploys that ended failed or unhealthy in the window (15 min – 24 h). Fires on the first one."],
                  ["A deployment was rolled back", "Rollbacks in the window — by hand or automatic (canary, health check)."],
                  ["A deployment is stuck", "Deploys still pending or in progress after N minutes (5 – 1440, default 30)."],
                ]}
              />
              <p>Deploy rules are critical and checked every minute by default — a failed deploy is news at once.</p>

              <DocSubheading>Real users</DocSubheading>
              <p>
                One rule watches one application. Optionally narrow by RUM environment or version (the values your snippet sends).
                Windows are up to 24 hours.
              </p>
              <DefList
                rows={[
                  ["Sessions hitting an error", "Share of sessions that saw a JavaScript error, 0–100. Below the minimum sessions (default 20) the rule has no answer instead of reading 0%."],
                  ["Errors", "JavaScript errors in the window. 0 is a real answer."],
                  ["A Web Vital got slow", "p75 of LCP, INP, CLS, FCP or TTFB — the number Google’s thresholds use. Default LCP > 4000 ms."],
                  ["Traffic dropped", "% fewer sessions than the window before (60 = 60% fewer). Write it as “> 50”, not “< -50”."],
                ]}
              />
              <Callout kind="note">
                “No answer” is not “fine”: a window too thin to judge, or a store that timed out, is reported as an evaluation
                error on the rule rather than a quiet 0.
              </Callout>

              <DocSubheading>Real users in canary deploys</DocSubheading>
              <p>
                With canary analysis on, the real-user error rate and INP / LCP p75 of the new version are compared with the other versions
                live in the same hold. Real users can only <strong>fail</strong> a canary step — a quiet site with too few
                browsers on the canary is logged and the rollout continues.
              </p>
              <DocImage alt="New alert rule — CI health, Deployments and Real users" src="/docs/alert-rule-delivery.webp" file="alert-rule-delivery.webp" />
            </DocSection>

            <DocSection id="auto-fix" eyebrow="Observe" title="Auto-Fix">
              <p>
                Auto-Fix runs a remediation when a condition is met — restart a service, clear a disk, scale up. Every run
                is logged with what triggered it and what it did. Open <strong>Auto-Fix</strong> from the app launcher
                (the grid icon in the top bar).
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Policies</strong> — trigger + action + limits on how often it may run.</li>
                <li><strong>Maintenance windows</strong> — pause automation during planned work.</li>
                <li><strong>Kill switch</strong> — stops all automation in the workspace immediately.</li>
              </ul>
              <DocImage alt="Auto-Fix policies and execution log" src="/docs/auto-fix.webp" file="auto-fix.webp" />
            </DocSection>

            {/* ─── Automate ───────────────────────────────────────────── */}
            <DocSection id="workflows" eyebrow="Automate" title="Workflows">
              <p>
                Workflows are graphs of tasks. Build one on the canvas or in YAML (<strong>Code</strong> tab) — both stay
                in sync. Start from a template or import from Airflow / Prefect.
              </p>
              <DefList
                rows={[
                  ["Triggers", "Schedule (cron), webhook, alert firing, support case event, another workflow finishing."],
                  ["Task kinds", "Script, HTTP, SQL transform, model question, container, sensor, subworkflow, report digest, tracker (create / comment / set status / publish postmortem), performance test…"],
                  ["Runs on", "The platform, a Fleet Agent host, a Kubernetes Job or Docker."],
                  ["Reliability", "Per-task retry, resume from a failed task, skip or mark success, SLA alerts."],
                  ["Scale", "Fan out over a list, concurrency pools, backfill a date range."],
                ]}
              />
              <p>Open <strong>Workflows → Runs</strong> to follow a run live: the graph, a Gantt chart and each task’s logs.</p>
              <DocSubheading>What teams build with workflows</DocSubheading>
              <DefList
                rows={[
                  ["ETL & reporting", "Pull from a database or API, transform with SQL, write a dataset, email a digest."],
                  ["Feature extraction", "Scheduled SQL / Python tasks that produce feature sets — see Feature Store."],
                  ["Model training", "Train in a container or Kubernetes Job, evaluate, register the new model version."],
                  ["AI steps", "Ask a registered model to classify or summarize, then branch on the answer."],
                  ["Ops automation", "React to an alert or a support case: gather context, notify, open a ticket."],
                ]}
              />
              <DocImage alt="Workflow builder canvas" src="/docs/workflow-builder.webp" file="workflow-builder.webp" />
              <DocImage alt="Workflow run detail with Gantt" file="workflow-run.webp" />
            </DocSection>

            <DocSection id="state-machines" eyebrow="Automate" title="State machines">
              <p>
                Model long-lived processes — an order, an approval, an onboarding — as states and transitions. Define the
                machine visually, then create instances and move them through it via the API or workflows.
              </p>
              <DocImage alt="State machine editor" src="/docs/state-machine.webp" file="state-machine.webp" />
            </DocSection>

            {/* ─── Analyze ────────────────────────────────────────────── */}
            <DocSection id="datasets" eyebrow="Analyze" title="Datasets">
              <p>A dataset is the data a chart reads. Create one in <strong>Datasets → New dataset</strong> from:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>a table or SQL query on a connection,</li>
                <li>an uploaded CSV, Excel or Parquet file,</li>
                <li>a file in S3 / R2 / MinIO, or a Google Drive sheet.</li>
              </ul>
              <p>
                Press <strong>Preview</strong> and the columns are detected for you. In <strong>Fields</strong>, rename
                them, mark metrics, add calculated fields and join other datasets — even from a different source.
              </p>
              <DocImage alt="Dataset editor — fields and preview" src="/docs/dataset-fields.webp" file="dataset-fields.webp" />
            </DocSection>

            <DocSection id="visualizations" eyebrow="Analyze" title="Visualizations">
              <p>
                A visualization is one saved chart. Build it in <strong>Charts → New visualization</strong> (app launcher), keep it in the
                gallery, and reuse it on as many dashboards as you like.
              </p>
              <Steps>
                <Step title="Pick the data">
                  A saved <strong>dataset</strong>, a <strong>custom query</strong> against a connection, or a{" "}
                  <strong>Platform</strong> rollup that charts Ibrahim itself (services, apps, fleet, workflows).
                </Step>
                <Step title="Pick a form">The builder only offers forms that fit the fields you chose.</Step>
                <Step title="Map fields and style">X / Y axes, series, aggregation, legend, labels, colours and number format.</Step>
                <Step title="Save">It appears in the gallery and in a dashboard’s <strong>Add panel → Saved visualization</strong>.</Step>
              </Steps>
              <DefList
                rows={[
                  ["Charts", "Line · Area · Bar · Stacked bar · Combo · Pie · Donut · Scatter · Radar · Radial · Treemap · Funnel · Heatmap"],
                  ["Numbers & tables", "KPI · Gauge · Table · Pivot · Leaderboard"],
                  ["Relationships", "Graph — nodes and links, opened full-screen in Relationship Graph"],
                  ["Layout", "Text · Image · Divider · Embed (another https page)"],
                ]}
              />
              <DocImage alt="Visualization builder — data, form and fields" src="/docs/viz-builder.webp" file="viz-builder.webp" />
              <DocImage alt="Visualization gallery" src="/docs/viz-gallery.webp" file="viz-gallery.webp" />
            </DocSection>

            <DocSection id="dashboards" eyebrow="Analyze" title="Dashboards">
              <Steps>
                <Step title="Create a dashboard">
                  <p><strong>Dashboards → New dashboard</strong> — blank, from a template (Sales, DevOps, SaaS…), or described in a sentence for the AI to draft.</p>
                </Step>
                <Step title="Add panels">
                  <p>Press <strong>Edit → Add panel</strong>. Charts, KPI, gauge, table, pivot, text, image — or <strong>Platform</strong> panels that chart Ibrahim itself (services, apps, fleet, workflows).</p>
                </Step>
                <Step title="Arrange">Drag, resize, duplicate and lock panels. Undo / redo work as expected; changes save automatically.</Step>
                <Step title="Add filters and pages">A filter bar, click-to-filter between charts, drill-down and multiple pages.</Step>
              </Steps>
              <Callout kind="tip">Want a dashboard as your home screen? On the dashboard card choose <strong>Set as first page</strong>.</Callout>
              <DocImage alt="Dashboard studio in edit mode" src="/docs/dashboard-studio.webp" file="dashboard-studio.webp" />
            </DocSection>

            <DocSection id="sharing" eyebrow="Analyze" title="Sharing, embedding & access">
              <DefList
                rows={[
                  ["People", "Share with specific members. A share can only narrow what their role already allows."],
                  ["Public link", "Anyone with the link can view. Not available for datasets with access policies."],
                  ["Embed", "Put a dashboard in your own product with a signed token and pinned filters."],
                  ["History", "Snapshot, publish, compare versions and roll back."],
                ]}
              />
              <p>
                <strong>Dataset → Access</strong> adds row filters and hides sensitive columns per role, user or embed —
                e.g. each customer sees only their own rows.
              </p>
              <DocImage alt="Share dialog — People, Public link, Embed" src="/docs/dashboard-share.webp" file="dashboard-share.webp" />
            </DocSection>

            {/* ─── Machine learning ───────────────────────────────────── */}
            <DocSection id="models" eyebrow="Machine learning" title="Model Registry">
              <p>
                One registry for every model your team uses — hosted LLMs, self-hosted models, and your own trained files —
                with versions, stages and governance.
              </p>
              <DefList
                rows={[
                  ["External provider", "OpenAI · Anthropic · Gemini · Azure OpenAI · Bedrock · Vertex · Mistral · Groq · Together · OpenRouter · DeepSeek · xAI · Cohere · Hugging Face · Replicate"],
                  ["Self-hosted", "Ollama, or any OpenAI-compatible endpoint (vLLM, LM Studio, LiteLLM, TGI) with your own base URL"],
                  ["Your own file", "Upload a model file, or point to a path — ONNX, PyTorch, TensorFlow, scikit-learn, XGBoost, LightGBM, custom Python"],
                ]}
              />
              <Steps>
                <Step title="Register">Models → <strong>New</strong>. Choose the source, then <strong>Test</strong> — for a provider it lists the models your key can reach.</Step>
                <Step title="Describe it">Inputs and outputs, framework, container image, git commit, training dataset and run, evaluation metrics.</Step>
                <Step title="Move through stages">development → validation → staging → production → archived. Each <strong>version</strong> keeps its own metadata.</Step>
                <Step title="Govern">Record risk level, security scan status and a deployment policy (manual approval, allow staging, allow production).</Step>
                <Step title="Use it">Call it from its API panel, from a workflow’s <strong>Model</strong> task, or as the AI assistant’s model.</Step>
              </Steps>
              <Callout kind="tip" title="Monitor a model like a service">
                Press <strong>Monitor this model</strong> to create a monitored service with its request count, error rate and
                latency — then add SLOs and alerts.
              </Callout>
              <DocImage alt="Model Registry list with stages" src="/docs/models-list.webp" file="models-list.webp" />
              <DocImage alt="New model — choose a source" src="/docs/models-new.webp" file="models-new.webp" />
            </DocSection>

            <DocSection id="feature-store" eyebrow="Machine learning" title="Feature extraction & Feature Store">
              <p>
                Features are built with the tools you already have: a <strong>workflow</strong> reads raw data, transforms it
                and writes the result as a <strong>dataset</strong>. The Feature Store lists those feature sets and the
                workflows that materialize them.
              </p>
              <Steps>
                <Step title="Write the extraction">A workflow with a <strong>SQL transform</strong> or <strong>script</strong> task (Python, Node) — for example per-customer order counts and average basket value.</Step>
                <Step title="Schedule it">A cron trigger keeps the features fresh; use <strong>Backfill</strong> to compute history.</Step>
                <Step title="Find it">Its output shows up in <strong>Feature Store</strong> as a candidate feature set, linked to the workflow that produced it.</Step>
              </Steps>
              <CodeBlock
                lang="sql"
                code={`-- sql_transform task: customer features
SELECT customer_id,
       count(*)                                   AS orders_90d,
       avg(total_amount)                          AS avg_basket,
       max(created_at)                            AS last_order_at,
       sum(CASE WHEN refunded THEN 1 ELSE 0 END)  AS refunds_90d
FROM orders
WHERE created_at > now() - interval '90 days'
GROUP BY customer_id;`}
              />
              <Callout kind="note">The Feature Store is a catalog of feature sets and their lineage. Online feature serving is not part of it yet.</Callout>
              <DocImage alt="Feature Store — candidate feature sets" src="/docs/feature-store.webp" file="feature-store.webp" />
            </DocSection>

            <DocSection id="experiments-training" eyebrow="Machine learning" title="Experiments & Training Jobs">
              <p>
                Training runs as a workflow, so it gets retries, schedules, logs and resource pools for free. Run the
                training step on a Fleet Agent host, a Kubernetes Job or a container with the GPU and memory it needs.
              </p>
              <DefList
                rows={[
                  ["Training Jobs", "Workflows that train models — their recent runs, the datasets they read, and which registry models record that training lineage."],
                  ["Experiments", "Experiment workflows and their runs next to the models they produced, so you can see what was tried and what came out."],
                ]}
              />
              <p>
                A typical pipeline: <strong>extract features</strong> → <strong>train</strong> (container task) →{" "}
                <strong>evaluate</strong> → <strong>register a new model version</strong> with its metrics and the run id.
              </p>
              <DocImage alt="Training Jobs — workflow-backed jobs and lineage" src="/docs/training-jobs.webp" file="training-jobs.webp" />
              <DocImage alt="Experiments — runs and linked models" src="/docs/experiments.webp" file="experiments.webp" />
            </DocSection>

            {/* ─── Infrastructure ─────────────────────────────────────── */}
            <DocSection id="fleet" eyebrow="Infrastructure" title="Servers">
              <p>
                <strong>Servers</strong> lists every host running the Fleet Agent. Click one to open its page; its views
                are listed in the sidebar:
              </p>
              <DefList
                rows={[
                  ["Overview", "CPU, memory, disk, load per core, containers and top processes, plus a headroom verdict."],
                  ["Observe", "Metrics · Logs · Collectors (which logs to collect, OTLP receive and trace sampling)."],
                  ["Operate", "Commands · Terminal · Files — browser shell and file transfer only if enabled on the agent."],
                  ["Host", "Web (sites and HTTPS) · Software · Processes · Backups."],
                  ["Configure", "Policy (what the agent may do) · Security (hardening checklist) · Priority · Agent."],
                ]}
              />
              <p><strong>Servers → Updates</strong> upgrades agents in stages with automatic rollback if a new version misbehaves.</p>
              <DocImage alt="Server — Overview workload" src="/docs/node-workload.webp" file="node-workload.webp" />
            </DocSection>

            <DocSection id="kubernetes" eyebrow="Infrastructure" title="Kubernetes">
              <p>
                <strong>Kubernetes → Connect cluster</strong> with a kubeconfig. The sidebar lists Overview · Workloads · Clusters · Traffic · Changes; press <Kbd>/</Kbd> to search every cluster. Browse workloads across clusters, compare them,
                search every cluster at once, run operations (scale, restart), manage access and open a pod shell.
              </p>
              <DocImage alt="Cluster detail — resources" src="/docs/k8s-cluster.webp" file="k8s-cluster.webp" />
              <DocSubheading>Get a cluster ready</DocSubheading>
              <p>
                Open a cluster: <strong>Summary → Setup</strong> is a checklist — namespace, ingress controller (Traefik), HTTPS, image pull
                secret — each with a <strong>Fix</strong> button. A fix opens a preview you confirm; nothing is installed
                silently. Set the workspace’s <strong>Container registry</strong> in Settings, and each deploy target can
                choose its ingress class and HTTPS mode. No kubeconfig yet? <strong>New target → Generate setup script</strong>.
              </p>
              <DocSubheading>Change things safely</DocSubheading>
              <DefList
                rows={[
                  ["Apply manifest", "Paste YAML. The preview is the cluster’s own dry run with a diff; the real apply refuses if anything changed since the preview."],
                  ["Edit YAML / Edit", "Change a live object as YAML, or an Ingress, Service or NetworkPolicy as a form. Secret values are masked."],
                  ["Create", "Wizards that write the YAML for you and hand it to the same preview."],
                  ["Helm", "Add chart repositories, then install, upgrade, roll back or uninstall a release — with the same dry-run diff. Matches what helm list shows."],
                ]}
              />
              <DocSubheading>See why traffic does not arrive</DocSubheading>
              <p>
                <strong>Traffic</strong> (a cluster’s Traffic view, or Kubernetes → Traffic for every cluster) draws each route as one line: route → Service → endpoints → pods → nodes.
                The broken hop is named — a selector label that does not match, a pod that cannot pull its image, a failing
                readiness probe — along with route conflicts, certificate status and cluster DNS health.
              </p>
              <DocSubheading>Nodes and upgrades</DocSubheading>
              <p>
                A cluster’s <strong>Infrastructure</strong> view groups nodes into pools, shows requested capacity against what is allocatable, and
                runs an upgrade preflight (version skew, disruption budgets, room to drain). It prints the exact commands
                for your distribution — Ibrahim does not upgrade or scale a cluster for you. Labels and taints can be edited.
              </p>
              <DocSubheading>Blueprints</DocSubheading>
              <p>
                <strong>Kubernetes → Changes → Blueprints</strong> declares what every cluster should run — charts with a pinned
                version and the values that must hold. Assign clusters and see each one as in sync, drifted or missing.
                Saving a blueprint installs nothing; you install from the plan it gives you.
              </p>
            </DocSection>

            <DocSection id="cloud-cost" eyebrow="Infrastructure" title="Cloud & cost">
              <p>
                <strong>Cloud</strong> connects AWS, Azure, GCP, DigitalOcean and others (the <strong>Accounts</strong> button) to
                list live resources. Pick the account once in the top bar; the tabs are Overview · Costs · Resources ·
                Architecture · Plan.{" "}
                <strong>Costs</strong> shows server estimates and the provider bill: drill into any service, compare with the
                previous period, and see credits, commitments and anomalies.
              </p>
              <p><strong>Analyze this bill</strong> asks the AI for a written explanation — it only cites services and resources that really exist on your bill.</p>
              <DocImage alt="Cloud cost breakdown" src="/docs/cloud-cost.webp" file="cloud-cost.webp" />
            </DocSection>

            <DocSection id="cloudflare" eyebrow="Infrastructure" title="Cloudflare">
              <p>
                Connect a Cloudflare account in <strong>Settings → Integrations → Cloud</strong> (<strong>Connect with Cloudflare</strong> or an API token). <strong>Cloudflare</strong> then appears under Infrastructure in the sidebar. Then manage zones: DNS records, SSL,
                cache and settings, analytics, threats and firewall rules. Risky changes (a catch-all block, purge
                everything) always ask for confirmation.
              </p>
              <DocImage alt="Cloudflare zone — Analytics tab" src="/docs/cloudflare-zone.webp" file="cloudflare-zone.webp" />
            </DocSection>

            {/* ─── APIs ───────────────────────────────────────────────── */}
            <DocSection id="api-catalog" eyebrow="APIs" title="API Catalog">
              <p>
                One searchable home for every API your team owns, whatever format its specification is written in.
              </p>
              <DefList
                rows={[
                  ["Formats", "OpenAPI (REST) · AsyncAPI (events) · GraphQL · Protobuf (gRPC) · TypeSpec"],
                  ["Import", "Upload or paste a spec, or link a file in a GitHub / GitLab repository and resync when it changes."],
                  ["Versions", "Every import is a version. Promote the one that is current; older ones stay readable."],
                  ["Browse", "Endpoints, request / response schemas and examples, grouped by the spec’s own tags."],
                  ["Try it", "Send a real request from the docs page — parameters and body are pre-filled from the spec."],
                  ["Add to collection", "Save one operation, or the whole API, into the API Client."],
                ]}
              />
              <DocImage alt="API Catalog list" src="/docs/api-catalog.webp" file="api-catalog.webp" />
              <DocImage alt="API detail — endpoints and Try it" src="/docs/api-catalog-try-it.webp" file="api-catalog-try-it.webp" />
            </DocSection>

            <DocSection id="api-client" eyebrow="APIs" title="API Client">
              <p>A Postman-style client built in. Organise requests into <strong>collections</strong> and folders, and share a collection with teammates.</p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Params, headers, auth</strong> — bearer, basic, API key.</li>
                <li><strong>Body</strong> — JSON, form-data (multipart), x-www-form-urlencoded, raw text, XML.</li>
                <li><strong>Variables</strong> — write <Kbd>{"{{base_url}}"}</Kbd> once and switch environments.</li>
                <li><strong>Send from browser or server</strong> — use the server when the target blocks browsers with CORS.</li>
                <li><strong>Import Postman collection</strong> — from the <strong>+</strong> menu beside API in the sidebar.</li>
              </ul>
              <DocImage alt="API Client with request and response" src="/docs/api-client.webp" file="api-client.webp" />
              <Callout>
                Sending from the server to a private or local host? Allow it first in <strong>Settings → Server egress</strong>.
              </Callout>
            </DocSection>

            <DocSection id="api-runner" eyebrow="APIs" title="Environments & Endpoint Runner">
              <DocSubheading>Environments</DocSubheading>
              <p>
                Sets of variables — <Kbd>base_url</Kbd>, <Kbd>token</Kbd>, <Kbd>tenant_id</Kbd> — for local, staging and
                production. Requests reference them as <Kbd>{"{{name}}"}</Kbd>.
              </p>
              <DocSubheading>Endpoint Runner</DocSubheading>
              <p>
                Pick one saved request and fire it many times. Each iteration can carry its own params, headers, body and
                data variables. Run one after another or with a concurrency pool for a quick load test, add a delay, and
                stop on the first failure.
              </p>
              <DocImage alt="Endpoint Runner results per iteration" src="/docs/api-runner.webp" file="api-runner.webp" />
            </DocSection>

            <DocSection id="mock-servers" eyebrow="APIs" title="Mock servers & SQL endpoints">
              <p>
                Create a <strong>mock server</strong> so the frontend can build against an API that does not exist yet — or
                turn a route into a <strong>real endpoint backed by a SQL query</strong>, without writing a backend.
              </p>
              <DocSubheading>Mock route</DocSubheading>
              <p>
                Define the path (<Kbd>/api/users/:id</Kbd>), method, status, headers and a response body. The body can echo
                what the caller sent, and a route can reject calls missing a required parameter.
              </p>
              <CodeBlock
                lang="json"
                code={`{
  "id": "{{path.id}}",
  "search": "{{query.q}}",
  "name": "{{body.user.name}}",
  "status": "active"
}`}
              />
              <DocSubheading>SQL endpoint</DocSubheading>
              <p>
                Switch the route to <strong>SQL endpoint</strong> (or <strong>+ → New SQL API</strong> in the sidebar), choose a connection and write a query. Each{" "}
                <Kbd>{"{{name}}"}</Kbd> is bound from the query string, path or body — always as a parameter, never pasted
                into the SQL. Add auth, caching and CORS, then deploy.
              </p>
              <CodeBlock
                lang="sql"
                code={`-- GET /customers?country=MY
SELECT id, email, created_at
FROM customers
WHERE country = {{country}}
ORDER BY created_at DESC
LIMIT 50;`}
              />
              <DocImage alt="Mock server route editor" src="/docs/mock-route.webp" file="mock-route.webp" />
              <DocImage alt="SQL endpoint editor — connection, query, auth, cache" src="/docs/sql-endpoint.webp" file="sql-endpoint.webp" />
            </DocSection>

            {/* ─── More tools ─────────────────────────────────────────── */}
            <DocSection id="assistant" eyebrow="More tools" title="AI assistant">
              <p>
                The assistant answers questions about your workspace using read-only tools — logs, traces, alerts, apps,
                datasets, clusters. It runs on a model you register in <strong>Model Registry</strong> (Ollama, OpenAI-compatible, Anthropic, Gemini…).
              </p>
              <Steps>
                <Step title="Register a model">Model Registry → New → pick a provider and test the connection.</Step>
                <Step title="Choose it for the assistant"><strong>Settings → Assistant</strong> (or the gear on the Assistant page).</Step>
                <Step title="Ask">Open <strong>Assistant</strong> from the top bar or the app launcher, or press <strong>Explain this</strong> on any supported page.</Step>
              </Steps>
              <DocSubheading>What it can read</DocSubheading>
              <DefList
                rows={[
                  ["Telemetry", "Logs, traces, events, metrics by name, ingest usage and metric cardinality."],
                  ["Services & alerts", "SLO status, probes, alert rules and their state changes, Auto-Fix policies."],
                  ["Shipping", "Applications, builds (step exit codes, failing tests, scan findings), deployments, deploy targets."],
                  ["Infrastructure", "Fleet nodes, containers, agent commands and rollouts, cluster resources, Cloudflare zones, cloud cost."],
                  ["Data & automation", "Datasets (asked as a question, never raw SQL), dashboards, workflows and their runs, state machines."],
                  ["Your library", "Wiki pages, saved searches, SQL scripts, saved visualizations and the API catalog — read, never run."],
                  ["Performance & trackers", "Load test results; linked Jira / Notion / ClickUp records."],
                ]}
              />
              <Callout kind="note" title="It never changes things on its own">
                When the assistant wants to create or change something, it becomes a <strong>proposed change</strong> that a
                person approves — acknowledge or silence an alert, retry a build or a workflow task, create a tracker record.
                Rolling back a deployment or running an Auto-Fix policy needs an admin’s approval.
              </Callout>
              <DocImage alt="Assistant conversation with tool calls" src="/docs/assistant.webp" file="assistant.webp" />
            </DocSection>

            <DocSection id="mcp-connections" eyebrow="More tools" title="Connect agents with MCP">
              <p>
                Ibrahim exposes the assistant tool catalogue through <strong>Model Context Protocol</strong>, so external
                agents can read workspace data and propose changes from ChatGPT, Codex, Claude, Gemini or your own LLM app.
              </p>
              <Callout kind="warning" title="Use a dedicated API token">
                Give each external agent its own token. Use <Kbd>read:*</Kbd> for read-only access, and add{" "}
                <Kbd>write:assistant</Kbd> only when the agent should be allowed to create approval requests. Write and
                dangerous tools do not mutate state directly; they become pending assistant action requests in Ibrahim.
              </Callout>
              <Steps>
                <Step title="Create a token">
                  Go to <strong>Settings → API tokens</strong>. For most agents use scopes <Kbd>read:*</Kbd> and{" "}
                  <Kbd>write:assistant</Kbd>. Save the token once; it starts with <Kbd>ibr_</Kbd>.
                </Step>
                <Step title="Use the MCP server URL">
                  <CodeBlock lang="text" code={`https://<host>/api/v1/mcp`} />
                  With bearer API-token auth, Ibrahim infers the workspace from the token. Session-cookie auth still needs{" "}
                  <Kbd>X-Workspace-Id</Kbd>.
                </Step>
                <Step title="Connect your client">
                  Claude, Gemini and custom clients can send this header directly:
                  <CodeBlock lang="text" code={`Authorization: Bearer ibr_...`} />
                  ChatGPT custom plugins use OAuth instead. Configure the OAuth client id, secret and callback in the
                  backend environment, then use the OAuth option in ChatGPT.
                </Step>
              </Steps>

              <DocSubheading>Copy-paste setup</DocSubheading>
              <CodeTabs
                tabs={[
                  {
                    id: "chatgpt-openai",
                    label: "ChatGPT / OpenAI",
                    blocks: [
                      {
                        title: "ChatGPT plugin setup",
                        lang: "text",
                        code: `ChatGPT → Plugins → Add custom MCP server
Name: Ibrahim
Server URL: https://<host>/api/v1/mcp
Authentication: OAuth
Authorization URL: https://<host>/oauth/authorize
Token URL: https://<host>/oauth/token
Client ID: <MCP_OAUTH_CLIENT_ID>
Client Secret: <MCP_OAUTH_CLIENT_SECRET>
Callback URL: stable ChatGPT callback or callback-ID URL from ChatGPT`,
                      },
                      {
                        title: "Backend env for ChatGPT",
                        lang: "bash",
                        code: `PUBLIC_URL=https://<host>
WEB_URL=https://<web-host>
MCP_OAUTH_CLIENT_ID=chatgpt-ibrahim
MCP_OAUTH_CLIENT_SECRET=<long random secret>
MCP_OAUTH_REDIRECT_URIS=https://chatgpt.com/connector_platform_oauth_redirect

# Callback-ID URLs under https://chatgpt.com/connector/oauth/... are accepted automatically.`,
                      },
                      {
                        title: "OpenAI Responses API",
                        lang: "json",
                        code: `{
  "model": "gpt-5.2",
  "tools": [
    {
      "type": "mcp",
      "server_label": "ibrahim",
      "server_url": "https://<host>/api/v1/mcp",
      "authorization": "Bearer ibr_...",
      "require_approval": "always"
    }
  ],
  "input": "List unhealthy services in Ibrahim."
}`,
                      },
                      {
                        title: "Codex CLI",
                        lang: "bash",
                        code: `codex mcp add ibrahim --url https://<host>/api/v1/mcp

# Add this header in your Codex MCP configuration if your client supports headers:
# Authorization: Bearer ibr_...`,
                      },
                    ],
                    note: (
                      <>
                        OpenAI clients can use remote MCP servers directly. Keep OpenAI-side tool approval on for sensitive
                        work, even though Ibrahim still gates writes through action requests.
                      </>
                    ),
                  },
                  {
                    id: "claude",
                    label: "Claude",
                    blocks: [
                      {
                        title: "Claude Code",
                        lang: "bash",
                        code: `claude mcp add --transport http ibrahim https://<host>/api/v1/mcp \\
  --header "Authorization: Bearer ibr_..."

claude mcp list`,
                      },
                    ],
                    note: (
                      <>
                        Use <Kbd>--scope user</Kbd> if you want the server available across all Claude Code projects on the
                        machine. Use project scope for a single repo.
                      </>
                    ),
                  },
                  {
                    id: "gemini",
                    label: "Gemini",
                    blocks: [
                      {
                        title: "Gemini CLI",
                        lang: "bash",
                        code: `gemini mcp add --transport http ibrahim https://<host>/api/v1/mcp \\
  --header "Authorization: Bearer ibr_..."

gemini mcp list`,
                      },
                      {
                        title: "Gemini API Interactions",
                        lang: "json",
                        code: `{
  "model": "gemini-3.8-flash",
  "input": "Show the current model registry health in Ibrahim.",
  "tools": [
    {
      "type": "mcp_server",
      "name": "ibrahim",
      "url": "https://<host>/api/v1/mcp",
      "headers": {
        "Authorization": "Bearer ibr_..."
      }
    }
  ]
}`,
                      },
                    ],
                    note: (
                      <>
                        Gemini remote MCP uses streamable HTTP. Keep the server name simple, for example <Kbd>ibrahim</Kbd>.
                      </>
                    ),
                  },
                  {
                    id: "custom",
                    label: "Custom LLM app",
                    blocks: [
                      {
                        title: "1. Discover tools",
                        lang: "bash",
                        code: `curl https://<host>/api/v1/mcp \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ibr_..." \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`,
                      },
                      {
                        title: "2. Call a tool",
                        lang: "bash",
                        code: `curl https://<host>/api/v1/mcp \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ibr_..." \\
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "listModels",
      "arguments": { "limit": 5 }
    }
  }'`,
                      },
                    ],
                    note: (
                      <>
                        If your model provider does not support MCP natively, your app can translate{" "}
                        <Kbd>tools/list</Kbd> into the provider&apos;s function schema, call <Kbd>tools/call</Kbd> when the model
                        asks for a tool, then put the returned content back into the model context.
                      </>
                    ),
                  },
                ]}
              />

              <DocSubheading>What external agents can do</DocSubheading>
              <DefList
                rows={[
                  ["Read tools", "Run immediately and return text content to the agent."],
                  ["Draft tools", "May create inert drafts, such as disabled or paused resources, when the caller is allowed to use them."],
                  ["Write tools", "Create a pending assistant action request. A human approves or rejects it inside Ibrahim."],
                  ["Dangerous tools", "Also create a pending action request, but approval requires an admin."],
                ]}
              />
              <Callout kind="tip" title="Prompt the agent explicitly">
                Tell the agent which Ibrahim tool to use when it matters: “Use Ibrahim&apos;s <Kbd>listModels</Kbd> tool” or
                “Use only the Ibrahim MCP server; do not browse.” This avoids ambiguity when the client has several tools
                connected.
              </Callout>
            </DocSection>

            {/* ─── Support desk ───────────────────────────────────────── */}
            <DocSection id="support" eyebrow="Support desk" title="Support desk overview">
              <p>
                A help desk that lives next to your technical data. Customer problems arrive from your website, email or chat
                apps and become <strong>cases</strong>. Agents answer them, AI helps triage and investigate, workflows automate
                the routine, and every case can be tied to the deploy, alert, trace or commit behind it.
              </p>
              <DocImage alt="Support overview — open cases, SLA and channels" src="/docs/support-overview.webp" file="support-overview.webp" />
              <DefList
                rows={[
                  ["Case", "One customer problem, numbered SUP-1, SUP-2… with a conversation, internal notes, tasks, links and a timeline that cannot be edited."],
                  ["Customer & contacts", "The company and the people who write in. Messages are matched to them by email, phone or chat id."],
                  ["Inbox", "New and unassigned cases across every channel."],
                  ["Type", "ticket · incident · problem · service request · question · bug · security"],
                  ["Priority / severity", "P1–P4 · critical, high, medium, low"],
                  ["Status", "new → triaged → assigned → investigating → waiting on customer / engineering / approval → resolved → closed (or cancelled)"],
                  ["Incidents", "Cases of type incident — opened by an alert rule (Open an incident) or by hand. Listed under Support → Incidents."],
                ]}
              />
              <DocSubheading>SLA policies</DocSubheading>
              <p>
                <strong>Settings → Support → SLA policies</strong> (or Support → Settings in the sidebar) sets first-response and resolution targets per priority. Mark one policy as the
                default. Each case gets due times when it opens, the first reply stops the first-response clock, and a breach
                is recorded once — which can trigger a workflow.
              </p>
              <DocImage alt="SLA policy editor with targets per priority" src="/docs/support-sla.webp" file="support-sla.webp" />
            </DocSection>

            <DocSection id="support-widget" eyebrow="Support desk" title="Embed the widget on your website">
              <p>
                Add two script tags and your site gets a floating <strong>Report a problem</strong> button. When a user reports
                something, the widget attaches what an engineer needs — recent console errors, failing network requests, page
                and browser details, and a screenshot if the user allows it — and opens a case.
              </p>
              <Steps>
                <Step title="Create an ingest token">
                  <strong>Settings → API tokens</strong> → new token with only the <Kbd>ingest:support</Kbd> scope. It can
                  submit reports and nothing else — it cannot read a single case.
                </Step>
                <Step title="Copy the snippet">
                  <strong>Support → Channels</strong> shows it with your hosts filled in. Paste it before{" "}
                  <Kbd>{"</body>"}</Kbd>.
                </Step>
                <Step title="Tell it who is signed in (optional)">Pass the user’s id, email and name so the case is matched to the right customer.</Step>
              </Steps>
              <CodeTabs
                tabs={[
                  {
                    id: "html",
                    label: "HTML",
                    blocks: [
                      {
                        lang: "html",
                        code: `<script src="https://ibrahim.example.com/support-sdk/support.js"></script>
<script>
  IbrahimSupport.init({
    apiUrl: "https://api.ibrahim.example.com",  // the Ibrahim API origin
    token: "ibr_YOUR_INGEST_TOKEN",             // scope: ingest:support
    applicationId: "YOUR_APP_ID",               // optional — links reports to an app
    user: {                                     // optional — who is reporting
      id: "user-123",
      email: "jane@example.com",
      name: "Jane Doe",
    },
    position: "bottom-right",                   // or "bottom-left"
    color: "#6366f1",
    title: "Report a problem",
  });
</script>`,
                      },
                    ],
                  },
                  {
                    id: "nextjs",
                    label: "Next.js",
                    blocks: [
                      {
                        title: "components/SupportWidget.tsx — render it once in app/layout.tsx",
                        lang: "tsx",
                        code: `"use client";

import Script from "next/script";

declare global {
  interface Window {
    IbrahimSupport?: { init: (options: Record<string, unknown>) => void };
  }
}

export function SupportWidget({ user }: { user?: { id: string; email: string; name: string } }) {
  return (
    <Script
      src="https://ibrahim.example.com/support-sdk/support.js"
      strategy="afterInteractive"
      onLoad={() =>
        window.IbrahimSupport?.init({
          apiUrl: "https://api.ibrahim.example.com",
          token: process.env.NEXT_PUBLIC_IBRAHIM_SUPPORT_TOKEN,
          applicationId: process.env.NEXT_PUBLIC_IBRAHIM_APP_ID,
          user,
        })
      }
    />
  );
}`,
                      },
                    ],
                  },
                  {
                    id: "react",
                    label: "React",
                    blocks: [
                      {
                        lang: "tsx",
                        code: `import { useEffect } from "react";

export function SupportWidget({ user }: { user?: { id: string; email: string; name: string } }) {
  useEffect(() => {
    const script = document.createElement("script");
    script.src = "https://ibrahim.example.com/support-sdk/support.js";
    script.async = true;
    script.onload = () =>
      (window as any).IbrahimSupport?.init({
        apiUrl: "https://api.ibrahim.example.com",
        token: import.meta.env.VITE_IBRAHIM_SUPPORT_TOKEN,
        user,
      });
    document.body.appendChild(script);
    return () => script.remove();
  }, [user]);

  return null;
}`,
                      },
                    ],
                  },
                  {
                    id: "api",
                    label: "No widget (API)",
                    blocks: [
                      {
                        title: "Send a report from your own form, app or backend",
                        lang: "bash",
                        code: `curl -X POST https://api.ibrahim.example.com/api/v1/support/diagnostics/browser \\
  -H "Authorization: Bearer ibr_YOUR_INGEST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "description": "Checkout fails with HTTP 500",
    "user": { "email": "jane@example.com", "name": "Jane" }
  }'`,
                      },
                    ],
                  },
                ]}
              />
              <DocSubheading>All options</DocSubheading>
              <DefList
                rows={[
                  [<Kbd key="a">apiUrl</Kbd>, "Ibrahim API origin. Required."],
                  [<Kbd key="t">token</Kbd>, "API token with the ingest:support scope. Required."],
                  [<Kbd key="ap">applicationId</Kbd>, "Link every report to an application, so its deploys, logs and traces are searched."],
                  [<Kbd key="u">user</Kbd>, "{ id, email, name } of the signed-in user."],
                  [<Kbd key="wi">widgetId</Kbd>, "A widget from Support → Channels. Adds “My cases” and “Requests” (suggestions that start a workflow) for a verified user."],
                  [<Kbd key="uh">userHash</Kbd>, "HMAC-SHA256 of user.id with the widget's identity secret, as hex, computed on your server. Without it the widget only files reports."],
                  [<Kbd key="p">position</Kbd>, "bottom-right (default) or bottom-left."],
                  [<Kbd key="c">color</Kbd>, "Button and accent colour."],
                  [<Kbd key="l">logoUrl</Kbd>, "Image inside the round button. Defaults to the Ibrahim logo; pass \"\" for a plain coloured button."],
                  [<Kbd key="ti">title</Kbd>, "Heading of the report form."],
                  [<Kbd key="b">buttonText</Kbd>, "Text on the button when there is no logo (default “?”)."],
                  [<Kbd key="w">windowMinutes</Kbd>, "How many minutes of console and network history to attach (default 5)."],
                ]}
              />
              <DocSubheading>What the widget captures</DocSubheading>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Console</strong> — recent errors and warnings from the last few minutes.</li>
                <li><strong>Network</strong> — method, URL, status and timing of recent requests. Request and response bodies are never captured.</li>
                <li><strong>Page & browser</strong> — URL, browser, screen size.</li>
                <li><strong>Screenshot</strong> — only when the user ticks <em>Include a screenshot</em> and approves the browser prompt.</li>
              </ul>
              <Callout kind="note" title="Privacy by default">
                Authorization headers, cookies, bearer and JWT-like tokens, credential query parameters and card-number-shaped
                digits are removed in the browser before anything is sent — and removed again on the server.
              </Callout>
              <DocImage alt="Widget open on a website — description and screenshot checkbox" src="/docs/support-widget.webp" file="support-widget.webp" />
              <DocImage alt="Case detail — Technical evidence with console and network" src="/docs/support-evidence.webp" file="support-evidence.webp" />
            </DocSection>

            <DocSection id="support-channels" eyebrow="Support desk" title="Channels — email, Telegram, Slack, WhatsApp, Teams">
              <p>
                Connect the places customers already write to. Every inbound message becomes a case (or joins its open case),
                and your reply goes back through the <strong>same channel</strong> it came from.
              </p>
              <Steps>
                <Step title="Add the credentials">Create the connector in <strong>Settings → Integrations → Notifications</strong> — <strong>Connect with Slack</strong>, or a bot token, app secret or webhook URL.</Step>
                <Step title="Create the channel">
                  <strong>Support → Channels → Connect channel</strong>, pick the connection. Ibrahim gives you a webhook URL to paste
                  into the provider.
                </Step>
                <Step title="Test it">Press <strong>Send test message</strong>, then send a message from a real account.</Step>
              </Steps>
              <DefList
                rows={[
                  ["Email", "Point your email provider’s inbound webhook at the channel URL. Replies thread by the [SUP-n] tag in the subject."],
                  ["Telegram", "Bot token. Verified with the webhook secret token."],
                  ["Slack", "Connect with Slack, or a bot token. Verified with the signing secret."],
                  ["WhatsApp", "Meta access token and phone number id. Verified with the app secret."],
                  ["Microsoft Teams", "Outgoing webhook. Verified with the security token."],
                ]}
              />
              <Callout kind="warning" title="Turn on signature checks">
                A channel without its signing secret is shown as <strong>unsigned</strong>. Turn on <em>Require signed
                webhooks</em> in <strong>Settings → Support</strong> so forged messages are refused.
              </Callout>
              <p>A message on a closed case opens a fresh case instead of reopening an old conversation.</p>
              <DocImage alt="Support channels — webhook URL, signed badge, test" src="/docs/support-channels.webp" file="support-channels.webp" />
            </DocSection>

            <DocSection id="support-cases" eyebrow="Support desk" title="Working a case — replies, internal notes & commits">
              <DocImage alt="Case detail — conversation, composer and side panels" src="/docs/support-case.webp" file="support-case.webp" />
              <DocSubheading>Reply or internal note</DocSubheading>
              <p>
                The composer has two modes. <strong>Reply</strong> sends to the customer through the case’s channel.{" "}
                <strong>Internal note</strong> is for your team only — customers never see it, not in email, chat or the portal.
                Notes are highlighted in amber in the conversation.
              </p>
              <DocSubheading id="support-commit-tags">Tag a commit</DocSubheading>
              <p>
                In an internal note or the resolution summary, type <Kbd>/</Kbd> to open the commit picker: choose the{" "}
                <strong>application → branch → commit</strong>. The note shows a commit chip, and the commit is linked to the
                case with its message, author and a link to GitHub, GitLab or Bitbucket.
              </p>
              <Steps>
                <Step title="Type in an internal note">
                  <CodeBlock lang="text" code={`Root cause is the rounding change in /`} />
                </Step>
                <Step title="Pick application → branch → commit">The picker lists the latest commits on the branch you choose.</Step>
                <Step title="The note shows a commit chip">
                  <CodeBlock lang="text" code={`Root cause is the rounding change in  ⎇ a1b2c3d fix: round totals to 2dp\nRolled back in v1.8.2 — customer confirmed checkout works.`} />
                </Step>
              </Steps>
              <DocImage alt="Commit picker opened with / in an internal note" src="/docs/support-commit-picker.webp" file="support-commit-picker.webp" />
              <Callout kind="note" title="Commits stay internal">
                A reply to the customer that contains a commit reference is refused, and commit references are stripped from
                anything the portal or an AI knowledge draft can show a customer.
              </Callout>
              <DocSubheading>Everything else on a case</DocSubheading>
              <DefList
                rows={[
                  ["Assign & status", "Pick an owner and move the status; every change lands on the timeline."],
                  ["Tasks", "Checklist items with their own status — “reproduce on staging”, “ship hotfix”."],
                  ["Links", "Relate cases: related, duplicate of, parent / child, caused by. Link incidents, deploys, alerts, traces, logs, services, pods and dashboards."],
                  ["Resolution", "A summary of what fixed it. The customer can confirm or reopen from the portal."],
                  ["Timeline", "An append-only history of every message, change, AI analysis and workflow run."],
                  ["Tags", "Free-form labels for filtering and reporting."],
                ]}
              />
            </DocSection>

            <DocSection id="support-trackers" eyebrow="Support desk" title="Trackers — Jira, Notion & ClickUp">
              <p>
                Send a case or an incident to the tool your engineers already work in. The case stays the source of truth;
                the tracker record is a linked copy shown as a chip on the case.
              </p>
              <Steps>
                <Step title="Connect the tracker">
                  <p><strong>Settings → Integrations → Issue trackers</strong>. Use <strong>Connect with Jira Cloud</strong>, <strong>Notion</strong> or <strong>ClickUp</strong>, or paste a token, then press <strong>Test</strong>.</p>
                  <DefList
                    rows={[
                      ["Jira", "Cloud or Data Center; several sites per workspace. A private Data Center host needs a Server egress entry."],
                      ["Notion", "Connect with Notion, or an internal integration token. Share the database with the integration — it sees nothing else."],
                      ["ClickUp", "Connect with ClickUp, or a personal token of a dedicated member (not a guest)."],
                    ]}
                  />
                </Step>
                <Step title="Create or link from the case">
                  On the case’s <strong>Trackers</strong> card, create an issue, row or task — or link an existing one.
                  Pressing twice does not create two.
                </Step>
                <Step title="Turn on two-way sync (optional)">
                  On the tracker’s connector in <strong>Settings → Integrations</strong>, map which statuses move together. Case status, priority and internal notes go
                  out; the tracker’s status and comments come back as internal notes.
                </Step>
              </Steps>
              <Callout kind="note" title="Nothing moves until you map it">
                Sync maps no status by default, and a tracker record marked done does not close the case unless you say so.
                A closed case is never reopened by a tracker, and a tracker being unreachable never blocks work on the case
                — the failure is a line on the timeline.
              </Callout>
              <Callout kind="tip" title="Notion and ClickUp need one column">
                Both use a URL column named <Kbd>Ibrahim case</Kbd> to recognise a record they already made. Notion can add
                it for you from the Create dialog; in ClickUp add the custom field to the list yourself, then press Re-check.
              </Callout>
              <DocSubheading>Publish a postmortem</DocSubheading>
              <p>
                <strong>Trackers → Publish postmortem</strong> writes the case up as a Notion page: summary, impact, timeline,
                evidence and action items. You see a preview first. The customer conversation is never included, and the
                root cause is left for a person to write. Publishing again updates the same page and keeps anything people
                added to it.
              </p>
              <DocImage alt="Case Trackers card with linked Jira issue" src="/docs/support-trackers.webp" file="support-trackers.webp" />
            </DocSection>

            <DocSection id="support-ai" eyebrow="Support desk" title="AI triage, summary & investigation">
              <p>
                The <strong>AI analysis</strong> panel on a case runs on the model chosen in <strong>Settings → Support</strong>{" "}
                (or the assistant’s default). AI <strong>suggests</strong> — nothing on the case changes until a person presses{" "}
                <strong>Apply</strong> or <strong>Link</strong>.
              </p>
              <DefList
                rows={[
                  ["Triage", "Suggests type, priority and severity with reasons and a confidence score. Apply sets them."],
                  ["Summarize", "What we know (facts), what it probably means (inference), what to do next (recommendation)."],
                  ["Find related", "Similar or duplicate cases, ranked. Link attaches one."],
                  ["Investigate · Ask about this case", "A conversation that can read the case, its evidence, logs, traces, deploys and alerts — with your permissions, never more — and cites what it read."],
                  ["Draft knowledge", "Turns a resolved case into a knowledge-base article you can edit and publish."],
                ]}
              />
              <DocImage alt="AI analysis panel — triage with Apply" src="/docs/support-ai-triage.webp" file="support-ai-triage.webp" />

              <DocSubheading id="support-correlation">Technical correlation</DocSubheading>
              <p>
                The <strong>Technical correlation</strong> panel reads the report for trace ids, request ids and failing
                requests, then looks for what changed around the time the customer hit the problem:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>deployments shortly before the first symptom (closer in time scores higher),</li>
                <li>alerts that were firing in the same window,</li>
                <li>the matching logs and traces.</li>
              </ul>
              <p>
                Each candidate shows its signals and a confidence — it is a lead, not a verdict. <strong>Link</strong> saves a
                snapshot, and the merged technical timeline puts customer messages and system events on one line.
              </p>
              <DocImage alt="Technical correlation — deploy, alert and trace candidates" src="/docs/support-correlation.webp" file="support-correlation.webp" />
            </DocSection>

            <DocSection id="support-answers" eyebrow="Support desk" title="Answering customer questions">
              <p>Three ways to answer faster, from fully human to fully automatic:</p>
              <DefList
                rows={[
                  ["Self-service knowledge", "Publish articles to the customer portal. Customers search them before opening a case. Draft articles straight from resolved cases."],
                  ["AI-assisted agent", "Press Summarize or Ask about this case to get the context and a suggested next step, then write the reply yourself."],
                  ["Automatic reply", "A workflow on message.received asks a model to draft an answer and sends it through the case’s channel — see the example under Automation."],
                ]}
              />
              <Callout kind="tip" title="Start with drafts">
                Run the automatic-reply workflow with <Kbd>op: add_note</Kbd> first, so the AI’s answer lands as an internal
                note an agent can copy. Switch to <Kbd>op: reply</Kbd> once you trust it.
              </Callout>
            </DocSection>

            <DocSection id="support-automation" eyebrow="Support desk" title="Automate with workflows">
              <p>
                Any workflow can be started by a support event and act on the case. Build it on the canvas or paste YAML into the{" "}
                <strong>Code</strong> tab. The case’s <strong>Automation</strong> card lists every run and lets you run a
                workflow on the case by hand.
              </p>
              <DocSubheading>Triggers</DocSubheading>
              <DefList
                rows={[
                  [<Kbd key="1">case.created</Kbd>, "A new case from any channel."],
                  [<Kbd key="2">case.updated</Kbd>, "Status, priority, assignee or fields changed."],
                  [<Kbd key="3">message.received</Kbd>, "A customer wrote in."],
                  [<Kbd key="4">sla.breached</Kbd>, "A first-response or resolution target was missed."],
                  [<Kbd key="5">diagnostic.received</Kbd>, "The website widget or API sent a report."],
                ]}
              />
              <p>
                Narrow a trigger to one <strong>priority</strong> or <strong>channel</strong>. Inside the workflow the case is{" "}
                <Kbd>ctx</Kbd>: <Kbd>{"{{ctx.caseId}}"}</Kbd>, <Kbd>{"{{ctx.caseKey}}"}</Kbd>, <Kbd>{"{{ctx.title}}"}</Kbd>,{" "}
                <Kbd>{"{{ctx.message}}"}</Kbd>, <Kbd>ctx.priority</Kbd>, <Kbd>ctx.severity</Kbd>, <Kbd>ctx.channel</Kbd>,{" "}
                <Kbd>ctx.type</Kbd> — use them in templates and <Kbd>when</Kbd> guards.
              </p>
              <DocSubheading>Actions</DocSubheading>
              <DefList
                rows={[
                  ["support", "assign · set_status · set_priority · add_note · create_task · reply (through the original channel)"],
                  ["support_ai", "triage · summarize · correlate · investigate · propose_knowledge — optionally with its own model"],
                  ["Everything else", "Model questions, HTTP calls, Telegram / Slack / email notifications, SQL, scripts — any workflow task."],
                ]}
              />
              <DocSubheading>Examples</DocSubheading>
              <CodeTabs
                tabs={[
                  {
                    id: "auto-answer",
                    label: "Auto-answer questions",
                    blocks: [
                      {
                        lang: "yaml",
                        code: `name: Answer common questions
trigger:
  type: support
  event: message.received
tasks:
  - id: draft
    name: Draft an answer
    retries: 1
    run:
      kind: model
      system: >-
        You are the support agent for Acme. Answer only from what you know about
        Acme's product. If you are not sure, choose "escalate".
      prompt: |
        Decide whether you can answer this customer message.
        Return JSON with exactly these fields:
          decision  one of: answer, escalate
          reply     a short, friendly reply (empty when escalating)
      input:
        subject: "{{ctx.title}}"
        message: "{{ctx.message}}"
      responseFormat: json
      temperature: 0.2

  - id: reply
    name: Send the answer
    needs: [draft]
    when: tasks.draft.decision == "answer"
    run:
      kind: action
      action:
        type: support
        op: reply            # start with add_note while you review answers
        caseId: "{{ctx.caseId}}"
        template: "{{tasks.draft.reply}}"

  - id: escalate
    name: Hand to a human
    needs: [draft]
    when: tasks.draft.decision == "escalate"
    run:
      kind: action
      action:
        type: support
        op: set_status
        caseId: "{{ctx.caseId}}"
        status: waiting_engineering`,
                      },
                    ],
                  },
                  {
                    id: "triage",
                    label: "Triage every new case",
                    blocks: [
                      {
                        lang: "yaml",
                        code: `name: Triage and summarize new cases
trigger:
  type: support
  event: case.created
tasks:
  - id: triage
    run:
      kind: action
      action: { type: support_ai, op: triage, caseId: "{{ctx.caseId}}" }
  - id: summary
    run:
      kind: action
      action: { type: support_ai, op: summarize, caseId: "{{ctx.caseId}}" }
  - id: related
    run:
      kind: action
      action: { type: support_ai, op: correlate, caseId: "{{ctx.caseId}}" }`,
                      },
                    ],
                    note: <>The results appear in the case’s AI panel as suggestions; an agent still presses Apply.</>,
                  },
                  {
                    id: "p1",
                    label: "P1 escalation",
                    blocks: [
                      {
                        lang: "yaml",
                        code: `name: P1 — investigate and open a review task
trigger:
  type: support
  event: case.created
  priority: P1
tasks:
  - id: investigating
    run:
      kind: action
      action: { type: support, op: set_status, caseId: "{{ctx.caseId}}", status: investigating }
  - id: investigate
    run:
      kind: action
      action: { type: support_ai, op: investigate, caseId: "{{ctx.caseId}}" }
  - id: review
    run:
      kind: action
      action:
        type: support
        op: create_task
        caseId: "{{ctx.caseId}}"
        template: "Post-incident review for {{ctx.caseKey}}"`,
                      },
                    ],
                    note: <>An AI investigation inside a workflow reads data with the permissions its author has today.</>,
                  },
                  {
                    id: "sla",
                    label: "SLA breach",
                    blocks: [
                      {
                        lang: "yaml",
                        code: `name: Escalate breached SLAs
trigger:
  type: support
  event: sla.breached
tasks:
  - id: bump
    run:
      kind: action
      action: { type: support, op: set_priority, caseId: "{{ctx.caseId}}", priority: P1 }
  - id: note
    run:
      kind: action
      action:
        type: support
        op: add_note
        caseId: "{{ctx.caseId}}"
        template: "SLA breached on {{ctx.caseKey}} — escalated to P1 by automation."`,
                      },
                    ],
                  },
                ]}
              />
              <Callout kind="note">
                Changes a workflow makes to a case do not fire <Kbd>case.updated</Kbd> again, so a workflow cannot trigger itself in a loop.
              </Callout>
              <p>
                Prefer a ready-made graph? <strong>Workflows → New → “Classify with a model, then route”</strong> classifies each
                inbound message and pages on-call for security or urgent ones.
              </p>
              <DocImage alt="Workflow builder — support trigger and support actions" src="/docs/support-workflow.webp" file="support-workflow.webp" />
              <DocImage alt="Case Automation card — runs and Run workflow" src="/docs/support-automation-card.webp" file="support-automation-card.webp" />
            </DocSection>

            <DocSection id="support-portal" eyebrow="Support desk" title="Customer portal & settings">
              <DocSubheading>Customer portal</DocSubheading>
              <p>
                Turn it on in <strong>Settings → Support → Customer portal</strong> and add your branding. Customers sign in with a
                one-time email link — no password — and can:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>see their open and past cases,</li>
                <li>reply (it lands on the same case and fires <Kbd>message.received</Kbd>),</li>
                <li>confirm a resolution or say it is not fixed,</li>
                <li>search published knowledge articles.</li>
              </ul>
              <p>Internal notes, commit references and anything not marked customer-safe are never shown.</p>
              <DocImage alt="Customer portal — case list and knowledge search" file="support-portal.webp" />
              <DocSubheading>Support settings</DocSubheading>
              <p>In <strong>Settings → Support</strong> (sidebar: Support → Settings). Channels stay under Support → Channels.</p>
              <DefList
                rows={[
                  ["SLA policies", "First-response and resolution targets per priority, and the default policy."],
                  ["Customer portal", "Turn the portal on and set its branding."],
                  ["AI model for support analysis", "Which registered model runs triage, summaries, correlation and knowledge drafts."],
                  ["Inbound webhook security", "Require signed webhooks — refuse channel messages that are not signed."],
                  ["Data retention", "How long to keep browser evidence and closed cases. Default: forever."],
                ]}
              />
              <p className="text-xs">
                The widget, channel webhooks and AI endpoints are rate-limited by the server, so a flood of reports cannot
                overwhelm the desk.
              </p>
            </DocSection>

            {/* ─── Reference ──────────────────────────────────────────── */}
            <DocSection id="security" eyebrow="Reference" title="Security essentials">
              <ul className="list-disc space-y-2 pl-5">
                <li><strong>Secrets never reach the browser.</strong> Credentials are encrypted in the vault with <Kbd>VAULT_MASTER_KEY</Kbd>.</li>
                <li><strong>Use the smallest token.</strong> Scope API tokens tightly; ingest tokens can only write telemetry.</li>
                <li><strong>Invite-only.</strong> Set <Kbd>ALLOW_REGISTRATION=0</Kbd> once your team is in.</li>
                <li><strong>Dual control.</strong> Running scripts on hosts needs a second admin’s approval.</li>
                <li><strong>Agent powers are opt-in.</strong> Terminal and file access are off unless enabled at install.</li>
                <li><strong>Everything is audited.</strong> Sensitive actions are recorded and visible in Events.</li>
              </ul>
            </DocSection>

            <DocSection id="troubleshooting" eyebrow="Reference" title="Troubleshooting">
              <div className="overflow-x-auto rounded-lg border border-border bg-elev-2">
                <table className="w-full text-[13px]">
                  <thead className="text-left text-[11px] text-fg-subtle">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 font-normal">symptom</th>
                      <th className="px-3 py-2 font-normal">fix</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ["Login succeeds but you are bounced back to /login", "The web app origin is missing from CORS_ORIGINS on the API. It must match exactly, including the port."],
                      ["Register page says registration is closed", "Set ALLOW_REGISTRATION=1 on the API, or ask an admin to add you in Settings → Members."],
                      ["First deploy fails with target_required", "Create a deploy target and mark it default in Settings → Deploy targets."],
                      ["Build fails with “Module not found” but works on your laptop", "File-name case. Builds run on Linux, which is case-sensitive — make the import match the file name exactly."],
                      ["Load test refused with target_not_approved", "Verify the domain on the application, or have an admin add the host in Load testing → Advanced → Approved test destinations."],
                      ["App domain on Kubernetes never gets an address or certificate", "Open the cluster’s Summary → Setup and fix what is not ready — ingress controller, HTTPS, pull secret."],
                      ["Tracker create refused: no “Ibrahim case” column", "Add a URL column / custom field with that name to the Notion database or ClickUp list."],
                      ["Deploy to a fleet agent host fails closed", "The deploy script needs approval by a second admin — the app’s Settings → Environments page."],
                      ["Kubernetes agents crash-loop with 401", "A one-time ibrjoin_ token was used. Create a fleet token (ibrfleet_) and helm upgrade."],
                      ["Kubernetes logs don’t show on the cluster page", "ibrahim.clusterName must equal the cluster’s name in Ibrahim."],
                      ["Log search says time_range_required / too wide", "Pick a time range — up to 7 days for logs and traces."],
                      ["Telemetry rejected with 429", "The workspace hit its ingest rate or daily quota. See Settings → Telemetry."],
                      ["Assistant ignores tools or forgets context on Ollama", "Raise OLLAMA_NUM_CTX on the API — the default context is too small."],
                    ].map(([s, f]) => (
                      <tr key={s} className="border-b border-border last:border-b-0">
                        <td className="px-3 py-2 align-top text-foreground">{s}</td>
                        <td className="px-3 py-2 align-top text-muted-foreground">{f}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DocSection>

            <DocSection id="faq" eyebrow="Reference" title="FAQ">
              {[
                ["Do I need Kubernetes?", "No. A single Linux server with the agent is a complete deploy target. Kubernetes is optional."],
                ["Do I need Docker on my servers?", "No. Choose the Script or Static runtime and your app runs as a plain process (pm2, systemd…). Docker is still needed where pipeline builds run."],
                ["Does Ibrahim store my database data?", "No. Queries run live against your connection. Dataset results are only cached briefly."],
                ["Can I use my existing Elasticsearch?", "Yes — connect it as a data source and use Elasticsearch Discover. Platform logs and traces use Ibrahim’s own store."],
                ["Is my data shared between workspaces?", "No. Every object belongs to exactly one workspace."],
              ].map(([q, a]) => (
                <details key={q} className="group surface-highlight rounded-lg border border-border bg-card px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium text-foreground">
                    {q}
                    <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-muted-foreground">{a}</p>
                </details>
              ))}
            </DocSection>

            <DocSection id="glossary" eyebrow="Reference" title="Glossary">
              <DefList
                rows={[
                  ["Artifact", "A file produced by a build, stored with the release."],
                  ["Baseline", "A performance run chosen as the one later runs are compared against."],
                  ["Blueprint", "What every Kubernetes cluster should run — pinned charts and the values that must hold."],
                  ["Canary", "Sending a small share of traffic to a new release before all of it."],
                  ["Connector / Connection", "Saved credentials for an external system."],
                  ["Enrollment token", "One-time (ibrjoin_) or fleet (ibrfleet_) token an agent exchanges for its identity."],
                  ["Error budget", "How much failure an SLO still allows in its window."],
                  ["Incident", "A support case of type incident, opened when an alert fires or by hand, tracking the response. Listed at Incidents."],
                  ["Load generator", "The machine or cluster namespace a performance test sends its load from."],
                  ["OTLP", "OpenTelemetry protocol — the standard way apps send logs, traces and metrics."],
                  ["RUM", "Real-user monitoring — what visitors of your app experienced: page views, errors, Web Vitals, slow requests."],
                  ["Runtime", "How an app runs: container, script, static or managed."],
                  ["Semantic field", "A named, typed dataset column (dimension or metric) that charts use."],
                  ["Session replay", "A masked recording of one real-user session, played beside its timeline."],
                  ["SLO", "Service level objective — a reliability target such as 99.9% success."],
                  ["Tracker", "An external work tool — Jira, Notion or ClickUp — a case can be linked to."],
                  ["Vault", "Encrypted server-side storage for secrets."],
                  ["Web Vitals", "Google’s page-experience numbers: LCP (load), INP (responsiveness), CLS (layout shift), plus FCP and TTFB."],
                ]}
              />
              <p className="pt-4 text-xs">
                Can’t find something? Ask the <Link href="/assistant" className="text-primary hover:underline">Assistant</Link> — it can read these docs too.
              </p>
            </DocSection>
          </article>
        </div>
      </div>
    </div>
    </>
  );
}
