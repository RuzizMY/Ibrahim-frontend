Absolutely. For your AI coding agent, I would make this **much more implementation-specific** than the previous prompt. The important part is that it understands **CI, CD, immutable releases, deployment strategies, testing stages, zero-downtime, runners, artifacts, and the beginner-friendly UI**.

# BUILD THIS PRODUCT: SIMPLE CI/CD + ZERO-DOWNTIME DEPLOYMENT PLATFORM

## 1. PRODUCT OBJECTIVE

Build a production-grade multi-tenant SaaS platform that makes CI/CD and application deployment extremely easy for beginners while still providing advanced DevOps capabilities for experienced developers.

The platform should combine the best concepts from:

* Vercel
* Railway
* Render
* GitHub Actions
* Jenkins
* GitLab CI/CD
* Docker
* Kubernetes
* ArgoCD

But DO NOT copy their complicated user experience.

The main product philosophy is:

> **"Connect your Git repository, and we take care of build, testing, deployment, monitoring, and rollback."**

The user should NOT need to understand:

* Jenkins
* Jenkinsfile
* GitHub Actions YAML
* Docker
* Kubernetes YAML
* Pods
* ReplicaSets
* Services
* Ingress
* Helm
* CI runners
* Container registries
* Blue/green deployment
* Canary deployment

unless they explicitly enter Advanced Mode.

---

# 2. MOST IMPORTANT ARCHITECTURAL PRINCIPLE

The platform MUST use immutable builds/releases.

NEVER directly replace the currently running production application.

Bad:

```text
Production v1
    ↓
STOP
    ↓
BUILD v2
    ↓
START v2
```

This creates downtime.

Instead:

```text
Production v1
    ↓
still serving traffic

Git Push
    ↓
Build v2
    ↓
Test v2
    ↓
Create immutable artifact
    ↓
Start v2
    ↓
Health Check v2
    ↓
v2 Healthy
    ↓
Switch traffic
    ↓
Drain v1
    ↓
Remove v1 later
```

The platform must always build and validate a new version BEFORE routing production traffic to it.

---

# 3. CORE CONCEPTS

The platform should separate these concepts:

```text
Git Commit
     ↓
Build
     ↓
Test
     ↓
Artifact
     ↓
Release
     ↓
Deployment
     ↓
Environment
```

Example:

```text
Git commit abc123
       ↓
Build #821
       ↓
Docker image
customer-api:abc123
       ↓
Release #421
       ↓
Staging deployment
       ↓
Production deployment
```

The exact same immutable artifact should move from staging to production.

DO NOT rebuild the application separately for production.

---

# 4. HIGH-LEVEL ARCHITECTURE

Build the system as a control plane.

```text
                         WEB UI
                           │
                           ▼
                    API / CONTROL PLANE
                           │
       ┌───────────────────┼────────────────────┐
       │                   │                    │
       ▼                   ▼                    ▼
 Git Integration      Pipeline Engine      Deployment Engine
       │                   │                    │
       │                   ▼                    ▼
       │              Job Queue             Runtime
       │                   │                    │
       │                   ▼              ┌─────┴──────┐
       │               CI Workers         │            │
       │                                  Docker    Kubernetes
       │
       ▼
GitHub / GitLab / Bitbucket
```

The control plane manages:

* Applications
* Repositories
* Pipelines
* Builds
* Tests
* Artifacts
* Releases
* Deployments
* Environments
* Infrastructure
* Secrets
* Logs
* Metrics
* Users
* Organizations

---

# 5. MULTI-TENANT ARCHITECTURE

Everything must belong to an organization.

```text
Organization
├── Members
├── Projects
│   └── Applications
│       ├── Repository
│       ├── Pipelines
│       ├── Builds
│       ├── Releases
│       ├── Environments
│       ├── Deployments
│       ├── Domains
│       ├── Secrets
│       └── Monitoring
└── Infrastructure
```

Implement strict tenant isolation.

Users must never access another organization's:

* repositories
* builds
* logs
* secrets
* deployments
* infrastructure
* artifacts

---

# 6. PRIMARY USER JOURNEY

