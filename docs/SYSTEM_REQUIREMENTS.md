# Ibrahim — System Requirements

> **Version:** 1.0  
> **Date:** 2026-04-12  
> **Status:** In Progress

---

## 1. Vision & Purpose

Ibrahim is a **unified software operations platform** — a single control plane that covers the entire software lifecycle from first code push to live infrastructure health.

It eliminates the context-switching tax of maintaining separate tools by consolidating:

| Replaced Tool | Ibrahim Module |
|---|---|
| GitHub Actions | CI/CD Pipeline Engine |
| Vercel / Railway | Deployment Manager |
| Prefect / Airflow | Workflow & Automation Engine |
| Grafana | Metrics & Dashboards |
| Kibana | Log Search & Discovery |
| PagerDuty / Alertmanager | Alerts & Incident Management |

**One platform. One UI. One control plane.**

---

## 2. Core Principles

1. **Unified data model** — every event (log, metric, deployment, pipeline run) flows through a common data layer queryable from anywhere in the UI.
2. **Connector-first** — the platform is only as powerful as its integrations; all data sources and notification channels are first-class citizens configured through the Integrations settings.
3. **Code-optional automation** — workflows can be built visually (trigger → source → transform → action) or expressed as Python/Node.js code.
4. **Context-aware navigation** — the sidebar tree links data sources directly to their views (dashboards, discover, console) so operators never lose context.
5. **Observable by default** — every internal action (deployment, workflow run, alert) is itself logged and visible within the platform.

---

## 3. System Modules

### 3.1 Overview Dashboard

**Purpose:** High-level health snapshot across all connected systems.

**Functional requirements:**
- Display cluster health status (green / yellow / red) aggregated across all Elasticsearch connections
- Show total indices, document count, active nodes, and error rate (24h)
- Render a time-series error rate chart for the last 24 hours
- List the most recent active alerts with severity badges
- Refresh data on demand and on configurable polling interval

**Current status:** Implemented (mock data)

---

### 3.2 Log Search & Discovery (Elasticsearch / Discover)

**Purpose:** Full-text, filter-driven search over log data — equivalent to Kibana Discover.

**Functional requirements:**
- Select active Elasticsearch cluster and target index pattern from the sidebar
- Execute KQL / Lucene / raw DSL queries against the selected index
- Display results in a sortable, paginated table with expandable JSON document viewer
- Show a histogram (bar chart) of document counts over the selected time window
- Support column selection and field filtering
- Filter by log level: `error`, `warn`, `info`, `debug`
- Time range picker (last 15m, 1h, 6h, 24h, 7d, custom)
- Save searches for reuse inside workflows
- Right panel for full JSON document inspection

**Sub-pages:**
- `/elasticsearch/discover` — log search interface
- `/elasticsearch/indices` — index management (list, health, document count, size)
- `/elasticsearch/health` — cluster node health, shard allocation
- `/elasticsearch/dashboard` — pre-built metrics panels for a selected index
- `/elasticsearch/console` — raw Dev Tools console for DSL queries

**Current status:** Implemented (mock data)

---

### 3.3 Metrics & Dashboards

**Purpose:** Grafana-equivalent metrics visualization.

**Functional requirements:**
- Build dashboards composed of panels: line charts, bar charts, stat cards, gauges, tables
- Each panel queries a connected data source (Elasticsearch, PostgreSQL, MySQL, MongoDB, REST API)
- Support templating variables (e.g., `$host`, `$env`) to make dashboards reusable across environments
- Dashboard auto-refresh at configurable intervals
- Export dashboard as PNG or shareable link
- Annotate dashboards with deployment or alert events

**Current status:** Page stub exists (`/dashboards`)

---

### 3.4 Alerts & Incident Management

**Purpose:** Threshold-based alerting with acknowledgement and escalation.

**Functional requirements:**
- Define alert rules with conditions (e.g., `CPU > 90% for 5m`, `p99 latency > 500ms`)
- Severity levels: `critical`, `warning`, `info`
- Alert states: `active`, `acknowledged`, `resolved`
- Notification channels: Slack, Email, Webhook (PagerDuty), Telegram (configured via Integrations)
- Alert history log with timestamps and resolution notes
- Silencing / snooze with expiry
- Escalation policy: if unacknowledged after N minutes → notify secondary channel

**Current status:** Implemented (mock data, `/alerts`)

---

### 3.5 Workflow & Automation Engine

**Purpose:** Prefect/Airflow-equivalent scheduled and event-driven task runner.

**Functional requirements:**

**Workflow anatomy — four steps:**

```
[Trigger] → [Data Source + Query] → [Transform (code)] → [Action]
```

| Step | Options |
|---|---|
| Trigger | Cron schedule, fixed interval, webhook, alert condition |
| Source | Any connected data source (ES, PostgreSQL, MySQL, MongoDB, REST API) |
| Transform | Python or Node.js function with access to query results |
| Action | Slack message, Email, Webhook, Telegram, index back to Elasticsearch, call K8s API |

