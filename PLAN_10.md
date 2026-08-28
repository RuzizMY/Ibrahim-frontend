Absolutely. I would give your coding AI a **product/architecture master prompt**, rather than simply saying "build a helpdesk." This makes it understand that the product is an **AI-native support + ITSM + diagnostics + observability platform**.

# Build an AI-Native IT Support, Incident Management, Diagnostic & Observability SaaS Platform

## 0. Existing Ibrahim Reuse Contract

This plan is an extension of the existing Ibrahim platform. Do **not** implement it as a second SaaS foundation or a parallel product.

The new work is the **Support Operations domain**:

```text
support cases
customers / contacts
case conversations
case messages
case evidence
case tasks
case SLA
case timelines
support inbox
browser diagnostic SDK
customer portal
support channel adapters
```

Everything below must connect to existing Ibrahim modules where they already exist.

### Reuse Existing Features

| Need in PLAN_10 | Existing Ibrahim feature to reuse |
|---|---|
| Tenant / organization boundary | `workspaces`; every support row uses `workspaceId` |
| Users / membership / base RBAC | `workspaces`, `members`, `Role = viewer/editor/admin/owner` |
| API auth and SDK ingest tokens | `apiTokens`; add support/diagnostic scopes instead of a new API key system |
| Secret storage for channel credentials | `dataSources` masked secrets / vault behavior |
| Email, Slack, Telegram send paths | Existing connector types: `email_smtp`, `resend`, `slack`, `telegram` |
| Generic integrations | Existing `dataSources` + integration marketplace patterns |
| AI provider selection | Model Registry + Assistant settings |
| AI tool execution and approvals | Assistant tool registry + action request approval flow |
| RAG / runbooks / knowledge | Pages + Assistant context indexing |
| Workflow builder and runs | Existing Workflows DAG engine |
| Workflow notifications | Existing workflow actions: Slack, email, Telegram, webhook |
| Logs / traces / metrics | Existing telemetry, observe, logs, traces, dashboards |
| Deployment correlation | Existing Applications, Pipelines, Deployments, Kubernetes, Cloud modules |
| Object-style large artifacts | Reuse existing attachment/object-storage patterns; do not store binaries in relational rows |
| API client behavior | Existing `lib/api/client.ts` workspace scoping, idempotency, errors, streaming |
| Navigation/layout | Existing `AppLayout`, `Sidebar`, `components/ui/*`, TanStack Query hooks |

### Eliminate / Do Not Rebuild

Do not create these as separate systems:

* A separate `tenant_id` / `organization_id` hierarchy.
* A separate AI gateway table or credentials store.
* A separate workflow engine.
* A separate knowledge-base editor.
* A separate integration/channel credential store.
* A separate audit/action approval path for AI.
* A new frontend component framework such as Material UI.
* A second services/deployments/applications model.

Where PLAN_10 names one of these, read it as **extend the existing Ibrahim module**.

### UI Placement

Add support UI using existing layout and components:

```text
Sidebar
 └── Support
     ├── Inbox
     ├── Cases
     ├── Customers
     ├── Incidents
     ├── SLA
     └── Channels
```

Recommended routes:

```text
/support
/support/inbox
/support/cases
/support/cases/[id]
/support/customers
/support/customers/[id]
/support/incidents
/support/sla
/support/channels
/portal/support
```

Case detail should embed or link existing surfaces instead of copying them:

```text
AI panel        -> Assistant scoped to case
Logs panel      -> Logs / telemetry APIs filtered by traceId, service, app, time
Trace panel     -> Traces detail
Deploy panel    -> Deployments / app timeline
Workflow panel  -> Workflow runs and case-triggered automations
Knowledge panel -> Pages / Assistant context citations
```

### Canonical Naming

Use Ibrahim's existing names in code:

```text
workspaceId  = tenant boundary
workspace    = organization/account in UI copy when needed
sourceId     = connected channel / integration
applicationId = existing application facade
serviceId    = observed/deployable service where applicable
```

Do not introduce `tenantId` or `organizationId` in new frontend/API TypeScript types unless a backend response already uses that legacy name.

---

## 1. Product Vision

Build a production-grade, multi-tenant SaaS platform for IT support, customer support, incident management, technical investigation, workflow automation, browser diagnostics, and AI-assisted troubleshooting.

This must NOT be designed as a basic ticketing/helpdesk system.

The core concept is:

```text
Any Support Source
        ↓
Unified Support Event
        ↓
AI Triage & Classification
        ↓
Existing Case / New Case / Existing Incident
        ↓
Evidence Collection
        ↓
AI Investigation
        ↓
Workflow / Human / Automation
        ↓
Resolution
        ↓
Knowledge Base / Future AI Learning
```

The platform must allow support requests to originate from:

* Email
* WhatsApp
* Telegram
* Web chat
* Embedded website widget
* Browser diagnostic SDK
* REST API
* Slack
* Microsoft Teams
* Future communication channels

All channels must be normalized into a unified internal event model so the core platform is channel-independent.

The system must also provide an embeddable JavaScript SDK that allows any website/application to add a floating support button.

---

# 2. Core Product Positioning

The platform should combine three major products:

### A. ITSM / Support

* Tickets
* Cases
* Incidents
* Problems
* Service requests
* Tasks
* SLA
* Escalation
* Assignment
* Approval
* Customer communication
* Knowledge base