The primary flow must be:

```text
Sign Up
   ↓
Create Organization
   ↓
+ New Application
   ↓
Connect GitHub/GitLab/Bitbucket
   ↓
Select Repository
   ↓
Select Branch
   ↓
Automatic Detection
   ↓
Recommended Pipeline
   ↓
Review
   ↓
Deploy
   ↓
Build
   ↓
Test
   ↓
Create Release
   ↓
Deploy Staging / Production
   ↓
Health Check
   ↓
Application Running
```

A beginner should be able to complete this without reading documentation.

---

# 7. APPLICATION-FIRST UI

The primary object should be an Application.

DO NOT make Repository the main object.

An Application contains:

```text
Application
├── Overview
├── Source
├── Pipeline
├── Builds
├── Releases
├── Deployments
├── Environments
├── Logs
├── Monitoring
├── Domains
├── Variables
├── Secrets
└── Advanced
```

---

# 8. PRIMARY NAVIGATION

Keep navigation minimal:

```text
Overview

Applications

Deployments

Monitoring

Infrastructure

Team

Settings
```

Do NOT expose:

```text
Repositories
Branches
Commits
Actions
Runners
Artifacts
Kubernetes
Pods
Services
Ingress
Namespaces
```

as primary navigation.

Those belong inside contextual/advanced views.

---

# 9. NEW APPLICATION

When the user clicks:

```text
+ New Application
```

show:

```text
What are you deploying?

○ Web Application
○ API / Backend
○ Static Website
○ Worker
○ Docker Application
○ Kubernetes Application
```

Then:

```text
Connect Source

[ GitHub ]
[ GitLab ]
[ Bitbucket ]
```

Then:

```text
Repository
[ company/customer-api ▼ ]

Branch
[ main ▼ ]
```

---

# 10. AUTOMATIC APPLICATION DETECTION

Scan the repository automatically.

Detect files such as:

```text
package.json
pom.xml
build.gradle
requirements.txt
pyproject.toml
go.mod
Cargo.toml
Dockerfile
docker-compose.yml
```

Detect:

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

Example:

```text
We detected:

✓ Java 21
✓ Spring Boot
✓ Maven
✓ JUnit
✓ Dockerfile
✓ PostgreSQL dependency

Recommended pipeline:

✓ Compile
✓ Unit tests
✓ Integration tests
✓ Build JAR
✓ Build Docker image
✓ Security scan
✓ Deploy staging
✓ API health test
✓ Production deployment
```

Button:

```text
[ Use Recommended Pipeline ]
```

---

# 11. PIPELINE MODEL

A pipeline consists of stages.

Example:

```text
SOURCE
  ↓
BUILD
  ↓
UNIT TEST
  ↓
INTEGRATION TEST
  ↓
SECURITY SCAN
  ↓
PACKAGE
  ↓
CONTAINER BUILD
  ↓
STAGING
  ↓
E2E TEST
  ↓
APPROVAL
  ↓
PRODUCTION
```

Every stage should have:

```text
id
name
type
order
configuration
conditions
timeout
retryPolicy
environment
status
```

---

# 12. PIPELINE TYPES

Support these stage types:

### Source

```text
Git Checkout
```

### Build

```text
Compile
Build Application
Install Dependencies
```

### Testing

```text
Unit Test
Integration Test
E2E Test
API Test
Smoke Test
```

### Security

```text
Dependency Scan
Container Scan
SAST
Secret Scan
```

### Packaging

```text
JAR
NPM Package
Docker Image
Binary
```

### Deployment

```text
Deploy
Rollback
Scale
```

### Control

```text
Manual Approval
Condition
Wait
Notification
```

---

# 13. VISUAL PIPELINE BUILDER

DO NOT make YAML the primary interface.

Show:

```text
┌───────────────┐
│ Git Checkout  │
└───────┬───────┘
        ↓
┌───────────────┐
│ Build         │
│ Maven         │
└───────┬───────┘
        ↓
┌───────────────┐
│ Unit Tests    │
│ JUnit         │
└───────┬───────┘
        ↓
┌───────────────┐
│ Integration   │
│ Testcontainers│
└───────┬───────┘
        ↓
┌───────────────┐
│ Docker Build  │
└───────┬───────┘
        ↓
┌───────────────┐
│ Deploy        │
│ Staging       │
└───────────────┘
```