**Additional requirements:**
- Workflow list view with active / paused status toggle
- Per-workflow execution history (timestamp, duration, status, output)
- Execution metrics: total runs (24h), success rate, error count
- Inline code editor with Python / Node.js toggle
- Template variables in message bodies (`{{variable}}` syntax)
- Dry-run mode to test without triggering the action step

**Current status:** Implemented — create flow, list view, mock execution data (`/workflows`)

---

### 3.6 CI/CD Pipeline Engine

**Purpose:** GitHub Actions-equivalent pipeline runner embedded in the platform.

**Functional requirements:**
- Connect to Git providers: GitHub, GitLab, Bitbucket (via OAuth or personal access token)
- Trigger pipelines on: push, pull request, tag, manual dispatch, schedule
- Pipeline definition in YAML (compatible syntax with GitHub Actions) or visual builder
- Built-in steps: checkout, install dependencies, run tests, build, Docker build/push, deploy
- Pipeline run log streaming (real-time stdout/stderr)
- Status badges per pipeline (passing / failing / running)
- Branch-level pipeline rules (e.g., only deploy `main` to production)
- Secret management scoped per workspace or per pipeline
- Integration with Deployment Manager (trigger a deployment on pipeline success)

**Current status:** Not yet built

---

### 3.7 Deployment Manager

**Purpose:** Vercel + Railway-equivalent deploy control panel.

**Functional requirements:**
- Track deployments per service: name, version/commit SHA, environment, status, timestamp
- Support deployment targets: Kubernetes (via kubeconfig), Docker Swarm, bare-metal SSH, Vercel API, Railway API
- Deployment strategies: rolling update, blue/green, canary
- One-click rollback to a previous deployment
- Environment variable management per service per environment (dev / staging / prod)
- Deployment timeline view: show which commit is live in each environment
- Health check integration: mark deployment unhealthy if service fails readiness probe
- Annotate observability dashboards with deployment events (vertical line on metrics charts)

**Current status:** Not yet built

---

### 3.8 Infrastructure Management

**Purpose:** Server and container fleet visibility and control.

**Functional requirements:**
- Node inventory: hostname, IP, OS, CPU/RAM specs, role tags
- Real-time resource utilization per node (CPU, memory, disk, network I/O)
- Container / pod list with status, image version, resource usage
- SSH terminal access to managed nodes (browser-based)
- Log streaming from containers / systemd services
- Cost estimation view (for cloud-hosted nodes)
- Kubernetes integration: namespace list, pod list, deployment list, event log

**Current status:** Not yet built

---

## 4. Integration Layer (Connectors)

All external data sources and notification channels are configured in **Settings → Integrations**.

### 4.1 Data Source Connectors

| Connector | Key Config Fields | Purpose |
|---|---|---|
| **Elasticsearch** | Node URL, Username/Password or API Key, Index prefix, SSL verify | Log storage, metrics, full-text search |
| **PostgreSQL** | Host, Port, Database, Username, Password, SSL mode | Relational data queries, workflow sources |
| **MySQL** | Host, Port, Database, Username, Password, SSL | Legacy relational database support |
| **MongoDB** | Connection URI or Host/Database/Auth, SSL | Document database queries |
| **REST API (Bearer Token)** | Token value, Base URL, Header name, Prefix | External metrics APIs, webhook sources |

### 4.2 Notification & Action Channels

| Channel | Key Config Fields | Used By |
|---|---|---|
| **Telegram** | Bot Token, Chat ID, Parse mode, Webhook URL | Alerts, Workflow actions |
| Slack _(planned)_ | Webhook URL, OAuth token | Alerts, Workflow actions |
| Email _(planned)_ | SMTP Host, Port, From address, Credentials | Alerts, Workflow actions |
| PagerDuty _(planned)_ | Integration key | Critical alert escalation |

### 4.3 Connection Management

- Each connector supports **Test Connection** before saving
- Saved connectors appear in the Sidebar tree under their type group (Elasticsearch, SQL, API)
- Connection status is shown as a live indicator (green = connected, red = error)
- Credentials are stored encrypted at rest; displayed only via masked secret fields with show/hide toggle

---

## 5. Data Flow Architecture

```
┌────────────────────────────────────────────────────────┐
│                     External World                      │
│  Git Repos  │  Servers/K8s  │  Databases  │  APIs      │
└──────┬───────────────┬────────────┬────────────┬───────┘
       │               │            │            │
       ▼               ▼            ▼            ▼
┌─────────────────────────────────────────────────────────┐
│                  Ibrahim Connector Layer                  │
│  Git OAuth  │  SSH/K8s API  │  DB Drivers  │  HTTP      │
└──────┬───────────────┬────────────┬────────────┬────────┘
       │               │            │            │
       ▼               ▼            ▼            ▼
┌─────────────────────────────────────────────────────────┐
│                   Ibrahim Core Engine                    │
│                                                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────┐  │
│  │ Pipeline │  │ Deploy   │  │ Workflow │  │ Alert  │  │
│  │ Runner   │  │ Manager  │  │ Engine   │  │ Engine │  │
│  └──────────┘  └──────────┘  └──────────┘  └────────┘  │
│                                                          │
│  ┌─────────────────────────────────────────────────┐    │
│  │             Unified Event Store                  │    │
│  │  (Elasticsearch — logs, events, run history)    │    │
│  └─────────────────────────────────────────────────┘    │
└──────────────────────────┬──────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│                     Ibrahim UI (Next.js)                 │
│                                                          │
│  Overview │ Discover │ Dashboards │ Alerts │ Workflows   │
│  CI/CD    │ Deploy   │ Infra      │ Settings             │
└─────────────────────────────────────────────────────────┘
```

