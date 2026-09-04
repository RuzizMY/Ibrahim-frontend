Yes. If you're going to give this to a coding agent such as Cursor/Codex/Claude Code, I'd make the prompt **very explicit about the product philosophy, UX, architecture, and implementation phases**.

You can use this as the master instruction prompt:

# Build: Simple DevOps & CI/CD SaaS Platform

## 1. Product Vision

Build a modern SaaS platform that makes Git, CI/CD, deployments, containers, infrastructure, Kubernetes, logs, and monitoring easy for beginners.

The product should NOT feel like GitHub, GitLab, Jenkins, SourceTree, or a traditional DevOps dashboard.

The core philosophy is:

> **"Users should manage applications, not infrastructure."**

The platform should hide technical complexity by default while still allowing advanced users to access the underlying technical details.

The primary user journey should be:

```text
Connect Git Repository
        ↓
Detect Application
        ↓
Configure
        ↓
Deploy
        ↓
Monitor
        ↓
Rollback / Redeploy
```

A beginner should be able to deploy an application without understanding:

* Git internals
* Git branches
* GitHub Actions YAML
* Docker
* Kubernetes manifests
* Helm
* Kubernetes Pods
* Deployments
* Services
* Ingress
* CI runners
* Container registries
* Infrastructure configuration

Advanced users can access these concepts through an "Advanced" interface.

---

# 2. Product Positioning

Do NOT position this product as:

> "A simpler GitHub."

Position it as:

> **"The easiest way to deploy and manage applications."**

Alternative positioning:

> "Deploy software without learning DevOps."

The platform should feel closer to:

* Vercel UX
* Railway UX
* Render UX
* Linear UX

while providing deeper infrastructure capabilities underneath.

The system should eventually support:

* GitHub
* GitLab
* Bitbucket
* Docker
* VPS
* Kubernetes
* CI/CD
* Container Registry
* Logs
* Metrics
* Monitoring
* Secrets
* Environment Variables
* Domains
* SSL
* Auto Scaling
* Rollbacks
* AI DevOps assistance

---

# 3. Core UX Principle

Follow this rule everywhere:

> **Beginner sees intent. Expert sees implementation.**

Example:

Beginner:

```text
Deploy Application
```

Intermediate:

```text
Build → Test → Deploy
```

Advanced:

```text
Git
↓
Runner
↓
Docker Build
↓
Container Registry
↓
Kubernetes Deployment
↓
Service
↓
Ingress
↓
HPA
```

All three interfaces must control the same underlying deployment system.

Never force beginners to understand the advanced layer.

---

# 4. Primary Navigation

Keep the navigation extremely simple.

Use:

```text
Overview

Applications

Deployments

Monitoring

Infrastructure

Environment

Team

Settings
```

Do NOT expose dozens of menus like traditional DevOps platforms.

Avoid navigation such as:

```text
Repositories
Branches
Commits
Actions
Runners
Artifacts
Packages
Secrets
Deployments
Environments
Kubernetes
Namespaces
Pods
Services
Ingress
ConfigMaps
etc.
```

These should be available contextually inside applications or under Advanced sections.

---

# 5. Main Dashboard

The dashboard should focus on applications.

Example:

```text
My Applications

┌──────────────────────────────────────────────┐
│ Customer API                     🟢 Healthy  │
│ main → Production                          │
│ v1.42.8                                      │
│                                              │
│ CPU 42%    Memory 51%    3 instances         │
└──────────────────────────────────────────────┘

┌──────────────────────────────────────────────┐
│ Customer Portal                  🟢 Healthy  │
│ main → Production                          │
│ v2.18.1                                      │
└──────────────────────────────────────────────┘

┌──────────────────────────────────────────────┐
│ Payment Service                   🔴 Failed   │
│ main → Production                          │
│ Deployment failed 3 minutes ago              │
└──────────────────────────────────────────────┘
```

The user should immediately understand:

1. What applications exist?
2. Which applications are healthy?
3. Which applications have problems?
4. What version is running?
5. What happened recently?

---

# 6. Application-Centric Architecture

Everything should revolve around an "Application".

An Application contains:

```text
Application
├── Source
├── Build
├── Pipeline
├── Environments
├── Deployments
├── Logs
├── Metrics
├── Domains
├── Environment Variables
├── Secrets
├── Scaling
└── Advanced
```