### B. Technical Diagnostics / Observability

* Browser errors
* JavaScript console logs
* Network requests
* Screenshots
* User remarks
* Browser information
* Application information
* Backend logs
* Metrics
* Distributed traces
* Deployment information

### C. AI Operations

* AI triage
* AI classification
* AI summarization
* AI case correlation
* AI investigation
* AI root-cause analysis
* AI workflow recommendations
* AI-generated tasks
* RAG
* Runbook execution
* Local AI
* External AI providers

The key differentiator is:

> Turn a user complaint into a technically actionable investigation with evidence, correlation, workflow, and root-cause analysis.

---

# 3. High-Level Architecture

Implement the system using modular architecture.

```text
                    CHANNELS
 ┌────────┬──────────┬───────────┬───────────┐
 │ Email  │ WhatsApp │ Telegram  │ Web Widget│
 └───┬────┴─────┬────┴─────┬─────┴─────┬─────┘
     │          │          │           │
     └──────────┴──────────┴───────────┘
                       │
                       ▼
              INGESTION GATEWAY
                       │
                       ▼
             UNIFIED EVENT MODEL
                       │
                       ▼
                AI TRIAGE ENGINE
                       │
             ┌─────────┴─────────┐
             ▼                   ▼
        EXISTING CASE         NEW CASE
             │                   │
             └─────────┬─────────┘
                       ▼
                CASE ENGINE
                       │
         ┌─────────────┼──────────────┐
         ▼             ▼              ▼
     Evidence       Workflow         AI
         │             │              │
         ▼             ▼              ▼
   Diagnostics     Automation    Investigation
         │             │              │
         └─────────────┼──────────────┘
                       ▼
               RESOLUTION ENGINE
                       │
                       ▼
                KNOWLEDGE BASE
```

The architecture must be API-first.

Every major feature must have a backend API.

---

# 4. Workspace-Tenant Architecture

The platform is SaaS and must keep Ibrahim's existing tenant model:

```text
Tenant = workspace
Primary scoped column = workspaceId
```

In product copy, a workspace may be described as an organization/account, but the implementation must not add a second tenant or organization boundary.

The workspace must support:

```text
Workspace
 ├── Users
 ├── Roles / memberships
 ├── Applications
 ├── Customers
 ├── Support Channels
 ├── Cases
 ├── Incidents
 ├── Workflows
 ├── Knowledge
 ├── AI Providers
 └── Integrations
```

Every workspace-owned entity must be workspace-isolated.

Implement support-domain entities with:

* workspaceId
* existing workspace RBAC
* existing API token pattern, extended with support scopes
* service accounts only if they reuse the API token/auth model
* audit logs
* workspace-level AI configuration through Assistant settings
* workspace-level data retention
* workspace-level integrations through data sources/connectors
* workspace-level workflow permissions

Never allow cross-tenant data access.

---

# 5. Unified Support Event Model

Create a common event abstraction.

Example:

```typescript
interface SupportEvent {
  id: string;
  workspaceId: string;

  channel:
    | "EMAIL"
    | "WHATSAPP"
    | "TELEGRAM"
    | "WEB_CHAT"
    | "BROWSER_SDK"
    | "SLACK"
    | "TEAMS"
    | "API";

  externalConversationId?: string;
  externalMessageId?: string;

  actor: {
    type: "CUSTOMER" | "AGENT" | "SYSTEM" | "BOT";
    externalId?: string;
    name?: string;
    email?: string;
    phone?: string;
  };

  content?: {
    text?: string;
    html?: string;
  };

  attachments?: Attachment[];

  metadata: Record<string, unknown>;

  timestamp: string;
}
```

All channel adapters must convert their native messages into this model.

---

# 6. Channel Adapter Architecture

Do NOT hard-code communication logic into the case engine.

Implement adapters:

```text
ChannelAdapter
 ├── EmailAdapter
 ├── WhatsAppAdapter
 ├── TelegramAdapter
 ├── WebChatAdapter
 ├── SlackAdapter
 ├── TeamsAdapter
 └── BrowserSDKAdapter
```

Each adapter should support, where applicable:

```text
receive message
send message
receive attachment
send attachment
conversation lookup
identity mapping
webhook handling
retry
idempotency
```

The platform must be extensible so new channels can be added without changing the core case engine.

---

# 7. Email Support

Implement:

* inbound email ingestion
* outbound email
* email threading
* message-ID tracking
* attachment handling
* sender identity matching
* automatic case creation
* case reply by email
* email-to-case
* case-to-email
* email deduplication

Do not create duplicate cases for every email in an existing conversation.

---

# 8. WhatsApp and Telegram

Create provider-independent interfaces.

For example:

```text
MessagingProvider
 ├── WhatsAppProvider
 └── TelegramProvider
```

Messages must enter the same unified event pipeline.

Do not let WhatsApp-specific logic leak into the Case domain.

---

# 9. Browser Support SDK

Create a separate JavaScript/TypeScript SDK package.

Example installation:

```html
<script src="https://cdn.example.com/support.js"></script>
```

Example:

```javascript
Support.init({
  workspaceId: "ws_123",
  applicationId: "app_123",
  user: {
    id: "user_123",
    email: "user@example.com"
  }
});
```

After initialization, show a configurable floating support button.

Example:

```text
┌──────────────────────────────────┐
│                                  │
│       Customer Application       │
│                                  │
│                                  │
│                             [ ? ]│
└──────────────────────────────────┘
```

The widget must be customizable:

* position
* icon
* color
* text
* language
* theme
* tenant branding
* application branding
* custom CSS
* feature visibility

---

# 10. Browser Diagnostic Capture

The SDK must allow the user to report a problem.

When clicked:

```text
Report a Problem

What happened?

[ User description ]

[ Take Screenshot ]

[ Attach File ]

[ Submit ]
```

Before submission, collect:

### Page information

```text
URL
route
page title
referrer
viewport
screen resolution
timestamp
timezone
language
```

### Browser

```text
browser
browser version
OS
device
user agent
```

### Console

Capture:

```text
console.log
console.info
console.warn
console.error
```

Only capture logs within a configurable time window.

Default:

```text
last 5 minutes
```

### JavaScript errors

Capture:

```text
window.onerror
unhandledrejection
stack trace
error message
source
line
column
```

### Network diagnostics

Capture relevant requests:

```text
method
URL
status
duration
timestamp
request size
response size
error
```

Where technically possible, correlate requests with:

```text
trace_id
request_id
correlation_id
```

Do NOT capture sensitive request/response bodies by default.

---

# 11. Screenshot System

The SDK must support screenshot capture.

Features:

* screenshot current page
* screenshot visible viewport
* optional full-page screenshot
* image compression
* annotation
* drawing
* arrow
* rectangle
* blur
* text
* crop

Allow users to mark the problem:

```text
[ screenshot ]

        ┌─────────────┐
        │ ERROR HERE  │
        └─────────────┘
              ↑
```

Upload screenshots to object storage.

Never store large binary files directly inside the primary relational database.

---

# 12. Privacy and Redaction

This is mandatory.

The SDK must implement configurable redaction.

Automatically redact:

```text
Authorization headers
Cookies
Set-Cookie
Bearer tokens
JWTs
API keys
passwords
credit card numbers
CVV
secrets
session tokens
```

Allow tenant administrators to define custom sensitive fields.

Example:

```json
{
  "redaction": {
    "headers": [
      "authorization",
      "cookie"
    ],
    "fields": [
      "password",
      "token",
      "secret"
    ]
  }
}
```

The browser SDK must never expose private credentials to the support platform.

---

# 13. Case Engine

Create a central Case domain.

Case types:

```text
TICKET
INCIDENT
PROBLEM
SERVICE_REQUEST
QUESTION
BUG
SECURITY
```

Case states:

```text
NEW
TRIAGED
ASSIGNED
INVESTIGATING
WAITING_CUSTOMER
WAITING_ENGINEERING
WAITING_APPROVAL
RESOLVED
CLOSED
CANCELLED
```

A case should contain:

```text
Case
 ├── customer
 ├── requester
 ├── organization
 ├── application
 ├── conversations
 ├── messages
 ├── attachments
 ├── evidence
 ├── tasks
 ├── workflow executions
 ├── AI analysis
 ├── related cases
 ├── related incidents
 ├── related deployments
 ├── related logs
 ├── related traces
 ├── related metrics
 ├── timeline
 └── resolution
```

---

# 14. Case Correlation

The AI must determine whether a new incoming issue is:

```text
1. New case
2. Existing case
3. Existing incident
4. Existing problem
5. Duplicate
6. Related case
```

Use multiple signals:

```text
semantic similarity
customer
application
environment
error message
URL
endpoint
trace ID
time window
deployment
service
incident
```

Never rely exclusively on LLM similarity.

Use deterministic signals + vector similarity + AI reasoning.

The AI should return:

```json
{
  "classification": "RELATED_INCIDENT",
  "confidence": 0.94,
  "candidateId": "INC-123",
  "reasons": [
    "same application",
    "same HTTP 503 error",
    "same endpoint",
    "occurred within 5 minutes"
  ]
}
```

Require human confirmation for high-impact merges unless an administrator explicitly enables automatic correlation.

---

# 15. AI Gateway / Assistant Reuse

Reuse Ibrahim's existing Model Registry and Assistant provider abstraction. Extend it only where support triage, classification, vision, or embeddings require missing capabilities.

```text
AIProvider
 ├── OpenAI
 ├── Anthropic
 ├── Google
 ├── Azure OpenAI
 ├── AWS Bedrock
 ├── Local Ollama
 ├── Local vLLM
 └── Custom OpenAI-compatible endpoint
```

The support domain must call:

```text
Assistant / Model Registry service layer
```

rather than calling providers directly or creating a support-only AI credential store.

Support:

```text
chat
classification
structured output
embedding
vision
tool calling
streaming
```

Allow workspace-level configuration:

```text
Provider
Model
Temperature
Token limits
Data residency
External AI allowed
Local-only mode
```

These settings belong to the workspace Assistant/model settings, not to a separate support table.

---

# 16. AI Triage

When a case arrives, AI should extract:

```text
intent
category
subcategory
severity
priority
application
environment
customer
affected service
suspected component
sentiment
urgency
```

Example:

```json
{
  "category": "APPLICATION_ERROR",
  "subcategory": "PAYMENT",
  "severity": "HIGH",
  "priority": "P1",
  "application": "customer-portal",
  "service": "payment-service"
}
```

AI must explain its classification.

---

# 17. AI Investigation Engine

Create an investigation framework.

The AI should be able to inspect authorized sources:

```text
case evidence
screenshots
browser diagnostics
application logs
OpenTelemetry traces
metrics
deployments
Git commits
CI/CD pipelines
Kubernetes
servers
databases
knowledge base
runbooks
previous incidents
```

The AI should produce:

```text
Problem Summary

Evidence

Timeline

Possible Causes

Confidence

Recommended Next Steps

Related Incidents

Relevant Logs

Relevant Deployment

Potential Root Cause

Recommended Resolution
```

Every AI conclusion must distinguish:

```text
FACT
INFERENCE
RECOMMENDATION
```

Do not present guesses as facts.

---

# 18. Observability Integration

The platform must integrate with an external observability system.

Support:

```text
OpenTelemetry
Fluent Bit
OpenSearch
Elasticsearch
Prometheus
Grafana
```

The support case should be able to associate:

```text
logs
metrics
traces
spans
service
host
container
pod
deployment
```

Example:

```text
User Report
     ↓
POST /checkout
     ↓
HTTP 500
     ↓
Trace ID abc123
     ↓
checkout-service
     ↓
payment-service
     ↓
database timeout
```

Display this as a technical investigation timeline.

---

# 19. Deployment Correlation

Integrate with:

```text
GitHub
GitLab
CI/CD
Kubernetes
Docker
Vercel
Cloud providers
```

When an incident occurs, show:

```text
Last deployment
Previous deployment
Git commit
Author
Branch
Build
Pipeline
Changed services
Deployment timestamp
```

AI should be able to determine:

```text
"Did the incident begin after a deployment?"
```

Example:

```text
Deployment v1.8.21
14:31

Errors increased
14:34

First customer report
14:37
```

AI:

```text
Potential deployment correlation: HIGH
```

Again, present this as evidence-based correlation, not automatic certainty.

---

# 20. Workflow Engine Extensions

Reuse the existing visual workflow/DAG engine. Add support-specific triggers, conditions, actions, and AI nodes to the current workflow model.

Example:

```text
Trigger
   ↓
AI Classification
   ↓
Condition
   ├── HIGH → Incident
   └── LOW  → Ticket
```

Workflow nodes should include:

### Triggers

```text
Case Created
Message Received
Incident Created
Severity Changed
SLA Breached
Browser Error Detected
Deployment Detected
```

### Conditions

```text
IF
severity == P1

IF
application == payment

IF
error_count > 100

IF
customer == enterprise
```

### Actions

```text
Create Case
Create Incident
Assign Team
Assign User
Send Email
Send WhatsApp
Send Telegram
Send Slack
Create GitHub Issue
Create Jira Issue
Run HTTP Request
Query Logs
Query Metrics
Run AI Investigation
Create Task
Request Approval
Escalate
```

### AI nodes

```text
AI Classify
AI Summarize
AI Investigate
AI Extract
AI Recommend
AI Generate Response
```

---

# 21. Human Approval

Never allow AI to execute dangerous operations without authorization.

Support:

```text
AI recommends action
        ↓
Approval required
        ↓
Human approves
        ↓
Workflow executes
```

For example:

```text
Restart production service?
[Approve] [Reject]
```

Create granular permissions for actions.

---

# 22. Knowledge Base

Reuse the existing Pages + Assistant context indexing system as the knowledge base. Add support-specific templates, metadata, permissions, and publishing states where needed.

The knowledge system should contain:

```text
Articles
Runbooks
SOPs
Troubleshooting guides
Previous incidents
Resolved cases
Architecture documents
FAQs
```

Sources should include:

```text
manual upload
PDF
Markdown
URL
Git repository
Confluence
Notion
SharePoint
API
```

Index content for RAG.

AI responses should include references to the underlying knowledge sources.

---

# 23. Automatic Knowledge Generation

When an incident is resolved, AI should be able to propose:

```text
New knowledge article
```

Example:

```text
Problem:
Payment timeout

Root Cause:
Connection pool exhaustion

Resolution:
Increase pool size and restart service

Prevention:
Add metric alert
```

Human must approve before publishing.

---

# 24. Tasks and To-Do

Cases must support tasks.

Each task:

```text
title
description
assignee
team
priority
status
due date
dependencies
created by
completed by
```

Example:

```text
CASE SUP-123

☑ Collect browser diagnostics
☑ Check related incidents
☐ Reproduce issue
☐ Identify root cause
☐ Deploy fix
☐ Verify production
☐ Notify customer
```

Support task dependencies.

---

# 25. Timeline

Every case must have an immutable audit timeline.

Example:

```text
09:42 Customer reported issue
09:42 Screenshot captured
09:42 Network error captured
09:43 AI classified as payment failure
09:44 Related incident detected
09:45 Engineer assigned
09:48 Logs queried
09:52 Root cause identified
10:03 Fix deployed
10:10 Customer notified
10:15 Case resolved
```

Record:

```text
actor
timestamp
action
old value
new value
source
metadata
```

---

# 26. Agent Workspace

Build a modern support-agent interface.

Layout:

```text
┌─────────────────────────────────────────────────────────┐
│ Case #SUP-123              P1     Investigating         │
├───────────────────────┬─────────────────────────────────┤
│                       │                                 │
│ Conversation          │ AI Investigation                │
│                       │                                 │
│ Customer messages     │ Summary                         │
│                       │ Evidence                        │
│                       │ Possible causes                 │
│                       │ Recommended actions             │
│                       │                                 │
├───────────────────────┼─────────────────────────────────┤
│ Timeline              │ Technical Evidence             │
│                       │                                 │
│ Events                │ Screenshot                      │
│ Tasks                 │ Console                         │
│                       │ Network                         │
│                       │ Logs                            │
│                       │ Trace                           │
└───────────────────────┴─────────────────────────────────┘
```

The agent must not need to open five different systems to investigate a problem.

---

# 27. Customer Portal

Create a customer-facing portal.

Customers can:

```text
submit case
view cases
reply
upload attachments
view status
view tasks where appropriate
confirm resolution
search knowledge base
```

Do not expose internal technical information unless explicitly configured.

---

# 28. Support Inbox

Build an omnichannel inbox:

```text
Inbox
 ├── Unassigned
 ├── My Cases
 ├── Team
 ├── High Priority
 ├── SLA Risk
 ├── Waiting Customer
 ├── Waiting Engineering
 └── Incidents
```

Agents should be able to reply through the original channel.

---

# 29. SLA

Implement:

```text
First Response SLA
Resolution SLA
Priority
Business Hours
Holidays
Escalation
SLA Pause
SLA Breach
```

Example:

```text
P1
First response: 15 minutes
Resolution target: 2 hours
```

---

# 30. Search

Global search must support:

```text
cases
messages
customers
incidents
tasks
knowledge
logs
traces
applications
services
```

Use full-text search + semantic search where appropriate.

---

# 31. Data Architecture

Use a relational database for transactional data.

New support-domain entities:

```text
customers
contacts

cases
case_messages
case_events
case_assignments
case_relationships

incidents
problems

tasks
task_dependencies

attachments
evidence

support_channels
conversations
messages
```

Existing platform entities/modules to reference, not recreate:

```text
workspaces
workspace_members
api_tokens

workflows
workflow_versions
workflow_runs
workflow_nodes

ai_runs
ai_messages
ai_tool_calls

knowledge_documents
knowledge_chunks

applications
services
environments
deployments

integrations
api_keys

audit_logs
```

Every new support-domain row must carry `workspaceId` and link outward through existing ids such as `sourceId`, `applicationId`, `serviceId`, `deploymentId`, `workflowRunId`, `assistantSessionId`, `pageId`, `logId`, and `traceId` where appropriate.

Use object storage for:

```text
screenshots
attachments
large diagnostic payloads
exports
documents
```

---

# 32. Event-Driven Architecture

Important operations should generate domain events.

Example:

```text
case.created
case.updated
case.assigned
case.priority_changed

incident.created
incident.updated

message.received
message.sent

workflow.started
workflow.completed
workflow.failed

ai.investigation.started
ai.investigation.completed

deployment.created
diagnostic.received
browser.error.detected
```

Use an event bus/message broker where appropriate.

The system must be idempotent.

---

# 33. Security

Implement:

```text
RBAC
Tenant isolation
API keys
OAuth
SSO-ready architecture
MFA-ready architecture
Audit logging
Encryption at rest
Encryption in transit
Secret management
Data retention policies
PII redaction
AI data policies
Webhook signature validation
Rate limiting
IP controls
```

Never log:

```text
passwords
tokens
API keys
session cookies
credit card data
```

---

# 34. API Design

Create REST APIs with OpenAPI documentation, using the existing API client and workspace scoping model.

New support API groups:

```text
/customers
/cases
/incidents
/problems
/messages
/conversations
/attachments
/evidence
/diagnostics
/tasks
/support-channels
```

Existing API groups to reuse instead of duplicating:

```text
/auth
/workspaces
/api-tokens
/data-sources
/workflows
/workflow-runs
/pages
/assistant
/applications
/services-deploy
/deployments
/observe
/logs
/traces
/alerts
/k8s
/cloud
```

Also expose webhook endpoints:

```text
/webhooks/email
/webhooks/whatsapp
/webhooks/telegram
/webhooks/slack
/webhooks/teams
```

---

# 35. Frontend Architecture

Build support screens inside the existing Ibrahim admin application.

Use:

```text
Next.js
React
TypeScript
Existing components/ui design system
React Query / TanStack Query
Zod
```

Create support-domain components only where no existing component fits:

```text
CaseTable
CaseTimeline
ConversationPanel
EvidenceViewer
ScreenshotViewer
NetworkViewer
ConsoleViewer
TaskBoard
SLAIndicator
CustomerPanel
```

Reuse existing UI/components for:

```text
LogViewer / logs exploration -> existing logs and telemetry components
TraceViewer -> existing traces UI
AIAnalysisPanel -> existing Assistant components with case scope
WorkflowBuilder -> existing workflow builder
Attachments/editor docs -> existing Pages and attachment patterns
Navigation/chrome -> existing AppLayout and Sidebar
```

---

# 36. Browser SDK Architecture

Keep the SDK separate from the main frontend.

Packages:

```text
packages/
  support-sdk/
  support-widget/
  diagnostic-capture/
  screenshot/
  browser-network/
  browser-console/
```

The SDK should be lightweight.

Do not load the entire SaaS application into the customer's website.

Use lazy loading.

---

# 37. Backend Architecture

Prefer modular services rather than immediately creating dozens of microservices.

Start with modular backend domains:

```text
identity
workspace
support
case
conversation
diagnostics
workflow integration
assistant integration
pages/knowledge integration
data-source/channel integration
observability integration
audit
```

Extract into microservices only when there is a clear operational reason.

---

# 38. AI Tool System

AI agents should access tools through an explicit tool registry.

Example:

```text
Tool:
search_cases

Tool:
search_incidents

Tool:
search_logs

Tool:
get_trace

Tool:
get_deployment

Tool:
search_knowledge

Tool:
create_task

Tool:
create_incident

Tool:
send_customer_message

Tool:
run_workflow
```

Every tool must have:

```text
permission
input schema
output schema
audit record
workspace scope
timeout
rate limit
```

AI cannot call arbitrary APIs.

---

# 39. Investigation Example

Implement this end-to-end scenario.

Customer opens a website.

They click:

```text
Report Problem
```

They enter:

> "Checkout doesn't work."

The SDK captures:

```text
Screenshot
URL
Browser
Console error
POST /api/checkout → 500
Trace ID
```

The platform creates a case.

AI analyzes:

```text
Category:
Payment

Severity:
High

Possible issue:
Payment service

Confidence:
92%
```

AI searches existing incidents.

It finds:

```text
INC-928
Payment service errors after deployment
```

The system links the case.

AI then checks:

```text
application logs
trace
metrics
recent deployments
Git commits
previous incidents
runbook
```

It determines:

```text
Likely root cause:
Database connection pool exhaustion.

Evidence:
- checkout endpoint returning 500
- payment-service logs show pool timeout
- error rate increased after deployment
- same symptom appeared in previous incident
```

It creates tasks:

```text
Investigate database pool
Verify deployment
Check connection count
```

Workflow sends notification to the engineering team.

After the fix:

```text
Deployment v1.9.4
```

AI verifies:

```text
HTTP 500 rate ↓
latency normal
database connections normal
```

Case becomes:

```text
RESOLVED
```

AI proposes a knowledge article.

This entire flow should be supported by the architecture.

---

# 40. MVP Development Order

Do NOT attempt to build every integration first.

Build in phases.

## Phase 1 — Support Domain on Existing Platform

Reuse first:

```text
Workspace tenancy
Authentication
Workspace RBAC
API tokens
Audit patterns
Data-source connector/secrets patterns
```

Implement new support entities:

```text
Customers
Cases
Conversations
Messages
Attachments
Tasks
Timeline
SLA
Audit
```

## Phase 2 — Browser Diagnostic SDK

Implement:

```text
Floating button
Support form
Screenshot
Console capture
JS errors
Network capture
Browser metadata
Redaction
Evidence upload
```

## Phase 3 — AI

Extend existing Assistant / Model Registry:

```text
Classification
Summarization
Case correlation
AI investigation
RAG
Case-scoped assistant tools
Knowledge citations from Pages
```

Do not build a separate support AI gateway.

## Phase 4 — Workflow Extensions

Extend existing workflows:

```text
Case triggers
Message triggers
SLA triggers
Diagnostic triggers
Support actions
AI nodes through Assistant tool actions
Approvals through existing action request/gate patterns
```

## Phase 5 — Channels

Implement channel adapters using existing `dataSources` where possible:

```text
Email
Telegram
Slack
WhatsApp
Teams
Web chat
```

Email, Telegram, and Slack should reuse existing connector storage and send/test-message paths. WhatsApp, Teams, and Web chat may add connector types, but they must still follow the same data-source/secret model.

## Phase 6 — Observability Correlation

Reuse existing observability first:

```text
OpenTelemetry
Fluent Bit
Elasticsearch/OpenSearch-style telemetry
Prometheus
Grafana
```

Add support-case evidence links to logs, metrics, traces, spans, services, pods, and dashboards rather than creating a second observability store.

## Phase 7 — DevOps Correlation

Reuse existing Applications, Pipelines, Deployments, Kubernetes, Cloud, and Cloudflare surfaces:

```text
GitHub
GitLab
CI/CD
Kubernetes
Deployments
Commits
```

## Detailed Phase Plan

This plan turns the MVP order above into implementation slices. Each phase must preserve the reuse contract in Section 0: build only the Support Operations domain, and connect outward to existing Ibrahim modules.

### Phase 0 — Alignment and Contracts

Goal: prevent duplicate foundations before code starts.

Reuse:

```text
workspaces
workspace RBAC
apiTokens
dataSources
Assistant / Model Registry
Workflows
Pages
Observe / logs / traces
Applications / Deployments / Kubernetes
components/ui
Sidebar / AppLayout
```

Deliver:

```text
support-domain TypeScript/API contracts
workspaceId-only naming rule
case/event/evidence relationship map
support nav placement decision
new API endpoint list
reused API endpoint list
```

Eliminate:

```text
tenant_id
organization_id
separate AI gateway
separate workflow engine
separate knowledge editor
separate integration credential store
Material UI
```

Exit criteria:

```text
Every planned support entity has workspaceId.
Every reused Ibrahim module has one integration boundary.
No planned API or UI duplicates an existing module.
```

### Phase 1 — Core Support Domain

Goal: make cases usable without AI, SDK, or external channels.

Reuse:

```text
workspace auth and RBAC
API client workspace scoping
idempotency keys for mutations
audit log conventions
existing UI primitives
```

Build:

```text
customers
contacts
cases
case messages
case events / immutable timeline
case assignments
case relationships
case tasks
case attachments metadata
SLA policies and computed SLA state
```