---

## 6. Navigation Structure

```
Ibrahim
├── Overview                        /
├── Elasticsearch
│   ├── [cluster] → Dashboard       /elasticsearch/dashboard
│   ├── [cluster] → Discover        /elasticsearch/discover
│   ├── [cluster] → Indices         /elasticsearch/indices
│   ├── [cluster] → Health          /elasticsearch/health
│   └── [cluster] → Console         /elasticsearch/console
├── Dashboards                      /dashboards
├── Alerts                          /alerts
├── Workflows & Alerts              /workflows
├── CI/CD Pipelines                 /pipelines          (planned)
├── Deployments                     /deployments        (planned)
├── Infrastructure                  /infrastructure     (planned)
└── Settings
    └── Integrations                /settings
        ├── Elasticsearch
        ├── PostgreSQL
        ├── MySQL
        ├── MongoDB
        ├── Bearer Token (REST API)
        └── Telegram
```

---

## 7. Non-Functional Requirements

### 7.1 Performance
- Initial page load (LCP) < 2s on a standard connection
- Log search results rendered within 500ms of query response
- Dashboard panels load in parallel (not sequentially)
- Pipeline log streaming latency < 1s (Server-Sent Events or WebSocket)

### 7.2 Security
- All credentials stored encrypted at rest (AES-256 or equivalent)
- Secret fields masked in UI; accessible via show/hide toggle with audit log entry
- Role-based access control (RBAC): Owner, Admin, Editor, Viewer
- API tokens scoped with minimum required permissions
- All outbound connector calls use TLS; SSL verification configurable per connector
- Session management with configurable timeout

### 7.3 Reliability
- Workflow execution failures do not affect unrelated workflows
- Alert engine runs independently of UI availability
- Data source connection failures surface as connector status errors, not application crashes
- Optimistic UI: form saves acknowledge immediately; sync errors surface non-destructively

### 7.4 Usability
- All configuration pages accessible within 2 clicks from any screen
- Sidebar tree preserves selection context across page navigation
- Responsive layout supporting viewport widths from 1280px upward
- Dark mode supported (default); light mode toggle available
- Keyboard navigation for all interactive components

### 7.5 Extensibility
- Connector system designed for additional data source types without UI restructure
- Workflow action types pluggable (add new channel without breaking existing workflows)
- Dashboard panel types extensible (add new chart type independently)

---

## 8. Tech Stack (Current)

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| Language | TypeScript |
| UI Components | shadcn/ui (`@base-ui/react`) |
| Styling | Tailwind CSS v4 |
| Charts | Recharts |
| State Management | Zustand (`lib/store.ts`) |
| Icons | Lucide React |

---

## 9. Current Build Status

| Module | Status |
|---|---|
| Overview Dashboard | ✅ Built (mock data) |
| Elasticsearch Discover | ✅ Built (mock data) |
| Elasticsearch Indices | ✅ Built (mock data) |
| Elasticsearch Health | ✅ Built (mock data) |
| Elasticsearch Dashboard | ✅ Built (mock data) |
| Elasticsearch Console | ✅ Built (mock data) |
| Alerts | ✅ Built (mock data) |
| Workflows & Automation | ✅ Built (mock data) |
| Data Sources list | ✅ Built (mock data) |
| Integrations / Settings | ✅ Built (functional UI, no backend) |
| Dashboards (custom) | 🔲 Stub only |
| CI/CD Pipelines | 🔲 Not started |
| Deployment Manager | 🔲 Not started |
| Infrastructure | 🔲 Not started |
| Backend / API layer | 🔲 Not started |
| Auth / RBAC | 🔲 Not started |
| Real data connections | 🔲 Not started |

---

## 10. Glossary

| Term | Definition |
|---|---|
| **Connector** | A configured connection to an external data source or notification channel |
| **Workspace** | A logical grouping of connectors, dashboards, workflows, and users |
| **Index Pattern** | A wildcard expression matching one or more Elasticsearch indices (e.g., `logs-*`) |
| **Workflow** | An automated task defined as Trigger → Source → Transform → Action |
| **Pipeline** | A CI/CD sequence of steps triggered by a code event |
| **Deployment** | A tracked release of a service version to a target environment |
| **Alert Rule** | A condition evaluated on a recurring basis that fires a notification when breached |