The user should rarely need to think about repositories or Kubernetes objects directly.

---

# 7. New Application Flow

When clicking:

```text
+ New Application
```

show:

```text
What do you want to deploy?

○ Web Application
○ API / Backend
○ Static Website
○ Docker Container
○ Worker
○ Kubernetes Application
```

Then:

```text
Connect your source

[ GitHub ]
[ GitLab ]
[ Bitbucket ]
```

After connection:

```text
Repository
[ company/customer-api ▼ ]

Branch
[ main ▼ ]
```

---

# 8. Automatic Application Detection

After connecting the repository, scan the repository automatically.

Detect:

```text
package.json
pom.xml
build.gradle
requirements.txt
pyproject.toml
Dockerfile
docker-compose.yml
next.config.*
vite.config.*
```

Detect technologies such as:

* Node.js
* Next.js
* React
* Vite
* Java
* Spring Boot
* Quarkus
* Python
* FastAPI
* Litestar
* Go
* Rust
* PHP
* Docker

Then show:

```text
We detected your application

✓ Node.js
✓ Next.js
✓ Dockerfile
✓ package.json

Recommended configuration

Build:
npm run build

Start:
npm start

Port:
3000
```

Allow the user to edit these settings.

---

# 9. Magic Deploy

The primary CTA should be:

# Deploy 🚀

The platform should automatically:

```text
Clone repository
        ↓
Install dependencies
        ↓
Run tests
        ↓
Build application
        ↓
Build container
        ↓
Push container
        ↓
Deploy
        ↓
Health check
```

Do not require users to manually create a CI/CD YAML file.

---

# 10. Visual Pipeline Builder

Instead of YAML-first CI/CD, provide a visual pipeline.

Example:

```text
CODE
  ↓
CHECKOUT
  ↓
INSTALL
  ↓
TEST
  ↓
BUILD
  ↓
CONTAINER
  ↓
DEPLOY
```

Each step is a visual card.

Example:

```text
┌─────────────────────┐
│ ✓ Build             │
│                     │
│ npm run build       │
│                     │
│ Node 22             │
│                     │
│ 42 seconds          │
└─────────────────────┘
```

Clicking the card opens configuration.

The pipeline builder should support:

* Add step
* Delete step
* Reorder step
* Configure step
* Retry
* Conditional execution
* Environment selection
* Manual approval
* Parallel execution

---

# 11. Pipeline Templates

Provide predefined templates.

### Simple

```text
Push
 ↓
Build
 ↓
Deploy
```

### Safe

```text
Push
 ↓
Test
 ↓
Build
 ↓
Staging
 ↓
Approval
 ↓
Production
```

### Automatic

```text
Push
 ↓
Test
 ↓
Build
 ↓
Production
```

### Enterprise

```text
Push
 ↓
Test
 ↓
Security Scan
 ↓
Build
 ↓
Staging
 ↓
Approval
 ↓
Production
```

The user should be able to select a template rather than manually creating a pipeline.

---

# 12. Git Experience

Do NOT attempt to replicate the entire GitHub UI.

Git should primarily exist to support deployments.

Show:

```text
Latest Changes

abc1234
Fix payment calculation

5 minutes ago

✓ Build
✓ Test
✓ Deploy
```

Provide simple actions:

```text
Deploy
Redeploy
Rollback
View Changes
View Logs
```

Advanced Git functionality can include:

* Branches
* Commits
* Pull Requests
* Diff
* Merge

But hide these from the primary navigation.

---

# 13. Deployment Timeline

Every deployment should have a visual timeline.

Example:

```text
Production

🟢 v1.42.8

16 Aug

19:21
Push
"Fix authentication"

↓
19:22
Build
✓ 42 sec

↓
19:23
Test
✓ 18 sec

↓
19:24
Container
✓ 24 sec

↓
19:25
Deploy
✓ 31 sec

↓
19:26
Health Check
✓ Healthy
```

This should be one of the main UX components of the platform.

---

# 14. Deployment Failure UX

Never show only raw logs.

If deployment fails:

```text
🔴 Deployment Failed

Your application could not start.

Reason:

DATABASE_URL is missing.

What happened?

The application started but could not connect
to the database because DATABASE_URL is not configured.

Recommended fix:

Add DATABASE_URL to:

Production → Environment Variables

[ Fix Automatically ]

[ View Technical Logs ]
```

