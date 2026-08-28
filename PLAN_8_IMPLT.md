# PLAN_8 — Implementation Plan (Enterprise MLOps + Data Management Platform)

> **Source of vision:** [PLAN_8.md](./PLAN_8.md)
> **Related:** [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) (Applications + Deployments), [PLAN_7_IMPLT.md](./PLAN_7_IMPLT.md) (Telemetry), [WORKFLOW_DAG.md](./WORKFLOW_DAG.md) (workflow engine), [MULTI_TENANT.md](./MULTI_TENANT.md) (tenancy backlog)
> **Status:** Draft implementation roadmap.
>
> PLAN_8 describes a full enterprise Data + ML lifecycle platform. In this repo it should **not**
> become a second product with dozens of disconnected routes. The existing app already has the
> control-plane skeleton: workspaces, members, data sources, workflow DAGs, model registry, model
> prediction APIs, deployments, infrastructure, Kubernetes, logs, traces, alerts, dashboards,
> API catalog, secrets and settings.
>
> This plan turns those surfaces into one connected MLOps product.

---

## 0. Ground Rule — Product Spine, Not Parallel Product

| Rule | Meaning |
|---|---|
| **Workspace is the organization for v1** | Current `workspaceId` is the tenancy boundary. Do not create a separate Organization model until the multi-tenant plan requires it. |
| **Model Registry is the PLAN_8 build hub** | Do not add a PLAN_8 `/projects` surface. In this product, model families/model registry entries are the build-time grouping for datasets, experiments, training, versions, deployments and monitoring. |
| **App/CI projects stay separate** | Existing `/projects` API rows are application pipeline/build projects from PLAN_6. They must not be reused as MLOps projects. |
| **Workflows are pipelines** | Do not build a second pipeline/orchestration engine. Extend the existing workflow DAG system with data and ML node types. |
| **Models become the Model Registry** | Extend the existing Models module with versions, stages, experiments, lineage, approvals, artifacts and monitoring. |
| **Deployments serve apps and models** | Reuse the existing deployment target/service/deployment system for model APIs, batch inference and streaming inference. |
| **Data Sources are connections, not datasets** | Keep Data Sources as connection records. Add Datasets/Data Assets as first-class resources linked to sources and workflow outputs. |
| **Observability owns monitoring and drift** | Model monitoring, drift, logs, traces, alerts and dashboards must reuse the existing Monitoring/Observe platform. |
| **Settings owns identity, secrets and governance** | Members, RBAC, API tokens, data-source secrets, deploy secrets, audit and approvals should feel like one Settings/Governance surface. |
| **Object storage for data/artifacts** | PostgreSQL stores metadata. Dataset files, features, artifacts, models and predictions live in storage. |
| **No Kubernetes lock-in** | Kubernetes is one compute/deploy provider. Business logic talks through compute/deployment abstractions. |

If a phase below creates a duplicate engine for something already shipped, split the work and attach
it to the existing module instead.

---

## 1. Existing Feature Map

| PLAN_8 area | Existing surface | Decision |
|---|---|---|
| Organizations | Workspaces + members | Treat Workspace as Organization in v1. |
| Projects | Existing `/projects` API is for app/CI pipelines | Do not expose PLAN_8 Projects. Use Model Registry as the build grouping and keep app projects under Applications. |
| Data Sources / Connections | `/data-sources`, Settings connectors, `data_sources` API | Keep and expand connector registry. |
| Dataset Registry | Partial through workflow `DataRef` / `WorkflowDataset` | Add Datasets + Dataset Versions over existing workflow outputs. |
| Data Processing | Workflows DAG, SQL transform, script/container tasks, executors | Extend Workflows with data processing templates and quality gates. |
| Data Quality | Missing | Add rule engine tied to Dataset Versions and Workflow tasks. |
| Lineage | Partial through workflow run/task input/output refs | Add structured lineage table/API and render graph from real metadata. |
| Feature Store | Missing | Add as ML/Data module using Dataset Versions and transformations. |
| Experiments | Missing | Add under ML and link to Training Jobs, Dataset Versions and Models. |
| Training Jobs | Partial through workflow container/script/k8s executors | Model as workflow-backed jobs with ML-specific metadata. |
| Model Registry | `/models`, versions, uploads/provider/path, API enablement | Extend current Models module rather than replace it. |
| Prediction APIs | Existing model `predict` endpoint and API details panel | Keep; add deployment/runtime linkage and stages. |
| Deployments | `/deployments`, deploy targets, strategies, env vars, rollback | Reuse for model serving and inference workloads. |
| Monitoring | `/observe`, `/logs`, `/traces`, `/alerts`, `/dashboards` | Add model/data/drift panels here. |
| Kubernetes / Infrastructure | `/kubernetes`, `/infrastructure`, `/cloud`, agents | Keep as Advanced/Compute surfaces. |
| Secrets & Connections | Data-source masked secrets, deploy secret groups, API tokens | Unify UX and references, avoid another secret store. |
| API / SDK / CLI | API catalog/client/runner/mock exists | REST API first; CLI/SDK later over same APIs. |

