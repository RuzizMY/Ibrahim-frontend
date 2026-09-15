"use client";

// `/docs` — one page, every topic a new user needs, jump links on the left.
// Content is static on purpose: this is product documentation, not data.
// Screenshots are placeholders (<DocImage file=…>) until real ones land in `public/docs/`.

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { BookMarked, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Callout,
  CodeBlock,
  DefList,
  DocImage,
  DocSection,
  DocSubheading,
  Kbd,
  Step,
  Steps,
} from "@/components/docs/DocPrimitives";

type TocItem = { id: string; title: string };
type TocGroup = { group: string; items: TocItem[] };

const TOC: TocGroup[] = [
  {
    group: "Start here",
    items: [
      { id: "introduction", title: "Introduction" },
      { id: "getting-started", title: "Getting started" },
      { id: "first-steps", title: "Your first 15 minutes" },
      { id: "core-concepts", title: "Core concepts" },
      { id: "navigating", title: "Finding your way around" },
    ],
  },
  {
    group: "Set up",
    items: [
      { id: "workspace", title: "Workspace, members & roles" },
      { id: "connections", title: "Connect data sources" },
      { id: "install-agent", title: "Install a Fleet Agent" },
    ],
  },
  {
    group: "Ship",
    items: [
      { id: "deploy-targets", title: "Deploy targets" },
      { id: "deploy-app", title: "Deploy an application" },
      { id: "pipelines", title: "Pipelines & builds" },
      { id: "releases", title: "Releases, promotion & rollback" },
      { id: "domains-scaling", title: "Domains, env vars & scaling" },
    ],
  },
  {
    group: "Observe",
    items: [
      { id: "logs-traces", title: "Logs, traces & events" },
      { id: "services", title: "Services & SLOs" },
      { id: "alerts", title: "Alerts & incidents" },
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
      { id: "dashboards", title: "Dashboards" },
      { id: "sharing", title: "Sharing, embedding & access" },
    ],
  },
  {
    group: "Infrastructure",
    items: [
      { id: "fleet", title: "Fleet Agents" },
      { id: "kubernetes", title: "Kubernetes" },
      { id: "cloud-cost", title: "Cloud & cost" },
      { id: "cloudflare", title: "Cloudflare" },
    ],
  },
  {
    group: "More tools",
    items: [
      { id: "api-tools", title: "API tools" },
      { id: "assistant", title: "AI assistant" },
      { id: "support", title: "Support desk" },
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

const ALL_IDS = TOC.flatMap((g) => g.items.map((i) => i.id));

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
    return <p className="px-2 py-4 text-xs text-muted-foreground">No topic matches “{filter}”.</p>;
  }

  return (
    <nav className="space-y-5">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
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
                    "block rounded-md border-l-2 px-2 py-1 text-sm transition-colors",
                    active === item.id
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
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
      className="block rounded-xl border border-border/60 bg-card p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
    >
      <p className="font-medium text-foreground">{title}</p>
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
      <header className="border-b border-border/60 bg-card/60 px-6 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <Link href="/docs" className="flex items-center gap-2.5">
            <Image src="/logo_ibrahim.png" alt="Ibrahim" width={28} height={28} className="rounded-md" />
            <span className="font-semibold">Ibrahim</span>
            <span className="text-sm text-muted-foreground">Docs</span>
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
    <div className="p-6">
      <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[230px_minmax(0,1fr)]">
        {/* Table of contents — sticky on desktop */}
        <aside className="hidden lg:block">
          <div className="sticky top-0 max-h-[calc(100vh-7rem)] space-y-4 overflow-y-auto pb-6 pr-1">
            <div className="flex items-center gap-2 px-2">
              <BookMarked className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold">Documentation</span>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter topics"
                className="h-8 pl-8 text-sm"
              />
            </div>
            <TocNav active={active} filter={filter} />
          </div>
        </aside>

        <div className="min-w-0">
          {/* Table of contents — collapsible on small screens */}
          <div className="sticky top-0 z-10 -mx-6 mb-6 border-b border-border/60 bg-background/90 px-6 py-2 backdrop-blur lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="flex w-full items-center justify-between text-sm"
            >
              <span className="text-muted-foreground">
                On this page: <span className="font-medium text-foreground">{activeTitle}</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 transition-transform", mobileOpen && "rotate-180")} />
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
              <DocImage alt="Ibrahim overview dashboard" file="overview.png" caption="The overview dashboard you land on after signing in." />
              <DefList
                rows={[
                  ["CI / CD", "Pipelines, builds, test results, security scans — instead of GitHub Actions."],
                  ["Hosting & deploys", "Deploy to your own servers, Kubernetes, Docker Swarm, Vercel or Railway."],
                  ["Orchestration", "DAG workflows with retries, backfills and schedules — instead of Airflow / Prefect."],
                  ["Metrics & dashboards", "Service SLOs and a drag-and-drop dashboard studio — instead of Grafana."],
                  ["Logs & traces", "Search, live tail and trace waterfalls on our own pipeline — instead of Kibana."],
                  ["Alerting", "Alert rules, escalation, incidents, Slack / Teams / PagerDuty delivery."],
                ]}
              />
              <p>Not sure where to begin? Pick what you want to do first:</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <JumpCard id="getting-started" title="Run Ibrahim" body="Start the backend and this web app on your machine." />
                <JumpCard id="deploy-app" title="Deploy an app" body="Go from a git repository to a running URL." />
                <JumpCard id="install-agent" title="Monitor a server" body="Install the agent and get metrics, logs and traces." />
                <JumpCard id="dashboards" title="Build a dashboard" body="Connect a database and chart it." />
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
                  <DocImage alt="Register page" file="register.png" />
                </Step>
              </Steps>
            </DocSection>

            <DocSection id="first-steps" eyebrow="Start here" title="Your first 15 minutes">
              <p>A short path that touches the parts most teams use every day.</p>
              <Steps>
                <Step title="Invite your team">
                  <p><strong>Settings → Members</strong>. Add people by email and pick a role.</p>
                </Step>
                <Step title="Connect your git provider">
                  <p><strong>Settings → Git</strong>. Needed before an application can build from a repository.</p>
                </Step>
                <Step title="Add a server">
                  <p>
                    <strong>Fleet Agents → Add data</strong>. Copy the one-line install and run it on a host. It appears
                    online within seconds with CPU, memory and disk charts.
                  </p>
                </Step>
                <Step title="Deploy something">
                  <p><strong>My Apps → New application</strong>. Pick a repository, confirm the detected settings, press Create.</p>
                </Step>
                <Step title="Watch it">
                  <p>Open the app’s <strong>Observability</strong> tab for logs and metrics, then add an alert rule.</p>
                </Step>
              </Steps>
              <DocImage alt="Checklist of first steps completed" file="first-steps.png" />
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
              <DocImage alt="Diagram: workspace → applications → environments → releases" file="concepts-diagram.png" />
            </DocSection>

            <DocSection id="navigating" eyebrow="Start here" title="Finding your way around">
              <p>The screen has three regions:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Sidebar (left)</strong> — every module, grouped by what you are doing. Collapse it to an icon rail with the button at the top.</li>
                <li><strong>Top bar</strong> — workspace switcher, search and your account.</li>
                <li><strong>Detail drawer (right)</strong> — opens when you click a row for more detail. Press <Kbd>Esc</Kbd> to close.</li>
              </ul>
              <DocImage alt="Annotated app layout: sidebar, top bar, detail drawer" file="layout-annotated.png" />
              <Callout kind="tip">Look for <strong>Explain this</strong> buttons on apps, alerts, traces and clusters — they open the AI assistant already focused on what you are looking at.</Callout>
            </DocSection>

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
                <strong>Settings → Members → Add</strong>. If the email has no account yet, you set a starting password
                and share it with them. Admins can reset a member’s password; doing so signs them out everywhere.
              </p>
              <DocSubheading>API tokens</DocSubheading>
              <p>
                <strong>Settings → API Tokens</strong> creates scoped tokens for scripts and CI. A token is shown once —
                copy it immediately. Give each token only the scopes it needs.
              </p>
              <DocImage alt="Settings → Members tab" file="settings-members.png" />
            </DocSection>

            <DocSection id="connections" eyebrow="Set up" title="Connect data sources">
              <p>
                Connections let Ibrahim query your databases and send notifications. Add them in{" "}
                <strong>Settings → Data Sources</strong> or from <strong>All Connections</strong> in the sidebar.
                Passwords and keys go to the server-side vault and are never sent back to the browser.
              </p>
              <DefList
                rows={[
                  ["Elasticsearch", "Node URL + username/password or API key"],
                  ["PostgreSQL / MySQL", "Host, port, database, username, password, SSL mode"],
                  ["MongoDB", "Connection URI, or host + database + credentials"],
                  ["Google Drive", "Service-account key — then share files with its email"],
                  ["Telegram / Slack / Teams / WhatsApp", "Bot or app credentials, used for notifications and support channels"],
                  ["Bearer token", "Token, base URL and header name for any HTTP API"],
                ]}
              />
              <Steps>
                <Step title="Choose a type and fill in the form" />
                <Step title="Press Test">A green result means Ibrahim reached the source with those credentials.</Step>
                <Step title="Save — then browse it">Databases appear in the sidebar tree; open the SQL Console, Elasticsearch Discover or MongoDB to query.</Step>
              </Steps>
              <DocImage alt="New connection form with Test button" file="connection-form.png" />
              <Callout>Queries from the SQL Console run in a <strong>read-only</strong> transaction with a row limit and a timeout, so exploring production is safe.</Callout>
            </DocSection>

            <DocSection id="install-agent" eyebrow="Set up" title="Install a Fleet Agent">
              <p>
                The agent is a single binary, <Kbd>ibrahim-agent</Kbd>, for Linux, Windows, macOS, Docker and Kubernetes.
                It sends host metrics, collects logs, receives OpenTelemetry traces from apps on the same host, and runs
                commands you approve.
              </p>
              <Steps>
                <Step title="Create an enrollment token">
                  <p><strong>Fleet Agents → Add data</strong>, then pick your platform. The wizard shows the exact command with your token filled in.</p>
                  <Callout kind="note" title="Which token?">
                    <Kbd>ibrjoin_…</Kbd> enrolls <strong>one</strong> host. <Kbd>ibrfleet_…</Kbd> enrolls many — always use a fleet token for Kubernetes.
                  </Callout>
                  <DocImage alt="Add data wizard — choose platform" file="add-data-wizard.png" />
                </Step>
                <Step title="Run the install on your host">
                  <p className="font-medium text-foreground">Linux</p>
                  <CodeBlock
                    lang="bash"
                    code={`sudo install -m 0755 ibrahim-agent-linux-amd64 /usr/local/bin/ibrahim-agent
sudo ibrahim-agent install \\
  --url https://ibrahim.example.com/api/v1 \\
  --join-token ibrfleet_… \\
  --environment production

sudo ibrahim-agent status`}
                  />
                  <p className="font-medium text-foreground">Docker</p>
                  <CodeBlock
                    lang="bash"
                    code={`docker run -d --name ibrahim-agent --restart unless-stopped \\
  --pid host \\
  -e IBRAHIM_URL="https://ibrahim.example.com/api/v1" \\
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
  --set ibrahim.url="https://ibrahim.example.com/api/v1" \\
  --set ibrahim.joinToken="ibrfleet_…" \\
  --set ibrahim.environment="production" \\
  --set ibrahim.clusterName="prod-eu-1"   # must match the cluster name in Ibrahim`}
                  />
                  <p className="font-medium text-foreground">Windows (PowerShell as Administrator)</p>
                  <CodeBlock
                    lang="powershell"
                    code={`.\\ibrahim-agent-windows-amd64.exe install \`
  --url https://ibrahim.example.com/api/v1 \`
  --join-token ibrfleet_… \`
  --environment production`}
                  />
                </Step>
                <Step title="Confirm it is online">
                  <p>The host appears in <strong>Fleet Agents</strong> as <Badge variant="outline" className="border-emerald-500 text-emerald-500">online</Badge> and the wizard moves on to “telemetry arriving”.</p>
                  <DocImage alt="Fleet Agents list with a new online node" file="fleet-online.png" />
                </Step>
              </Steps>
              <Callout kind="tip" title="No agent possible?">
                Send telemetry straight from your app with OpenTelemetry — see{" "}
                <a href="#logs-traces" onClick={(e) => { e.preventDefault(); scrollToSection("logs-traces"); }} className="text-primary hover:underline">Logs, traces & events</a>.
              </Callout>
            </DocSection>

            {/* ─── Ship ───────────────────────────────────────────────── */}
            <DocSection id="deploy-targets" eyebrow="Ship" title="Deploy targets">
              <p>
                A deploy target answers <strong>where</strong> an application runs. Ibrahim does not own servers — it
                deploys onto infrastructure you already have. Create targets in <strong>Settings → Infrastructure</strong>.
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
                Deploys on an agent host run as an approved script. An admin who did not create the service approves it once in <strong>Settings → Infrastructure → Deploy services</strong>. Editing the script revokes the approval.
              </Callout>
              <DocImage alt="New deploy target dialog" file="deploy-target-new.png" />
            </DocSection>

            <DocSection id="deploy-app" eyebrow="Ship" title="Deploy an application">
              <Steps>
                <Step title="Start the wizard">
                  <p><strong>My Apps → New application</strong>, then choose a repository from your git connection.</p>
                  <DocImage alt="New application — pick a repository" file="app-new-repo.png" />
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
                  <DocImage alt="New application — detected settings as sentences" file="app-new-review.png" />
                </Step>
                <Step title="Create & deploy">
                  <p>The first build starts immediately. The app page shows a live timeline: build → release → deploy → healthy.</p>
                  <DocImage alt="Application overview with live deploy timeline" file="app-deploy-timeline.png" />
                </Step>
              </Steps>
              <Callout title="When a deploy fails">
                The app page explains the failure in plain language and, where it can, offers an <strong>Auto-fix</strong>. Switch logs between <strong>Simple</strong> and <strong>Technical</strong> for detail.
              </Callout>
              <p>An application has six tabs: <strong>Overview · Deployments · Pipeline · Observability · Domains · Settings</strong>.</p>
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
                  ["Approvals", "Pause before production until someone approves."],
                ]}
              />
              <p>
                <strong>Pipeline → Builds</strong> lists every run with logs, artifacts, test results and security findings.
                You can dispatch, cancel or retry a build there.
              </p>
              <DocImage alt="Pipeline canvas with jobs and steps" file="pipeline-canvas.png" />
              <DocImage alt="Build detail with test results and security card" file="build-detail.png" />
            </DocSection>

            <DocSection id="releases" eyebrow="Ship" title="Releases, promotion & rollback">
              <p>
                Every successful build creates a <strong>release</strong>: version, commit, image digest and artifacts.
                Releases never change.
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Promote</strong> — ship the exact release running in staging to production, without rebuilding.</li>
                <li><strong>Rollback</strong> — redeploy the previous release in one click from <strong>Deployments</strong>.</li>
                <li><strong>Revoke</strong> — block a bad release from being deployed again. Anything already running is untouched.</li>
                <li><strong>Canary</strong> — on Kubernetes, shift a percentage of traffic and roll back automatically if error rate or latency get worse.</li>
              </ul>
              <DocImage alt="Deployments tab — releases list with Promote and Rollback" file="releases.png" />
            </DocSection>

            <DocSection id="domains-scaling" eyebrow="Ship" title="Domains, env vars & scaling">
              <DocSubheading>Environment variables & secrets</DocSubheading>
              <p><strong>App → Settings → Environment</strong>. Secrets are stored encrypted. Compare two environments before promoting to spot a missing variable.</p>
              <DocSubheading>Domains</DocSubheading>
              <p><strong>App → Domains</strong>. Add a domain, point DNS as shown, and Ibrahim checks it and issues SSL. With Cloudflare connected you also see edge traffic and can purge cache for that host.</p>
              <DocSubheading>Scaling</DocSubheading>
              <p><strong>App → Settings → Scaling</strong>. Set a fixed instance count or autoscaling limits.</p>
              <DocImage alt="Domains tab with DNS check and certificate status" file="app-domains.png" />
            </DocSection>

            {/* ─── Observe ────────────────────────────────────────────── */}
            <DocSection id="logs-traces" eyebrow="Observe" title="Logs, traces & events">
              <DefList
                rows={[
                  [<Link key="l" href="/logs" className="text-primary hover:underline">Logs</Link>, "Search, histogram, facets and live tail over everything agents and apps send."],
                  [<Link key="t" href="/traces" className="text-primary hover:underline">Traces</Link>, "Request waterfalls, span detail, related logs and a service map."],
                  [<Link key="e" href="/events" className="text-primary hover:underline">Events</Link>, "What the platform recorded — deploys, alert firings, agent restarts, audit entries."],
                ]}
              />
              <Callout>Every search needs a <strong>time range</strong> (up to 7 days for logs and traces, 90 days for events). This keeps queries fast for everyone.</Callout>
              <DocSubheading>Send traces from your app</DocSubheading>
              <p>With an agent on the host, point your OpenTelemetry SDK at it — no token needed:</p>
              <CodeBlock lang="bash" code={`OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318\nOTEL_SERVICE_NAME=payment-service`} />
              <p>Without an agent, create a write-only token in <strong>Add data → Direct OTLP</strong>:</p>
              <CodeBlock
                lang="bash"
                code={`OTEL_EXPORTER_OTLP_ENDPOINT=https://ingest.ibrahim.example.com
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <ingest token>
OTEL_SERVICE_NAME=payment-service
OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production`}
              />
              <DocImage alt="Logs explorer with histogram and facets" file="logs-explorer.png" />
              <DocImage alt="Trace waterfall" file="trace-waterfall.png" />
            </DocSection>

            <DocSection id="services" eyebrow="Observe" title="Services & SLOs">
              <p>
                <strong>Services</strong> lists everything being monitored: HTTP probes, scraped metrics, services discovered
                from traces, and models. Open one to see uptime, error budget, latency panels and its alert rules.
              </p>
              <Steps>
                <Step title="Promote a detected service">Services that send traces appear under <strong>Detected</strong>. Promote one in a click.</Step>
                <Step title="Set an SLO">E.g. 99.9% of requests succeed over 30 days. The page shows how much error budget is left.</Step>
              </Steps>
              <DocImage alt="Service detail with SLO and error budget" file="service-slo.png" />
            </DocSection>

            <DocSection id="alerts" eyebrow="Observe" title="Alerts & incidents">
              <p><strong>Alerts → New alert rule</strong>, then pick what to watch:</p>
              <DefList
                rows={[
                  ["Service metric", "Error rate, latency, uptime of a monitored service."],
                  ["Logs", "Count of matching log lines — including “logs went quiet”."],
                  ["Traces", "Error spans, error rate, p95/p99 latency."],
                  ["Business metric", "A number from a dataset, e.g. orders per hour."],
                  ["Composite", "Fire when several other rules fire together."],
                ]}
              />
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Warn earlier</strong> — a softer threshold that notifies before the real one.</li>
                <li><strong>Channels</strong> — email, Telegram, Slack, Teams, WhatsApp, PagerDuty; with escalation steps.</li>
                <li><strong>Open an incident</strong> — firing creates an incident in <strong>Incidents</strong> with a timeline, and repeat firings add to it.</li>
                <li>From the alert table you can <strong>acknowledge</strong> or <strong>silence</strong> a firing alert.</li>
              </ul>
              <Callout kind="tip">In Logs or Traces, press <strong>Alert on this search</strong> to turn the current query into a rule.</Callout>
              <DocImage alt="New alert rule sheet" file="alert-rule.png" />
            </DocSection>

            <DocSection id="auto-fix" eyebrow="Observe" title="Auto-Fix">
              <p>
                Auto-Fix runs a remediation when a condition is met — restart a service, clear a disk, scale up. Every run
                is logged with what triggered it and what it did.
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Policies</strong> — trigger + action + limits on how often it may run.</li>
                <li><strong>Maintenance windows</strong> — pause automation during planned work.</li>
                <li><strong>Kill switch</strong> — stops all automation in the workspace immediately.</li>
              </ul>
              <DocImage alt="Auto-Fix policies and execution log" file="auto-fix.png" />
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
                  ["Task kinds", "Script, HTTP, SQL transform, model question, container, sensor, subworkflow, report digest…"],
                  ["Runs on", "The platform, a Fleet Agent host, a Kubernetes Job or Docker."],
                  ["Reliability", "Per-task retry, resume from a failed task, skip or mark success, SLA alerts."],
                  ["Scale", "Fan out over a list, concurrency pools, backfill a date range."],
                ]}
              />
              <p>Open <strong>Workflows → Runs</strong> to follow a run live: the graph, a Gantt chart and each task’s logs.</p>
              <DocImage alt="Workflow builder canvas" file="workflow-builder.png" />
              <DocImage alt="Workflow run detail with Gantt" file="workflow-run.png" />
            </DocSection>

            <DocSection id="state-machines" eyebrow="Automate" title="State machines">
              <p>
                Model long-lived processes — an order, an approval, an onboarding — as states and transitions. Define the
                machine visually, then create instances and move them through it via the API or workflows.
              </p>
              <DocImage alt="State machine editor" file="state-machine.png" />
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
              <DocImage alt="Dataset editor — fields and preview" file="dataset-fields.png" />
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
              <DocImage alt="Dashboard studio in edit mode" file="dashboard-studio.png" />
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
              <DocImage alt="Share dialog — People, Public link, Embed" file="dashboard-share.png" />
            </DocSection>

            {/* ─── Infrastructure ─────────────────────────────────────── */}
            <DocSection id="fleet" eyebrow="Infrastructure" title="Fleet Agents">
              <p>Click a node to open its drawer:</p>
              <DefList
                rows={[
                  ["Overview / Workload", "CPU, memory, disk, load per core, containers and top processes, plus a headroom verdict."],
                  ["Collectors", "Which logs to collect, OTLP receive and trace sampling."],
                  ["Terminal / Files", "Browser shell and file transfer — only if enabled on the agent."],
                  ["Commands / Policy", "Run approved commands and control what the agent may do."],
                ]}
              />
              <p><strong>Fleet Agents → Updates</strong> upgrades agents in stages with automatic rollback if a new version misbehaves.</p>
              <DocImage alt="Node drawer — Workload tab" file="node-workload.png" />
            </DocSection>

            <DocSection id="kubernetes" eyebrow="Infrastructure" title="Kubernetes">
              <p>
                <strong>Kubernetes → Connect</strong> with a kubeconfig. Browse workloads across clusters, compare them,
                search every cluster at once, run operations (scale, restart), manage access and open a pod shell.
              </p>
              <DocImage alt="Cluster detail — resources" file="k8s-cluster.png" />
            </DocSection>

            <DocSection id="cloud-cost" eyebrow="Infrastructure" title="Cloud & cost">
              <p>
                <strong>Cloud</strong> connects AWS, Azure, GCP, DigitalOcean and others to list live resources.{" "}
                <strong>Cost</strong> shows server estimates and the provider bill: drill into any service, compare with the
                previous period, and see credits, commitments and anomalies.
              </p>
              <p><strong>Analyze this bill</strong> asks the AI for a written explanation — it only cites services and resources that really exist on your bill.</p>
              <DocImage alt="Cloud cost breakdown" file="cloud-cost.png" />
            </DocSection>

            <DocSection id="cloudflare" eyebrow="Infrastructure" title="Cloudflare">
              <p>
                Connect a Cloudflare token in <strong>Settings → Cloudflare</strong>. Then manage zones: DNS records, SSL,
                cache and settings, analytics, threats and firewall rules. Risky changes (a catch-all block, purge
                everything) always ask for confirmation.
              </p>
              <DocImage alt="Cloudflare zone — Analytics tab" file="cloudflare-zone.png" />
            </DocSection>

            {/* ─── More tools ─────────────────────────────────────────── */}
            <DocSection id="api-tools" eyebrow="More tools" title="API tools">
              <DefList
                rows={[
                  ["API Client", "Send requests, save them to collections, import Postman."],
                  ["API Catalog", "Browse OpenAPI specs and “Try it” in the same client."],
                  ["Environments", "Variables like {{base_url}} shared by requests."],
                  ["Endpoint Runner", "Run a collection in order with assertions."],
                  ["Mock Servers", "Fake endpoints — or real SQL-backed endpoints — for frontend work."],
                  ["JSON Crack", "Visualize a JSON payload as a graph."],
                ]}
              />
              <Callout>If a local API blocks the browser with CORS, add its host in <strong>Settings → Server Egress</strong> and send from the server instead.</Callout>
              <DocImage alt="API Client with request and response" file="api-client.png" />
            </DocSection>

            <DocSection id="assistant" eyebrow="More tools" title="AI assistant">
              <p>
                The assistant answers questions about your workspace using read-only tools — logs, traces, alerts, apps,
                datasets, clusters. It runs on a model you register in <strong>Model Registry</strong> (Ollama, OpenAI-compatible, Anthropic, Gemini…).
              </p>
              <Steps>
                <Step title="Register a model">Model Registry → New → pick a provider and test the connection.</Step>
                <Step title="Choose it for the assistant">Assistant → Settings.</Step>
                <Step title="Ask">Open <strong>Assistant</strong>, or press <strong>Explain this</strong> on any supported page.</Step>
              </Steps>
              <Callout kind="note" title="It never changes things on its own">
                When the assistant wants to create or change something, it becomes a <strong>proposed change</strong> that a person approves.
              </Callout>
              <DocImage alt="Assistant conversation with tool calls" file="assistant.png" />
            </DocSection>

            <DocSection id="support" eyebrow="More tools" title="Support desk">
              <p>
                A help desk connected to your technical data. Customer messages from email, Telegram, Slack, WhatsApp or the
                browser widget become <strong>cases</strong> with SLAs.
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>AI analysis</strong> — triage, summary, similar cases.</li>
                <li><strong>Technical correlation</strong> — the deploys, alerts, logs and traces around the customer’s problem.</li>
                <li><strong>Customer portal</strong> — customers sign in by email link to follow their cases.</li>
              </ul>
              <DocImage alt="Support case detail with AI and correlation panels" file="support-case.png" />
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
              <div className="overflow-x-auto rounded-lg border border-border/60">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Symptom</th>
                      <th className="px-3 py-2">Fix</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ["Login succeeds but you are bounced back to /login", "The web app origin is missing from CORS_ORIGINS on the API. It must match exactly, including the port."],
                      ["Register page says registration is closed", "Set ALLOW_REGISTRATION=1 on the API, or ask an admin to add you in Settings → Members."],
                      ["First deploy fails with target_required", "Create a deploy target and mark it default in Settings → Infrastructure."],
                      ["Deploy to a fleet agent host fails closed", "The deploy script needs approval by a second admin — Settings → Infrastructure → Deploy services."],
                      ["Kubernetes agents crash-loop with 401", "A one-time ibrjoin_ token was used. Create a fleet token (ibrfleet_) and helm upgrade."],
                      ["Kubernetes logs don’t show on the cluster page", "ibrahim.clusterName must equal the cluster’s name in Ibrahim."],
                      ["Log search says time_range_required / too wide", "Pick a time range — up to 7 days for logs and traces."],
                      ["Telemetry rejected with 429", "The workspace hit its ingest rate or daily quota. See Settings → Telemetry."],
                      ["Assistant ignores tools or forgets context on Ollama", "Raise OLLAMA_NUM_CTX on the API — the default context is too small."],
                    ].map(([s, f]) => (
                      <tr key={s} className="border-t border-border/60">
                        <td className="px-3 py-2 align-top font-medium text-foreground">{s}</td>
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
                <details key={q} className="group rounded-lg border border-border/60 bg-card px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-foreground">
                    {q}
                    <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-muted-foreground">{a}</p>
                </details>
              ))}
            </DocSection>

            <DocSection id="glossary" eyebrow="Reference" title="Glossary">
              <DefList
                rows={[
                  ["Artifact", "A file produced by a build, stored with the release."],
                  ["Canary", "Sending a small share of traffic to a new release before all of it."],
                  ["Connector / Connection", "Saved credentials for an external system."],
                  ["Enrollment token", "One-time (ibrjoin_) or fleet (ibrfleet_) token an agent exchanges for its identity."],
                  ["Error budget", "How much failure an SLO still allows in its window."],
                  ["Incident", "A case opened when an alert fires, tracking the response."],
                  ["OTLP", "OpenTelemetry protocol — the standard way apps send logs, traces and metrics."],
                  ["Runtime", "How an app runs: container, script, static or managed."],
                  ["Semantic field", "A named, typed dataset column (dimension or metric) that charts use."],
                  ["SLO", "Service level objective — a reliability target such as 99.9% success."],
                  ["Vault", "Encrypted server-side storage for secrets."],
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