Each node must be clickable.

The user can:

* Add stage
* Delete stage
* Reorder stages
* Edit configuration
* Duplicate stage
* Disable stage
* Configure retries
* Configure conditions

---

# 14. BEGINNER MODE VS ADVANCED MODE

### Beginner Mode

Show:

```text
Build
Test
Deploy
```

### Advanced Mode

Show:

```text
Checkout
Maven
JUnit
Testcontainers
Docker
Registry
Kubernetes
Helm
Ingress
HPA
```

Both modes must operate on the same pipeline engine.

Do NOT create separate systems.

---

# 15. CI EXECUTION ENGINE

CI must run on isolated workers.

Concept:

```text
Pipeline
    ↓
Job Queue
    ↓
CI Worker
    ↓
Checkout
    ↓
Execute commands
    ↓
Collect logs
    ↓
Upload artifacts
    ↓
Report result
```

Workers should be disposable.

A failed build must not affect the control plane.

---

# 16. BUILD ENVIRONMENT

Each job should have:

```text
CPU
Memory
Disk
Timeout
Runtime
Environment Variables
Secrets
Workspace
```

Support configurable runtimes:

```text
Node.js 20
Node.js 22

Java 17
Java 21
Java 25

Python 3.11
Python 3.12
Python 3.13

Go
Rust
```

Allow custom Docker-based build environments later.

---

# 17. JUNIT AND TESTING

IMPORTANT:

JUnit is NOT outside the pipeline.

JUnit is executed BY the pipeline.

Example:

```text
Git Push
   ↓
Jenkins-like Pipeline Engine
   ↓
Compile
   ↓
JUnit
   ↓
Integration Test
   ↓
Package
```

For Java/Maven:

```bash
./mvnw test
```

For Gradle:

```bash
./gradlew test
```

Automatically detect JUnit reports.

Collect:

```text
Tests
Passed
Failed
Skipped
Duration
Coverage
```

Display:

```text
Unit Tests

✓ 248 passed
✕ 2 failed
○ 4 skipped

Duration: 18s
```

If a required test stage fails, subsequent deployment stages must NOT execute.

---

# 18. INTEGRATION TESTING

Support infrastructure-dependent tests.

For example:

```text
Spring Boot
   ↓
Testcontainers
   ├── PostgreSQL
   ├── Redis
   └── Kafka
```

Pipeline:

```text
Compile
   ↓
JUnit
   ↓
Start Testcontainers
   ↓
Integration Tests
   ↓
Destroy Testcontainers
```

The worker must clean up temporary resources.

---

# 19. POST-DEPLOYMENT TESTING

Support tests against an actual deployed environment.

Example:

```text
Build
 ↓
Deploy Staging
 ↓
Wait for Healthy
 ↓
API Tests
 ↓
Smoke Tests
 ↓
E2E Tests
```

For example:

```text
GET /health
POST /api/login
GET /api/customers
POST /api/orders
```

These tests should run against the deployed staging application.

This is DIFFERENT from JUnit unit tests.

---

# 20. CI FAILURE BEHAVIOR

If:

```text
Compile ❌
```

stop.

If:

```text
JUnit ❌
```

stop.

If:

```text
Integration Test ❌
```

stop.

If:

```text
Security Scan ❌
```

stop if configured as a blocking stage.

If:

```text
Staging deployment ❌
```

do not run E2E tests.

If:

```text
Staging E2E ❌
```

do not deploy production.

---

# 21. ARTIFACTS

Every successful build should produce an immutable artifact.

Examples:

```text
customer-api.jar
customer-api:v1.42.8
customer-api:git-abc123
```

Prefer content-addressable or immutable identifiers where possible.

Artifacts must have:

```text
Build ID
Commit SHA
Repository
Branch
Created At
Checksum
Version
Registry Location
```

---

