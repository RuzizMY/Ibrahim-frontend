# Product Requirements Document

## Product Name

AControl (working name)

## Vision

Build a unified developer operations platform that combines the capabilities of:

* Supabase
* Grafana
* Datadog
* Prometheus
* Kibana
* Postman
* Prefect
* Portainer
* Vercel Dashboard

into a single multi-tenant SaaS platform.

The platform should provide one login, one dashboard, one billing system, one search engine, one alerting engine, and one AI assistant.

The platform is NOT intended to replace these tools internally.

Instead, it acts as a centralized control plane that orchestrates and visualizes data from existing infrastructure components.

---

# Core Principles

1. Multi-tenant by default
2. Self-hosted or SaaS deployment
3. API-first architecture
4. Event-driven architecture
5. AI-native experience
6. RBAC and enterprise security
7. Horizontal scalability
8. OpenTelemetry-compatible

---

# User Types

## Platform Owner

Manages platform infrastructure.

Permissions:

* Manage tenants
* Manage billing
* Global monitoring
* Global audit logs
* Global AI analytics

---

## Tenant Admin

Manages company workspace.

Permissions:

* Users
* Servers
* Workflows
* API Keys
* Monitoring
* Dashboards

---

## Developer

Permissions:

* Logs
* Metrics
* Traces
* Deployments
* API testing

---

## Viewer

Read-only access.

---

# Multi-Tenant Architecture

## Tenant Isolation

Each tenant must have:

* Separate projects
* Separate users
* Separate metrics
* Separate logs
* Separate workflows
* Separate alerts
* Separate API keys

All APIs must require:

tenant_id
project_id

Every database table must support:

id
tenant_id
created_at
updated_at
created_by

---

# Module 1: Authentication

Features:

* Email login
* Magic link
* Google OAuth
* GitHub OAuth
* Microsoft OAuth
* MFA
* Passkeys
* SSO
* LDAP

Security:

* JWT
* Refresh Tokens
* Session Management

---

# Module 2: Projects

A tenant can own multiple projects.

Project settings:

* Name
* Environment
* API Keys
* Domains
* Members

Environments:

* Development
* Staging
* Production

---

# Module 3: Server Management

Purpose:

Manage VPS, Docker servers, Kubernetes clusters.

Features:

* Register server
* Install agent
* Heartbeat monitoring
* CPU monitoring
* RAM monitoring
* Disk monitoring
* Network monitoring
* Process monitoring

Server Actions:

* Restart
* Shutdown
* Execute command
* Deploy application
* Restart Docker container

---

# Module 4: Metrics Platform

Backend:

VictoriaMetrics

Features:

* Time-series storage
* Metric ingestion
* Metric explorer
* Dashboard builder
* Metric aggregation

Metric Examples:

* CPU
* RAM
* Network
* Request count
* Response time
* Database latency

---

# Module 5: Logging Platform

Backend:

OpenSearch

Features:

* Log ingestion
* Log search
* Structured logs
* Log retention
* Log analytics

Supported Sources:

* Applications
* Containers
* Databases
* Operating systems

Capabilities:

* Full text search
* Filters
* Saved queries

---

# Module 6: Distributed Tracing

Backend:

OpenTelemetry

Features:

* Trace collection
* Service maps
* Dependency maps
* Request tracing

Trace View:

Request
→ API Gateway
→ Auth Service
→ Payment Service
→ Database

---

# Module 7: Workflow Engine

Backend:

Temporal or Prefect

Features:

* Workflow builder
* Scheduled jobs
* Event triggers
* Retries
* Error handling

Workflow Examples:

* Nightly backup
* Send email
* Generate report
* ETL pipeline

---

# Module 8: API Management

Purpose:

Integrated Postman alternative.

Features:

* API Collections
* Request Builder
* Environment Variables
* API Testing
* Mock APIs
* API Monitoring

Support:

* REST
* GraphQL
* WebSocket

---

# Module 9: Deployment Platform

Features:

* GitHub Integration
* GitLab Integration
* Auto Deploy
* Rollback
* Build Logs

Deployment Targets:

* Docker
* Kubernetes
* VPS

---

# Module 10: Alerting Platform

Unified alert system.

Sources:

* Metrics
* Logs
* Traces
* Workflows

Example Rule:

IF
cpu > 80%

AND

payment errors > 10

THEN

send alert

Destinations:

* Email
* Slack
* Telegram
* Discord
* Webhook

---

# Module 11: Dashboard Builder

Features:

* Drag and drop widgets
* Charts
* Tables
* Logs
* Metrics
* Workflow status

Dashboard Types:

* Engineering
* Business
* Operations

---

# Module 12: Unified Search

Global search bar.

Searches across:

* Metrics
* Logs
* Traces
* Workflows
* Deployments
* APIs

Example:

"payment failed"

Returns:

* Related logs
* Related traces
* Failed workflows
* Alerts

---

# Module 13: AI Operations Assistant

Purpose:

Infrastructure Copilot.

Capabilities:

* Explain incidents
* Detect anomalies
* Root cause analysis
* Generate dashboards
* Generate alerts
* Explain logs

Examples:

"Why is API latency increasing?"

AI should analyze:

* Metrics
* Logs
* Traces
* Recent deployments

Then provide root-cause suggestions.

---

# Module 14: Billing

Plans:

* Free
* Pro
* Business
* Enterprise

Metered Usage:

* Logs
* Metrics
* Traces
* Workflows
* Storage
* API Calls

Payment:

* Stripe

---

# Module 15: Audit Logs

Track:

* Logins
* User actions
* Deployments
* Configuration changes

Retention:

* Configurable

---

# Module 16: API Gateway

Features:

* API Keys
* Rate Limits
* JWT Validation
* Request Logging
* Analytics

---

# Module 17: Agent Architecture

Installable Agent

Supported:

* Linux
* Windows
* macOS

Responsibilities:

* Collect Metrics
* Collect Logs
* Collect Traces
* Execute Commands
* Deploy Containers

Communication:

Agent
→ Message Queue
→ Platform

Supported Queues:

* Kafka
* NATS

---

# Recommended Tech Stack

Frontend

* Next.js
* React
* TypeScript
* Tailwind

Backend

* NestJS
* TypeScript

Database

* PostgreSQL

Caching

* Redis

Message Queue

* Kafka

Metrics

* VictoriaMetrics

Logs

* OpenSearch

Tracing

* OpenTelemetry

Workflow

* Temporal

Object Storage

* MinIO

Authentication

* Keycloak

Monitoring

* Grafana

Container Runtime

* Docker

Orchestration

* Kubernetes

AI

* OpenAI
* Anthropic
* Local LLM Support

---

# MVP Phase 1

Build only:

1. Authentication
2. Projects
3. Server Management
4. Metrics
5. Logs
6. Alerts
7. Dashboards
8. AI Assistant

Skip:

* Workflow Engine
* Deployment Platform
* API Testing
* Billing

These can be Phase 2.

---

# Long-Term Goal

Become the operating system for developer infrastructure.

One dashboard.

One agent.

One search.

One AI assistant.

Everything else runs underneath.