Always provide:

1. What happened
2. Why it happened
3. What the user should do
4. Technical logs for advanced users

---

# 15. Logs

Logs should have two modes.

### Simple

```text
Application failed to start.

Database connection failed.

The database server rejected the connection.
```

### Technical

```text
ERROR org.postgresql.util.PSQLException:
Connection refused
```

Allow:

```text
[ Simple ] [ Technical ]
```

Do not overwhelm beginners with raw logs.

---

# 16. Environment Management

Environment management should be simple.

Display:

```text
Environments

Development
Staging
Production
```

Inside each:

```text
Environment Variables

DATABASE_URL
REDIS_URL
API_URL

Secrets

STRIPE_SECRET_KEY
JWT_SECRET
```

Support:

```text
Copy Development → Staging

Copy Staging → Production
```

Always warn before overwriting production values.

---

# 17. Domains

Make domains extremely easy.

Example:

```text
Domains

customer.example.com

🟢 SSL Active

[ Add Domain ]
```

Adding a domain:

```text
Domain
[ api.mycompany.com ]

[ Add ]

DNS Configuration

Type: CNAME

Target:
customer-api.platform.example
```

Automatically provision SSL when possible.

---

# 18. Scaling

Do not expose Kubernetes HPA by default.

Instead:

```text
Application Scaling

Instances

[-] 3 [+]

☑ Automatically scale

Minimum
2

Maximum
10
```

Advanced mode may expose:

```text
HPA
CPU target
Memory target
Min replicas
Max replicas
```

---

# 19. Kubernetes Abstraction

Kubernetes should be an implementation detail for beginners.

Internally support:

* Deployment
* Service
* Ingress
* ConfigMap
* Secret
* HPA
* PVC
* Namespace

But the default UI should say:

```text
Application
Instances
Traffic
Storage
Environment
Scaling
```

Do not require the user to write Kubernetes YAML.

Provide an:

```text
Advanced → Kubernetes
```

section for experts.

---

# 20. Infrastructure

Infrastructure should be represented visually.

Example:

```text
Infrastructure

Production Cluster

🟢 Healthy

Nodes
6

CPU
54%

Memory
61%

Applications
28

Deployments
342
```

Allow users to click deeper if necessary.

---

# 21. Observability

Each application should have:

```text
Overview
Logs
Metrics
Deployments
```

Metrics:

```text
CPU
Memory
Requests
Latency
Errors
Instances
Restarts
```

Use simple charts.

Example:

```text
Requests

2.1k/min
────────────╮
            │    ╭──╮
       ╭────╯    │  ╰──╮
───────╯         │     ╰──
```

Do not build an overly complicated Grafana-like experience.

---

# 22. Rollback

Rollback should be extremely easy.

On every deployment:

```text
v1.42.8
🟢 Current

v1.42.7
🟢 Previous

v1.42.6
🟢 Previous
```

Click:

```text
v1.42.7

[ Rollback to this version ]
```

Show confirmation:

```text
Rollback production?

Current:
v1.42.8

Target:
v1.42.7

[ Cancel ] [ Rollback ]
```

---

# 23. AI DevOps Assistant

AI should not just be a chatbot.

It should understand:

* Git commits
* Deployment history
* Build logs
* Application logs
* Kubernetes events
* Metrics
* Environment variables
* Infrastructure
* Health checks

Users should be able to ask:

```text
Why did deployment fail?
```

```text
Why is production slow?
```

```text
Deploy latest version to staging.
```

```text
Scale this application to 5 instances.
```

```text
What changed between these two deployments?
```

```text
Why did the application restart?
```

AI responses should be actionable.

Example:

```text
Production became slower after v1.42.7.

I found:

• Request latency increased by 42%
• Database queries increased 3.1x
• The change came from commit abc1234
• The commit modified OrderService

Likely cause:
An additional database query was introduced.

[ Investigate Commit ]
[ Rollback ]
```

For actions that modify infrastructure or production, require explicit confirmation.

---

# 24. Architecture

Build the system as a control plane.

Conceptually:

```text
                         Web UI
                           │
                           ▼
                    API / Control Plane
                           │
        ┌──────────────────┼──────────────────┐
        │                  │                  │
        ▼                  ▼                  ▼
   Git Integration    Pipeline Engine    Deployment Engine
        │                  │                  │
        │                  ▼                  ▼
        │              Build Workers      Kubernetes
        │                  │                  │
        │                  ▼                  ▼
        │             Container Registry   Applications
        │
        ▼
 GitHub / GitLab / Bitbucket
```