---

## 2. Target Product Shape

The final navigation should be lifecycle-oriented, not noun-sprawl:

```text
Overview
Build
Data
Pipelines
ML
Deployments
Monitoring
Infrastructure
Governance
Settings
```

Inside the Model Registry / Model detail experience:

```text
Overview
Data
Pipelines
Experiments
Models
Deployments
Monitoring
Settings
```

Resource flow:

```text
Data Source
  -> Data Asset
  -> Dataset Version
  -> Workflow / Processing Job
  -> Quality Report
  -> Feature Set
  -> Experiment Run
  -> Training Job
  -> Model Version
  -> Deployment
  -> Prediction API
  -> Monitoring / Drift
  -> Retraining Workflow
```

Every step must be clickable, traceable and scoped by `workspaceId`, then by model/model-version
context where present. App/CI `projectId` is not the PLAN_8 grouping key.

---

## 3. Additive Data Model

Names are conceptual. Keep exact schema consistent with the backend conventions.

| Entity | Phase | Purpose |
|---|---|---|
| `data_assets` | P1 | Logical data object: name, source, schema, tags, owner, quality score, lineage summary. |
| `dataset_versions` | P1 | Immutable versions: storage URI, format, schema, row count, content hash, parent version, quality score. |
| `storage_locations` | P1 | Object-storage references and provider metadata. No large data in Postgres. |
| `lineage_edges` | P2 | Structured graph edges between sources, datasets, workflow runs, experiments, models and deployments. |
| `quality_rules` | P2 | Reusable checks: null, uniqueness, range, regex, schema, freshness, custom validation. |
| `quality_reports` | P2 | Per-version/report output, including gate pass/fail and summary metrics. |
| `feature_sets` | P3 | Group of feature definitions for training/serving consistency. |
| `features` | P3 | Feature definition: entity, type, source dataset, transform, freshness, version. |
| `experiments` | P4 | ML experiment namespace with objective, owner and linked model family. |
| `experiment_runs` | P4 | Parameters, metrics, artifacts, dataset version, code version, hardware, cost, output model. |
| `training_jobs` | P4 | Workflow-backed execution record for training: compute, logs, metrics, artifacts, status. |
| `model_versions_ext` | P5 | Extra registry metadata over existing models: stage, framework, runtime, metrics, approval, lineage. |
| `model_approvals` | P5 | Approval records for model promotion/deployment. |
| `inference_jobs` | P6 | Batch, streaming and scheduled inference jobs tied to model versions and datasets. |
| `drift_reports` | P6 | Feature/prediction/data drift reports and alert links. |
| `cost_records` | P7 | Usage and cost by model family, job, model version, deployment, dataset and compute provider. |
| `audit_events_ext` | P7 | Only if existing audit logs cannot carry the required resource/version metadata. Prefer extending usage first. |

Do not create new records for Apps, Deployments, Workflow Runs, Logs, Traces, Alerts, API Tokens or
Secrets unless the existing models cannot support the required linkage.

---

## 4. Phases

Build in thin vertical slices. Each phase should make the product more connected even before the
entire PLAN_8 vision exists.

```text
P0 Model Registry Foundation
  -> P1 Data Registry
  -> P2 Processing, Quality, Lineage
  -> P3 Feature Store
  -> P4 Experiments + Training
  -> P5 Model Registry + Governance
  -> P6 Model Serving + Monitoring + Retraining
  -> P7 Enterprise Hardening
  -> P8 CLI / SDK / API Maturity
```

---

## P0 — Product Foundation: Model Registry + Unified Build Shell

**Goal:** make the existing product feel like one control plane.

### Backend

- Do not add a new PLAN_8 `projects` table or route.
- Treat the existing Models module as the registry for model families.
- Extend model/model-version metadata so related resources can attach to:
  - model family
  - model version
  - dataset version
  - experiment run
  - workflow/training run
  - deployment