# 22. RELEASES

A Release represents an immutable version that can be deployed.

Example:

```text
Release #421

Commit:
abc1234

Artifact:
customer-api:sha256:xxxxx

Created:
26 Aug 2026 18:42
```

The same Release can be deployed to:

```text
Development
Staging
Production
```

DO NOT rebuild the artifact between environments.

---

# 23. ENVIRONMENTS

Support:

```text
Development
Staging
Production
```

Each environment has:

```text
Variables
Secrets
Resources
Domains
Scaling
Deployment strategy
Health checks
```

---

# 24. ZERO-DOWNTIME DEPLOYMENT

Production deployments MUST use a safe deployment strategy.

The default should be equivalent to:

```text
Current Version
     ↓
Still serving traffic

New Version
     ↓
Start separately
     ↓
Health check
     ↓
Ready
     ↓
Switch traffic
     ↓
Drain old version
     ↓
Terminate old version
```

NEVER:

```text
Stop current
↓
Deploy new
```

unless the user explicitly chooses a downtime deployment strategy.

---

# 25. BLUE/GREEN DEPLOYMENT

Support Blue/Green.

Example:

```text
Production Router

        │
        ▼
     BLUE
   v1.42.7
    🟢 LIVE
```

Deploy:

```text
GREEN
v1.42.8
```

Then:

```text
BLUE
v1.42.7
🟢

GREEN
v1.42.8
🟢 HEALTHY
```

Switch:

```text
Traffic
   ↓
GREEN
```

Then drain BLUE.

Rollback:

```text
Traffic
   ↓
BLUE
```

Rollback should be extremely fast.

---

# 26. ROLLING DEPLOYMENT

For multiple instances:

```text
v1
v1
v1
v1
```

Deploy:

```text
v2
v1
v1
v1
```

Then:

```text
v2
v2
v1
v1
```

Then:

```text
v2
v2
v2
v1
```

Finally:

```text
v2
v2
v2
v2
```

Never take the whole application offline.

---

# 27. CANARY DEPLOYMENT

Support later:

```text
100% v1
```

Deploy v2:

```text
95% v1
5% v2
```

Then:

```text
75% v1
25% v2
```

Then:

```text
50% v1
50% v2
```

Then:

```text
100% v2
```

Automatically rollback if:

```text
Error rate > threshold
Latency > threshold
Health check failures
Crash rate > threshold
```

---

# 28. HEALTH CHECK

Before routing traffic to a new version, run:

```text
Startup Check
       ↓
Readiness Check
       ↓
Health Endpoint
       ↓
Application Metrics
```

For example:

```text
GET /health
```

Only mark deployment as READY when configured checks succeed.

---

# 29. GRACEFUL SHUTDOWN

When removing the old version:

```text
Stop accepting new requests
       ↓
Allow active requests to finish
       ↓
Terminate application
```

Support graceful shutdown for:

* HTTP
* WebSocket
* background workers

---

# 30. NEXT.JS DEPLOYMENT

For Next.js applications, support immutable deployments.

Conceptually:

```text
Git Push
   ↓
Build Next.js
   ↓
Deployment A
```

New push:

```text
Build Next.js
   ↓
Deployment B
```

Do NOT overwrite Deployment A.

Keep deployment-specific static assets available.

Then:

```text
Deployment B
     ↓
Health Check
     ↓
Ready
     ↓
Production Router
     ↓
B becomes active
```

Old deployment remains available temporarily for rollback and connection draining.

---

# 31. BACKEND DEPLOYMENT

For Spring Boot:

```text
Git Push
   ↓
Checkout
   ↓
Maven Compile
   ↓
JUnit
   ↓
Integration Tests
   ↓
Package JAR
   ↓
Build Docker Image
   ↓
Push Registry
   ↓
Create Release
   ↓
Deploy Staging
   ↓
Health Check
   ↓
API Tests
   ↓
Approval
   ↓
Deploy Production
   ↓
Rolling / Blue-Green
   ↓
Health Check
   ↓
Traffic Switch
```

---

# 32. DEPLOYMENT TIMELINE UI