---

# 25. Backend Components

Design the backend around these domains:

```text
Identity
Organizations
Projects
Applications
Repositories
Environments
Pipelines
Pipeline Runs
Deployments
Builds
Artifacts
Secrets
Variables
Domains
Infrastructure
Clusters
Logs
Metrics
Notifications
AI
```

Use clear domain boundaries.

Do not create an unnecessarily complex microservice architecture at the beginning.

Start as a modular monolith where practical.

Extract services only when operationally necessary.

---

# 26. Core Data Model

At minimum:

```text
Organization
User
Project
Application
Repository
Environment
Pipeline
PipelineStep
PipelineRun
Deployment
Build
Artifact
EnvironmentVariable
Secret
Domain
Cluster
Node
DeploymentEvent
Log
Metric
Notification
```

Relationships:

```text
Organization
 └── Project
      └── Application
           ├── Repository
           ├── Environment
           │    ├── Variables
           │    └── Secrets
           ├── Pipeline
           │    └── Pipeline Steps
           ├── Deployments
           ├── Domains
           └── Monitoring
```

---

# 27. Multi-Tenant SaaS

The platform must be multi-tenant.

Every major resource should belong to an organization/tenant.

Support:

```text
Organization
├── Members
├── Projects
├── Applications
├── Infrastructure
├── Billing
└── Settings
```

Implement strong tenant isolation.

Never allow one organization to access another organization's:

* repositories
* secrets
* logs
* deployments
* infrastructure
* metrics

---

# 28. Security

Security is critical.

Implement:

* RBAC
* Tenant isolation
* Encrypted secrets
* Audit logs
* Short-lived deployment credentials
* Secure GitHub/GitLab OAuth
* Webhook signature validation
* Encryption at rest
* Encryption in transit
* Container isolation
* Build worker isolation
* Least-privilege Kubernetes credentials

Never expose secrets in:

* logs
* UI
* build output
* API responses
* AI context

---

# 29. Build Workers

Builds should run in isolated workers.

Conceptually:

```text
Pipeline
   ↓
Queue
   ↓
Build Worker
   ↓
Checkout source
   ↓
Build
   ↓
Test
   ↓
Container
   ↓
Registry
```

Workers should be disposable.

A failed build must not affect the control plane.

---

# 30. Event-Driven Architecture

Use events for major actions.

Examples:

```text
RepositoryPush
PipelineStarted
PipelineStepStarted
PipelineStepCompleted
PipelineFailed
BuildCompleted
ImageBuilt
DeploymentStarted
DeploymentCompleted
DeploymentFailed
HealthCheckFailed
RollbackStarted
RollbackCompleted
```

This makes the deployment timeline and audit system easier to implement.

---

# 31. UI Design Language

The UI should feel:

* Modern
* Minimal
* Fast
* Interactive
* Friendly
* Calm
* Professional

Avoid:

* Dense tables everywhere
* Too many tabs
* Too many buttons
* Excessive technical terminology
* YAML as the primary interface
* Huge configuration forms
* Nested modal dialogs
* Dark enterprise DevOps aesthetics

Prefer:

* Cards
* Timelines
* Visual pipelines
* Progress indicators
* Status indicators
* Interactive configuration
* Inline editing
* Contextual actions
* Good empty states
* Clear error explanations

---

# 32. Design Principle: Progressive Disclosure

Do not show everything immediately.

Example:

Default:

```text
Application

🟢 Healthy

3 instances

CPU 42%
Memory 51%

[ Deploy ]
[ Logs ]
[ Settings ]
```

Advanced:

```text
Advanced

Kubernetes
Deployment
Service
Ingress
HPA
Pod
Node
Events
YAML
```

The advanced system must exist, but it should not dominate the beginner experience.

---

# 33. Deployment State Machine

Implement deployments as a state machine.

Example:

```text
PENDING
 ↓
QUEUED
 ↓
BUILDING
 ↓
TESTING
 ↓
PACKAGING
 ↓
DEPLOYING
 ↓
HEALTH_CHECK
 ↓
SUCCESS
```

Failure states:

```text
BUILD_FAILED
TEST_FAILED
PACKAGE_FAILED
DEPLOY_FAILED
HEALTH_CHECK_FAILED
CANCELLED
ROLLED_BACK
```

The UI should visually reflect these states.

---

# 34. Notifications

Notify users about meaningful events.

Examples:

```text
🟢 Deployment successful

Customer API v1.42.8
Production

2 minutes ago
```

```text
🔴 Deployment failed

Payment Service

DATABASE_URL is missing.
```

Support:

* In-app
* Email
* Slack
* Webhook

Later support:

* Discord
* Microsoft Teams

---

# 35. Do Not Overbuild

Do NOT attempt to build all functionality immediately.

Build vertically.

## MVP

The MVP must support:

1. User authentication
2. Organization
3. GitHub connection
4. Repository selection
5. Application detection
6. Application configuration
7. Build
8. Docker image creation
9. Deployment
10. Deployment status
11. Logs
12. Environment variables
13. Rollback

The MVP should already feel polished.

---

# 36. MVP User Journey

The complete MVP experience should be:

```text
Sign Up
   ↓
Create Organization
   ↓
+ New Application
   ↓
Connect GitHub
   ↓
Select Repository
   ↓
Automatic Detection
   ↓
Review Configuration
   ↓
Deploy
   ↓
Build
   ↓
Deploy
   ↓
🟢 Application Running
```

A technically inexperienced user should be able to complete this without documentation.

---

# 37. Development Strategy

Build in this order:

## Phase 1

Create:

* Authentication
* Organization
* Application model
* GitHub integration
* Repository selection
* Application detection
* Basic application dashboard

## Phase 2

Create:

* Pipeline engine
* Build worker
* Docker build
* Container registry integration
* Deployment engine

## Phase 3

Create:

* Deployment timeline
* Logs
* Rollback
* Environment variables
* Secrets

## Phase 4

Create:

* Kubernetes integration
* Scaling
* Domains
* SSL
* Health checks

## Phase 5

Create:

* Monitoring
* Metrics
* Alerts
* Notifications

## Phase 6

Create:

* AI DevOps assistant
* Automatic diagnosis
* Suggested fixes
* AI deployment actions

---

# 38. Development Rules for the AI Coding Agent

When implementing this product:

### Rule 1

Do not implement unnecessary complexity before the basic deployment journey works.

### Rule 2

Every feature must have a clear beginner-friendly UI.

### Rule 3

Do not expose implementation details unless they are useful to the current task.

### Rule 4

Prefer sensible defaults over configuration forms.

### Rule 5

Use progressive disclosure.

### Rule 6

Never require YAML when a visual configuration can represent the same thing.

### Rule 7

Every technical error must have a human-readable explanation.

### Rule 8

Every destructive production operation requires confirmation.

### Rule 9

Never expose secrets.

### Rule 10

Build reusable UI components.

### Rule 11

Keep the application architecture modular.

### Rule 12

Do not create microservices merely for the sake of microservices.

### Rule 13

Every async operation must have visible progress.

### Rule 14

Every deployment must have an immutable deployment history.

### Rule 15

Every deployment must be rollbackable.

---

# 39. Quality Standard

Before considering a feature complete, ask:

### Beginner test

Can a new developer understand this without knowing Kubernetes?

### UX test

Can the user understand what is happening within 5 seconds?

### Error test

If something fails, does the UI explain:

```text
What happened?
Why?
What should I do?
```

### Advanced test

Can an experienced developer access the technical details when needed?

### Safety test

Can a user accidentally destroy production?

If yes, add confirmation and safer defaults.

---

# 40. Final Product Philosophy

The platform should make complicated infrastructure feel simple.

The underlying system may contain:

```text
Git
CI
CD
Docker
Container Registry
Kubernetes
Ingress
Load Balancer
Secrets
Monitoring
Logs
Metrics
Workers
Queues
```

But the user should primarily see:

```text
Applications

🟢 Healthy
🔴 Failed
🟡 Deploying

Deploy
Logs
Monitor
Rollback
```

The goal is NOT to remove powerful DevOps functionality.

The goal is:

> **Hide complexity until the user needs it.**

The final experience should make a beginner think:

> "I don't know how Kubernetes works, but I know how to deploy my application."

And make an experienced developer think:

> "This is simple when I want it to be simple, but I can still access the underlying infrastructure when I need control."