- Add model registry overview aggregation endpoint:
  - datasets
  - workflows
  - experiments
  - training jobs
  - models
  - deployments
  - alerts
  - cost placeholder

### Frontend

- Keep `/models` as the PLAN_8 build hub.
- Redirect `/projects` and `/projects/[id]` to `/models` so the app/CI project concept is not exposed as MLOps project navigation.
- Add or evolve Model Registry tabs:
  - Overview
  - Data
  - Pipelines
  - Experiments
  - Versions
  - Deployments
  - Monitoring
  - Settings
- Update Overview module cards to emphasize Models and Datasets instead of Projects.
- Build menu owns PLAN_8 pages:
  - Datasets
  - Models
  - Charts/visualizations

### Combine Existing Features

- Workspace = Organization.
- Existing global pages remain available.
- Model Registry becomes the seamless PLAN_8 product entry point.
- Applications keep their own app/CI project internals.

### Acceptance

- A user can start from Models and reach datasets, experiments, deployments and monitoring.
- `/projects` does not appear in the Build menu.
- No existing global route breaks.

---

## P1 — Data Registry: Sources, Assets, Dataset Versions

**Goal:** turn current connections and workflow outputs into managed data assets.

### Backend

- Keep Data Sources as connection records.
- Add Data Assets linked to:
  - a Data Source
  - an uploaded file
  - an object-storage URI
  - a workflow output `DataRef`
- Add immutable Dataset Versions.
- Add schema/statistics capture:
  - row count
  - column count
  - byte size
  - format
  - content hash
  - created by
  - parent version
- Add storage provider abstraction:
  - local
  - S3-compatible
  - R2
  - MinIO
  - GCS/Azure later

### Frontend

- Add `/datasets` and link it from the Build menu near Models.
- Dataset detail tabs:
  - Overview
  - Schema
  - Preview
  - Versions
  - Quality
  - Lineage
  - Processing
  - Access
- Reuse existing query/discover components for preview where possible.

### Combine Existing Features

- Data Sources page remains “Connections.”
- Workflow `DataRef` outputs can be promoted into Dataset Versions.
- Sidebar Data section should separate:
  - Connections
  - Datasets
  - Discover/Console tools

### Acceptance

- A workflow output can be saved as an immutable dataset version.
- Dataset versions cannot be edited in place.

---

## P2 — Processing, Quality Gates, Lineage

**Goal:** make Workflows the data processing and lineage engine.

### Backend

- Extend Workflow task kinds/templates for:
  - read source
  - create dataset
  - SQL transform
  - Python transform
  - DuckDB transform
  - validation
  - write dataset version
- Add Data Quality rules and reports.
- Add quality gate behavior:
  - pass continues downstream
  - fail stops or branches based on task config
- Add structured `lineage_edges`.
- Emit lineage from:
  - source ingestion
  - workflow task input/output refs
  - dataset version creation
  - model registration
  - deployment

### Frontend

- Add Quality tab on Dataset detail.
- Add Lineage graph component reusable by Dataset, Model and Deployment pages.
- Add visual workflow node palette:
  - Source
  - Dataset
  - SQL
  - Python
  - Validation
  - Feature
  - Training
  - Evaluation
  - Model
  - Deployment
  - Notification

### Combine Existing Features

- Existing Workflows builder remains the only DAG builder.
- Existing Workflow runs page becomes the execution detail for processing jobs.
- Existing Logs/Traces can link from workflow task runs.

### Acceptance

- A user can build: Source -> Transform -> Validate -> Dataset v2.
- Dataset detail shows upstream source and downstream workflows/models.

---

## P3 — Feature Store

**Goal:** define reusable features once and use them consistently for training and serving.

### Backend

- Add Feature Sets and Features.
- Each feature links to:
  - entity
  - source dataset version
  - transformation
  - owner
  - data type
  - freshness target
  - version
- Add offline feature materialization as workflow-backed jobs.
- Add online serving metadata without committing to one online store in v1.

### Frontend

- Add Feature Store view under the Model Registry / Build area.
- Feature detail tabs:
  - Overview
  - Definition
  - Versions
  - Materialization
  - Usage
  - Lineage

### Combine Existing Features

- Feature materialization uses Workflows.
- Feature source/outputs use Dataset Versions.
- Monitoring freshness uses existing Alerts/Observe.

### Acceptance

- A feature set can be selected by an experiment/training job.
- Feature lineage shows source dataset and downstream models.

---

## P4 — Experiments + Training Jobs

**Goal:** add the missing ML development loop.

### Backend