Every deployment must show a visual timeline.

Example:

```text
Production

v1.42.8

✓ Git Checkout       3s
✓ Compile            12s
✓ JUnit              18s
✓ Integration Test   42s
✓ Security Scan      15s
✓ Docker Build       31s
✓ Deploy Staging     20s
✓ API Test           8s
✓ Approval           2m
✓ Production        24s
✓ Health Check       6s

Total: 4m 39s
```

Each stage is clickable.

---

# 33. DEPLOYMENT ERROR UX

Do NOT show raw errors as the primary experience.

Bad:

```text
java.net.ConnectException:
Connection refused
```

Good:

```text
🔴 Deployment Failed

The application could not connect to PostgreSQL.

What happened?

The database connection was refused.

Likely causes:

• DATABASE_URL is incorrect
• PostgreSQL is unavailable
• Network access is blocked

[ Check Environment Variables ]

[ View Technical Logs ]
```

Always provide:

```text
What happened?
Why?
Recommended action?
Technical details?
```

---

# 34. LOGGING

Collect logs from:

* CI worker
* Build
* Test
* Docker
* Deployment
* Application
* Infrastructure

Provide:

```text
Simple
Technical
```

views.

Allow:

```text
Search
Filter
Timestamp
Stage
Severity
Download
```

---

# 35. MONITORING

Application dashboard:

```text
Status
CPU
Memory
Requests
Latency
Errors
Restarts
Instances
```

Example:

```text
Customer API

🟢 Healthy

Requests
12.4k/min

Error Rate
0.12%

Latency
142ms

CPU
41%

Memory
58%

Instances
3
```

---

# 36. ROLLBACK

Every production deployment must support rollback.

Example:

```text
Current

v1.42.8
🟢 Active

Previous

v1.42.7
🟢 Available
```

Button:

```text
[ Rollback ]
```

Rollback should switch traffic to the previous healthy release rather than rebuilding.

---

# 37. AI DEVOPS ASSISTANT

Build an AI layer that can understand:

* Pipeline runs
* Git commits
* Build logs
* Test failures
* Deployment logs
* Application logs
* Metrics
* Infrastructure
* Deployment history

Users can ask:

```text
Why did deployment fail?
```

```text
Why is production slow?
```

```text
What changed in this release?
```

```text
Why did my tests fail?
```

```text
Can I safely deploy this?
```

AI should return actionable explanations.

Example:

```text
Production latency increased after release #421.

I found:

• Latency increased 42%
• Database queries increased 3.1x
• The change occurred in commit abc1234
• OrderService was modified

Likely cause:
An additional database query was introduced.

[ Inspect Commit ]

[ Rollback Release ]
```

Any production-changing AI action MUST require confirmation.

---

# 38. AI SHOULD ALSO GENERATE PIPELINES

When a repository is connected:

```text
AI / Detector:

I found:

Java 21
Spring Boot
Maven
JUnit
Testcontainers
Dockerfile
PostgreSQL
Redis
```

Generate:

```text
Recommended Pipeline

Checkout
↓
Maven Compile
↓
JUnit
↓
Integration Tests
↓
Docker Build
↓
Security Scan
↓
Deploy Staging
↓
API Test
↓
Approval
↓
Production
```

The user can accept it.

---

# 39. SIMPLE PIPELINE TEMPLATES

Provide:

### Simple

```text
Build
 ↓
Deploy
```

### Standard

```text
Build
 ↓
Unit Test
 ↓
Deploy
```

### Safe

```text
Build
 ↓
Unit Test
 ↓
Integration Test
 ↓
Staging
 ↓
Smoke Test
 ↓
Approval
 ↓
Production
```

### Enterprise

```text
Build
 ↓
Unit Test
 ↓
Integration Test
 ↓
SAST
 ↓
Dependency Scan
 ↓
Container Scan
 ↓
Staging
 ↓
E2E
 ↓
Approval
 ↓
Canary
 ↓
Production
```

---

# 40. ADVANCED DEVOPS MODE

Advanced users should be able to see:

```text
Raw Pipeline Definition
Runner
Dockerfile
Container Image
Registry
Kubernetes
Deployment
Service
Ingress
HPA
Pod
Node
Events
Environment
YAML
```

But this should never be the default UI.

---

# 41. AUDIT LOG

Record:

```text
User
Action
Resource
Timestamp
IP
Before
After
```

Examples:

```text
Ahmad deployed Release #421
Sarah changed Production DATABASE_URL
Admin scaled Customer API from 3 → 5 instances
```

---

# 42. SECURITY

Implement:

* RBAC
* Organization isolation
* Encrypted secrets
* Secret masking
* Audit logs
* OAuth
* Webhook validation
* Signed artifacts where appropriate
* Build isolation
* Worker isolation
* Least privilege
* Secure credential storage

NEVER expose secrets in:

* logs
* API responses
* UI
* AI prompts
* pipeline output

---

# 43. FAILURE AND RETRY

Every pipeline stage should support:

```text
Retry
Cancel
Timeout
Continue on failure
Fail pipeline
```

Example:

```text
Integration Test

Retry:
3 attempts

Timeout:
10 minutes
```

The platform must clearly distinguish:

```text
FAILED
RETRYING
CANCELLED
TIMEOUT
SUCCESS
SKIPPED
```

---

# 44. EVENT SYSTEM

Implement internal events:

```text
RepositoryPush
PipelineStarted
StageStarted
StageCompleted
StageFailed
BuildStarted
BuildCompleted
TestStarted
TestCompleted
ArtifactCreated
ReleaseCreated
DeploymentStarted
DeploymentReady
TrafficShifted
DeploymentCompleted
DeploymentFailed
RollbackStarted
RollbackCompleted
```

These events should power:

* Timeline
* Notifications
* Audit logs
* Monitoring
* AI analysis

---

# 45. DATABASE MODEL

At minimum create:

```text
organizations
users
organization_members
projects
applications
repositories
pipelines
pipeline_stages
pipeline_runs
pipeline_stage_runs
builds
test_runs
artifacts
releases
environments
deployments
deployment_instances
deployment_events
environment_variables
secrets
domains
clusters
nodes
logs
metrics
notifications
audit_logs
```

Use proper foreign keys and tenant isolation.

---

# 46. IMPORTANT DOMAIN DISTINCTIONS

Do NOT confuse:

### Build

```text
Compile source code
Run unit tests
Create artifact
```

### Artifact

```text
Immutable output from build
```

### Release

```text
Version of the application associated with an immutable artifact
```

### Deployment

```text
Release deployed into an environment
```

### Environment

```text
Development / Staging / Production
```

This separation is fundamental.

---

# 47. RECOMMENDED BACKEND DESIGN

Start as a modular monolith.

Recommended modules:

```text
auth
organizations
applications
git
pipeline
runner
build
test
artifact
release
deployment
environment
infrastructure
logs
monitoring
notification
ai
audit
```

Do NOT immediately create dozens of microservices.

The architecture should allow extraction later.

---

# 48. QUEUE

Long-running operations must NOT block API requests.

Use a queue for:

```text
Build
Test
Docker Build
Deployment
Rollback
Monitoring Jobs
```

Example:

```text
API
 ↓
Queue
 ↓
Worker
 ↓
Job
 ↓
Event
 ↓
Database
 ↓
WebSocket/SSE
 ↓
UI
```

The frontend should receive live updates.

---

# 49. REAL-TIME UI

Pipeline execution should update in real time.

Example:

```text
Build
🟡 Running 38%

Tests
○ Waiting

Deploy
○ Waiting
```

Then:

```text
Build
✓ Completed

Tests
🟡 Running

Deploy
○ Waiting
```

Use WebSocket or Server-Sent Events where appropriate.

---

# 50. PRODUCT DESIGN RULES

The UI must feel:

* Fast
* Modern
* Minimal
* Interactive
* Friendly
* Professional

Prefer:

* Cards
* Timelines
* Visual pipelines
* Status indicators
* Progress bars
* Inline editing
* Contextual actions
* Good empty states

Avoid:

* Dense enterprise tables
* Giant forms
* Excessive tabs
* YAML-first workflows
* Technical jargon
* Nested configuration screens
* 20 different menus

---

# 51. THE MOST IMPORTANT UX RULE

Every technical concept should have a beginner-friendly representation.

Examples:

Instead of:

```text
Kubernetes Deployment
```

show:

```text
Application
```

Instead of:

```text
HPA
```

show:

```text
Automatic Scaling
```

Instead of:

```text
Pod
```

show:

```text
Instance
```

Instead of:

```text
Ingress
```

show:

```text
Domain / Traffic
```

Instead of:

```text
Container Registry
```

show:

```text
Application Image
```

Advanced users can still access the technical terminology.

---

# 52. MVP IMPLEMENTATION ORDER

Build vertically rather than creating every screen first.

## Phase 1 — Foundation

Implement:

* Authentication
* Organization
* RBAC
* Application
* GitHub OAuth
* Repository selection

## Phase 2 — CI

Implement:

* Pipeline
* Pipeline stages
* Queue
* Worker
* Build
* Unit test
* Integration test
* Logs
* Artifacts

## Phase 3 — Release

Implement:

* Release
* Docker image
* Registry
* Environment
* Staging deployment

## Phase 4 — Production

Implement:

* Production deployment
* Health checks
* Zero-downtime deployment
* Rolling deployment
* Blue/green deployment
* Rollback

## Phase 5 — Observability

Implement:

* Application logs
* Metrics
* Health
* Deployment timeline
* Alerts

## Phase 6 — Advanced

Implement:

* Kubernetes
* Canary
* Autoscaling
* Domains
* SSL
* Advanced YAML
* Advanced infrastructure

## Phase 7 — AI

Implement:

* Failure analysis
* Pipeline generation
* Deployment diagnosis
* AI recommendations
* AI-assisted remediation

---

# 53. FIRST VERTICAL SLICE

Do NOT attempt the entire platform immediately.

The first working vertical slice MUST be:

```text
GitHub
  ↓
Repository
  ↓
Commit
  ↓
Pipeline
  ↓
Build
  ↓
JUnit
  ↓
Docker Build
  ↓
Artifact
  ↓
Release
  ↓
Staging
  ↓
Health Check
  ↓
Production
  ↓
Zero-Downtime Deployment
  ↓
Live Application
```

Once this works end-to-end, expand the system.

---

# 54. ACCEPTANCE TEST

The system should pass this scenario:

1. User creates an account.
2. User creates an organization.
3. User connects GitHub.
4. User selects a Spring Boot repository.
5. System detects Java/Spring Boot/Maven/JUnit/Docker.
6. System generates a recommended pipeline.
7. User clicks Deploy.
8. System checks out the repository.
9. System compiles it.
10. System runs JUnit.
11. System runs integration tests.
12. System builds the JAR.
13. System builds a Docker image.
14. System stores the immutable image.
15. System creates a Release.
16. System deploys to staging.
17. System runs health checks.
18. System runs API/smoke tests.
19. System deploys production.
20. Existing production version continues serving traffic during deployment.
21. New version starts separately.
22. New version becomes healthy.
23. Traffic switches to the new version.
24. Old version is gracefully drained.
25. Deployment becomes SUCCESS.
26. User sees the entire deployment timeline.
27. User can rollback to the previous release.

---

# 55. FINAL PRODUCT PRINCIPLE

The underlying platform should be technically sophisticated.

It may use:

```text
Git
CI
CD
Docker
Container Registry
Workers
Queues
Kubernetes
Load Balancers
Health Checks
Blue/Green
Rolling Deployments
Canary Deployments
Observability
AI
```

But the user experience should be:

```text
Connect Repository
       ↓
Deploy
       ↓
Build
       ↓
Test
       ↓
Deploy
       ↓
🟢 Healthy
```

The user should feel:

> "I don't need to know DevOps to deploy my application."

While an expert should feel:

> "I can access the underlying pipeline, runner, Docker, Kubernetes, deployment strategy, logs, and infrastructure whenever I need them."

Build the product around this philosophy from the beginning.