APIs:

```text
GET/POST /customers
GET/PATCH /customers/:id
GET/POST /cases
GET/PATCH /cases/:id
POST /cases/:id/messages
POST /cases/:id/tasks
PATCH /case-tasks/:id
GET /cases/:id/timeline
GET/POST /support-sla-policies
```

UI:

```text
/support
/support/inbox
/support/cases
/support/cases/[id]
/support/customers
/support/customers/[id]
/support/sla
Sidebar Support section
```

Exit criteria:

```text
An authenticated workspace member can create, assign, update, search, and resolve a case.
Case timeline records all important changes.
SLA state is visible on inbox and case detail.
No AI or channel integration is required for the core workflow.
```

### Phase 2 — Evidence and Browser Diagnostic SDK

Goal: turn a user report into a case with useful browser evidence.

Reuse:

```text
apiTokens for SDK ingest scopes
applicationId from Applications
object-storage attachment pattern
redaction/security conventions
```

Build:

```text
support SDK package
floating support widget
problem report form
diagnostic ingest API
console capture
window.onerror / unhandledrejection capture
network request summary capture
browser/page metadata capture
screenshot capture and upload
redaction pipeline
case evidence viewer
```

APIs:

```text
POST /diagnostics/browser
POST /cases/:id/evidence
GET /cases/:id/evidence
POST /support-sdk/sessions
GET /support-sdk/config
```

UI:

```text
EvidenceViewer
ScreenshotViewer
ConsoleViewer
NetworkViewer
case detail technical evidence tab
/support/channels SDK setup panel
```

Exit criteria:

```text
A website can load the SDK with workspaceId and applicationId.
A user can submit a report with screenshot, console errors, network summary, and metadata.
Sensitive headers, cookies, tokens, passwords, and secrets are redacted before storage.
Evidence appears on the linked case timeline.
```

### Phase 3 — Channel Adapters

Goal: let cases receive and send messages through multiple support sources without coupling the case engine to providers.

Reuse:

```text
dataSources connector storage
masked secrets
email_smtp
resend
slack
telegram
sendTestMessage
webhook idempotency pattern
```

Build:

```text
ChannelAdapter interface
SupportEvent normalization
support_channels rows linked to sourceId
inbound webhook handlers
conversation identity mapping
message deduplication
reply through original channel
development adapters for providers not yet implemented
```

APIs:

```text
GET/POST /support-channels
PATCH /support-channels/:id
POST /support-channels/:id/test
POST /webhooks/email
POST /webhooks/telegram
POST /webhooks/slack
POST /webhooks/whatsapp
POST /webhooks/teams
```

UI:

```text
/support/channels
channel connection cards
case conversation reply composer
message source badges
```

Exit criteria:

```text
Inbound channel messages normalize into SupportEvent.
Existing conversations thread into existing cases.
New conversations create cases.
Agents can reply through the original channel.
Retries do not duplicate messages or cases.
```

### Phase 4 — Assistant, AI Triage, and Case Investigation

Goal: add AI support without creating a support-only AI stack.

Reuse:

```text
Model Registry
Assistant settings
Assistant sessions
Assistant tool registry
Assistant action requests
Assistant citations
Pages context indexing
logs / traces / observe / deployments APIs as tools
```

Build:

```text
case-scoped Assistant mode/scope
AI triage tool
case summarization tool
case correlation tool
AI investigation report
fact / inference / recommendation output structure
human approval for high-impact merges and write actions
knowledge article proposal from resolved case
```

APIs:

```text
POST /cases/:id/triage
POST /cases/:id/investigate
POST /cases/:id/correlate
POST /cases/:id/ai-summary
POST /cases/:id/propose-knowledge
```

UI:

```text
case AI panel using Assistant components
case citations list
related cases/incidents panel
approval banner for AI-proposed actions
knowledge proposal review
```

Exit criteria:

```text
AI can classify a case with reasons and confidence.
AI can summarize conversation and evidence.
AI can suggest related cases/incidents using deterministic signals plus vector/AI reasoning.
AI actions require the same authorization gates as manual actions.
AI conclusions are labelled as FACT, INFERENCE, or RECOMMENDATION.
```

### Phase 5 — Workflow Automation Extensions

Goal: automate support operations by extending the existing workflow engine.

Reuse:

```text
Workflow DAG builder
workflow runs
workflow triggers
workflow actions
workflow approval/action-gate patterns
Slack/email/Telegram/webhook workflow actions
```

Build:

```text
case.created trigger
case.updated trigger
message.received trigger
sla.breached trigger
diagnostic.received trigger
case condition helpers
support workflow actions
AI workflow nodes through Assistant tools
case workflow run timeline links
```

APIs:

```text
extend /workflows trigger schema
extend /workflows action schema
GET /cases/:id/workflow-runs
POST /cases/:id/run-workflow
```

UI:

```text
workflow builder support triggers/actions
case automation tab
case timeline workflow events
```

Exit criteria:

```text
A workflow can trigger from a new case or SLA breach.
A workflow can assign a case, create tasks, send notifications, request approval, or run AI investigation.
Workflow results appear in the case timeline.
No separate workflow builder exists for support.
```

### Phase 6 — Observability and Deployment Correlation

Goal: connect cases to technical signals already collected by Ibrahim.

Reuse:

```text
Observe services
logs
traces
alerts
dashboards
Applications
Pipelines
Deployments
Kubernetes
Cloud / Cloudflare
```

Build:

```text
case evidence links to logs/traces/metrics
traceId / requestId / correlationId matching
service and application matching
deployment-before-incident correlation
alert-to-case linking
case technical timeline
```

APIs:

```text
POST /cases/:id/link-log
POST /cases/:id/link-trace
POST /cases/:id/link-deployment
POST /cases/:id/link-alert
GET /cases/:id/technical-timeline
```

UI:

```text
technical evidence timeline
linked logs panel
linked traces panel
linked deployments panel
linked alerts panel
deep links into existing logs/traces/deployments pages
```

Exit criteria:

```text
A case can show linked logs, traces, alerts, deployments, services, pods, and applications.
AI investigation can cite those linked resources.
Deployment correlation is presented as evidence-based probability, not certainty.
No second observability store is introduced.
```

### Phase 7 — Customer Portal and External Experience

Goal: let customers submit, track, and resolve cases without exposing internal diagnostics.

Reuse:

```text
existing auth/session patterns where applicable
support cases/messages/attachments
Pages knowledge content for customer-safe articles
SDK report flow
```

Build:

```text
customer portal routes
customer-safe case list/detail
customer replies
attachment uploads
resolution confirmation
customer-safe knowledge search
visibility controls for internal evidence
```

UI:

```text
/portal/support
/portal/support/cases
/portal/support/cases/[id]
/portal/support/knowledge
```

Exit criteria:

```text
Customers can submit, view, reply to, and confirm resolution for their own cases.
Internal notes, traces, logs, deployments, and AI internal reasoning are hidden unless explicitly exposed.
Portal actions update the same case timeline.
```

### Phase 8 — Hardening, Scale, and Compliance

Goal: make the support product production-ready for external tenants/workspaces.

Reuse:

```text
MULTI_TENANT.md backlog
workspace quota/rate-limit direction
audit log system
secret masking
API error envelope
existing tests and route patterns
```

Build:

```text
cross-workspace access tests
webhook signature verification
webhook replay protection
support API rate limits
diagnostic payload size limits
attachment retention policies
redaction tests
SLA scheduler reliability tests
case event immutability tests
assistant prompt/secret egress tests
```

Exit criteria:

```text
Cross-workspace resource access returns 404.
Webhook replay does not create duplicate messages/cases.
No secret values appear in logs, API responses, notifications, or AI prompts.
Large evidence payloads are stored outside transactional rows.
The end-to-end Definition of Done scenario passes.
```

---

# 41. Important Engineering Principles

Follow these principles throughout implementation:

1. API-first.
2. Workspace-tenant by design.
3. Event-driven where appropriate.
4. Idempotent webhook processing.
5. Provider abstraction for AI and communication channels.
6. Never couple the core case engine to a communication provider.
7. Never couple AI logic directly to a specific AI vendor.
8. Never allow AI to bypass authorization.
9. Every AI action must be auditable.
10. Separate evidence from transactional case data.
11. Use object storage for large files.
12. Protect sensitive information through redaction.
13. Use deterministic rules together with AI.
14. Treat AI output as probabilistic unless backed by evidence.
15. Human approval for dangerous actions.
16. Build SDK independently from the main frontend.
17. Design all integrations as plugins/adapters.
18. Maintain complete audit history.
19. Make every important operation observable.
20. Do not over-engineer into microservices before necessary.

---

# 42. Definition of Done

The platform is considered functional when the following scenario works end-to-end:

```text
Website
   ↓
Floating support button
   ↓
User reports problem
   ↓
Screenshot captured
   ↓
Console captured
   ↓
Network captured
   ↓
Browser metadata captured
   ↓
Sensitive information redacted
   ↓
Evidence uploaded
   ↓
Case created
   ↓
AI classifies case
   ↓
AI searches related cases
   ↓
AI identifies existing incident OR creates new case
   ↓
AI investigates available evidence
   ↓
Workflow executes
   ↓
Tasks assigned
   ↓
Agent investigates
   ↓
Customer receives updates
   ↓
Issue resolved
   ↓
Timeline completed
   ↓
AI generates resolution summary
   ↓
AI proposes knowledge article
```

The architecture must also allow the same case engine to receive an issue from:

```text
Email
WhatsApp
Telegram
Web chat
REST API
Browser SDK
```

without changing the core case-processing logic.

---

# 43. Final Product Goal

Do not build "another Zendesk".

Build an:

> **AI-native Support Operations and Technical Investigation Platform**

where the system connects:

```text
Customer
   ↓
Conversation
   ↓
Case
   ↓
Browser Evidence
   ↓
Application Logs
   ↓
Traces
   ↓
Infrastructure
   ↓
Deployment
   ↓
Git Commit
   ↓
AI Investigation
   ↓
Workflow
   ↓
Resolution
   ↓
Knowledge
```

The most important user experience is:

> **"A customer says something is broken, and the support engineer immediately has the context, evidence, technical diagnostics, related incidents, likely cause, recommended actions, and workflow needed to resolve it."**

Build the product incrementally, with Phase 1 and Phase 2 fully production-quality before implementing the large number of integrations.

Do not use mock implementations for core architecture. Where an external integration is not yet implemented, create a clean provider interface and a development adapter, but keep the production architecture ready for the real integration.