- Add Experiments and Experiment Runs.
- Add Training Jobs as workflow-backed execution records.
- Record:
  - dataset version
  - feature set
  - code version / git commit
  - container image
  - parameters
  - metrics
  - artifacts
  - logs
  - hardware
  - cost estimate
  - output model artifact
- Add experiment comparison API.
- Add “register winning run as model version.”

### Frontend

- Add `/experiments` or a Model Registry `Experiments` tab.
- Experiment detail:
  - Runs table
  - Metrics comparison
  - Parameters comparison
  - Artifacts
  - Logs
  - Register Model action
- Add Training Job detail page or panel linked to Workflow Run.

### Combine Existing Features

- Training execution uses Workflows executors:
  - inline
  - node
  - docker
  - k8sJob
- Logs use existing workflow logs/telemetry surfaces.
- Artifacts use object storage.

### Acceptance

- A training workflow can create an experiment run.
- A winning run can create a model version.

---

## P5 — Model Registry, Approval, Governance

**Goal:** turn existing Models into an enterprise model registry.

### Backend

- Extend existing Models with:
  - immutable model versions
  - framework/runtime
  - artifact URI
  - dataset version
  - experiment run
  - metrics
  - dependencies
  - container image
  - stage: Development, Validation, Staging, Production, Archived
  - approval status
  - security status
  - deployment status
- Add model approval records.
- Add model version lineage:
  - dataset version
  - feature set
  - experiment
  - training job
  - deployment
- Add model runtime abstraction:
  - ONNX
  - PyTorch
  - TensorFlow
  - scikit-learn
  - XGBoost
  - custom Python isolated runtime

### Frontend

- Upgrade `/models` to Model Registry.
- Extend `/models/new` without removing the existing upload/path/provider and I/O schema flow:
  - registry metadata: stage, framework/runtime, container image, dependencies
  - Git source context: connection, repository, ref, commit SHA, model/code path
  - lineage: dataset version, feature set, experiment run, training job, workflow run
  - evaluation metrics: accuracy/F1/AUC plus custom key/value metrics
  - governance: owner, approval required, risk level, security status, deployment policy
  - prediction contract: keep generated request/response/cURL preview from the current schema builder
- Model detail tabs:
  - Overview
  - Versions
  - Experiments
  - Metrics
  - Artifacts
  - Lineage
  - Deployments
  - Monitoring
  - API
  - Access
  - Audit
- Add stage promotion workflow.
- Add approval banner for production promotion/deploy.

### Combine Existing Features

- Existing “View API” panel remains but becomes the API tab.
- Existing `enableApi/disableApi/predict/stats` stay, but route through runtime/deployment metadata.
- Existing Deployments handle production rollout.

### Acceptance

- A model version can be promoted through stages.
- Production deployment requires explicit approval when policy requires it.

---

## P6 — Model Serving, Batch Inference, Monitoring, Drift, Retraining

**Goal:** close the production ML loop.

### Backend

- Extend deployment services to support `serviceType: application | model | inference_job`.
- Add DeploymentTarget abstraction if not already sufficient:
  - Kubernetes
  - Docker
  - VM/SSH
  - Cloud later
- Add inference job records:
  - real-time
  - batch
  - streaming
  - scheduled
- Add drift reports:
  - data drift
  - feature drift
  - prediction drift
  - performance when labels arrive
- Add retraining policy triggers:
  - schedule
  - drift threshold
  - accuracy threshold
  - new dataset version
  - webhook/event
- Emit alerts through existing Alerts.

### Frontend

- Add model deployment wizard using existing deployment targets.
- Add Monitoring tab on model:
  - latency
  - throughput
  - error rate
  - CPU/memory/GPU
  - drift
  - performance metrics
- Add Batch Inference flow:
  - choose dataset version
  - choose model version
  - output prediction dataset
- Add Retraining policy editor.

### Combine Existing Features

- Real-time APIs reuse Models + Deployments.
- Batch/scheduled inference uses Workflows.
- Monitoring uses Observe/Logs/Traces/Alerts/Dashboards.
- Drift alerts are alert rules with ML-specific condition metadata.

### Acceptance

- A production model deployment shows API health and drift status.
- A drift alert can trigger a retraining workflow, but auto-promotion is off unless explicitly enabled.

---

## P7 — Enterprise Governance, Cost, Audit, RBAC

**Goal:** make the platform enterprise-operable.

### Backend

- Expand RBAC from workspace roles toward permissions:
  - dataset.read/write/delete
  - experiment.run
  - model.register/approve/deploy/delete
  - pipeline.run/edit
  - deployment.create/update/delete
- Add custom roles later; start with role-to-permission mapping.
- Add audit events for:
  - dataset creation/deletion
  - model registration
  - approval
  - deployment
  - secret access
  - permission changes
  - configuration changes
- Add cost records for:
  - training jobs
  - workflow runs
  - deployments
  - GPU
  - storage
  - inference jobs
- Add governance policies:
  - approval required for production
  - dataset quality gate required
  - model must have lineage
  - model must pass evaluation threshold

### Frontend

- Add Governance section or Settings tabs:
  - RBAC
  - Approvals
  - Audit
  - Policies
  - Cost
- Add model-family and workspace cost dashboards.
- Add resource access panels on Dataset and Model detail pages.

### Combine Existing Features

- Existing Settings Members/API Tokens remain.
- Existing secret groups and data-source secrets remain the credential storage.
- Existing alerts/notifications send approval and policy events.

### Acceptance

- A production model deployment has an audit trail from dataset to approval to deployment.
- Cost can be viewed by model family, model version and training/deployment resource.

---

## P8 — API, CLI, SDK, Developer Experience

**Goal:** expose the same product through stable APIs and engineer tooling.

### Backend/API

- Ensure every UI action has a REST API.
- Add idempotency for mutating lifecycle operations:
  - dataset version create
  - workflow run
  - training job
  - model version register
  - deploy
  - batch inference
- Publish OpenAPI through API Catalog where possible.

### CLI

Initial commands:

```bash
ibrahim dataset list
ibrahim dataset upload customer.csv
ibrahim dataset version create customer-data
ibrahim pipeline run training-pipeline
ibrahim experiment list
ibrahim model list
ibrahim model deploy customer-churn:v12
ibrahim deployment logs customer-churn
ibrahim deployment status customer-churn
```

### SDK

- Python SDK first.
- TypeScript SDK later.
- SDK uses public REST APIs, not internal routes.

### Acceptance

- A user can reproduce the core UI lifecycle from CLI/API:
  - create dataset version
  - run training
  - register model
  - deploy model

---

## 5. Sidebar / Product UX Merge

Avoid adding a new sidebar item for every PLAN_8 noun. Recommended grouping:

```text
Applications
Data
ML
Deployments
Monitoring
Automation
Infrastructure
API
Governance
Settings
```

Suggested mapping:

| Group | Items |
|---|---|
| Data | Connections, Datasets, Features, SQL/Mongo/Elasticsearch Discover |
| ML | Experiments, Training Jobs, Models |
| Deployments | Deploy History, Model Serving, Inference Jobs |
| Monitoring | Services, Logs, Traces, Alerts, Dashboards, Drift |
| Automation | Workflows, State Machines |
| Governance | Approvals, Audit, Cost, Policies |

Model Registry detail pages should be the main PLAN_8 product experience. Global pages remain for operators.

---

## 6. Risk Register

| Risk | Mitigation |
|---|---|
| Too many new modules make the app feel fragmented | Use Model Registry and resource detail tabs as the main UX pattern. |
| Duplicate workflow/pipeline engines | Workflows are the only DAG engine. Add templates and node types. |
| Duplicate deployment paths | Deployments are the only rollout engine. Model serving is a service type. |
| Dataset versions become mutable by accident | Enforce immutable version rows and write new versions only. |
| Large data accidentally lands in Postgres | Store only metadata and object-storage refs. |
| Kubernetes leaks into business logic | Compute/deployment provider interfaces only. |
| Uploaded model code executes in control plane | Always run custom model code in isolated runtime/container. |
| Lineage becomes just a diagram | Store lineage as structured metadata first, render second. |
| Secrets split across systems | Reuse vault/secret groups/masked data-source secrets. |
| Approval/audit added too late | Add audit hooks as soon as model promotion/deployment ships. |

---

## 7. MVP Cut

The smallest coherent PLAN_8 MVP is:

1. P0 Model Registry foundation
2. P1 Dataset Registry + immutable versions
3. P2 Workflow-based processing + quality + lineage
4. P4 Experiments/Training minimal
5. P5 Model Registry extensions
6. P6 Real-time model deployment + monitoring

This gives the complete story:

```text
Model Registry
  -> Data Source
  -> Dataset v1
  -> Processing Workflow
  -> Dataset v2
  -> Training Run
  -> Model Version
  -> Approved Deployment
  -> Monitored Prediction API
```

P3 Feature Store, P7 Enterprise hardening and P8 CLI/SDK can follow without changing the product
architecture.
