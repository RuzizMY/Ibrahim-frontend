# CCC.md --- Compare Cloud Costs Integration for Ibrahim

## Purpose

Integrate Compare Cloud Costs (CCC) into Ibrahim as a multi-cloud
cost-intelligence and shift-left FinOps capability.

CCC should be treated as a pricing intelligence source, not as Ibrahim's
billing system. Ibrahim should combine CCC's forward-looking on-demand
pricing with infrastructure inventory, Terraform/OpenTofu, Kubernetes
state, observability/utilization data, and actual cloud billing where
available.

### Ibrahim should be able to answer

-   What will this infrastructure cost before deployment?
-   What does the current infrastructure approximately cost on
    alternative providers?
-   Which provider/SKU is cheaper for an equivalent workload?
-   Can this Terraform/OpenTofu deployment be made cheaper?
-   What is the cost impact of a proposed infrastructure change?
-   Which AI model/provider is cheaper for a specified token workload?
-   What are the cost and migration trade-offs between clouds?
-   Which recommendations are high-confidence versus approximate?

------------------------------------------------------------------------

## 1. CCC Capabilities

CCC exposes a versioned REST API:

`GET https://comparecloudcosts.com/api/v1/pricing`

Authentication:

`X-API-Key: <CCC_API_KEY>`

The documented dataset covers major cloud providers and specialized
vendors, including AWS, Azure, Google Cloud, DigitalOcean, Oracle,
Alibaba, Huawei, IBM, Cloudflare, CoreWeave, Lambda Labs, AI model
vendors, vector databases, and managed data platforms.

CCC also documents workload-level architecture estimation,
Terraform/OpenTofu analysis, and an MCP server.

Important boundary:

> CCC is primarily a shift-left/pre-deployment pricing intelligence
> system. It is not a replacement for AWS Cost Explorer/CUR, Azure Cost
> Management, GCP billing exports, or a production FinOps billing
> platform.

------------------------------------------------------------------------

## 2. Target Ibrahim Architecture

``` text
                         Ibrahim
                  Engineering Control Plane
                            |
          +-----------------+-----------------+
          |                 |                 |
          v                 v                 v
   Infrastructure     Terraform/OpenTofu   Kubernetes
      Inventory             Files           Inventory
          |                 |                 |
          +-----------------+-----------------+
                            |
                            v
                  Cost Intelligence Engine
                            |
                 +----------+----------+
                 |                     |
                 v                     v
           CCC Pricing API       Actual Billing
                 |                (optional)
                 +----------+----------+
                            |
                            v
                   Recommendation Engine
                            |
             +--------------+--------------+
             |              |              |
             v              v              v
          Dashboard       CI/CD         AI Agent
```

Create an internal abstraction called `Cost Intelligence`. Do not let
the rest of Ibrahim depend directly on CCC-specific API details.

Recommended adapter structure:

``` text
Cost Intelligence
├── CCCAdapter
├── AWSBillingAdapter
├── AzureBillingAdapter
├── GCPBillingAdapter
├── InfracostAdapter
└── CustomPricingAdapter
```

This allows CCC to be replaced or complemented later.

------------------------------------------------------------------------

## 3. Recommended Code Structure

``` text
services/
└── cost-intelligence/
    ├── ccc/
    │   ├── client.ts
    │   ├── types.ts
    │   ├── mapper.ts
    │   └── cache.ts
    ├── terraform/
    │   ├── parser.ts
    │   ├── resource-mapper.ts
    │   └── estimator.ts
    ├── kubernetes/
    │   ├── inventory.ts
    │   └── estimator.ts
    ├── billing/
    │   ├── aws.ts
    │   ├── azure.ts
    │   └── gcp.ts
    ├── recommendation/
    │   ├── optimizer.ts
    │   ├── confidence.ts
    │   └── rules.ts
    └── index.ts
```

------------------------------------------------------------------------

## 4. CCC Client

Create one backend-only client:

``` typescript
interface CCCClient {
  getPricing(params: PricingQuery): Promise<PricingRecord[]>;
}
```

Example:

``` typescript
const pricing = await ccc.getPricing({
  product: "compute",
  provider: ["aws", "azure", "digitalocean"],
  minVcpu: 2,
  maxVcpu: 4,
  minMemory: 8,
  maxMemory: 16,
  region: "Singapore",
});
```

Do not allow arbitrary parts of Ibrahim to construct CCC URLs.

### Authentication

Store the key only on the server:

``` text
CCC_API_KEY
```

Use an environment variable, AWS Secrets Manager, or Kubernetes Secret.

Never expose it to browser code, Git, Terraform source, ConfigMaps, or
API responses.

------------------------------------------------------------------------

## 5. Pricing Cache

Do not query CCC for every UI request.

Recommended flow:

``` text
CCC API
   |
   v
Ibrahim pricing cache
   |
   +--> PostgreSQL / Redis
   |
   v
Dashboard / Cost Engine
```

Suggested initial TTLs:

``` text
General pricing:       6–24 hours
Workload estimates:    1–6 hours
AI model pricing:      1–6 hours
```

Store freshness information:

``` json
{
  "provider": "aws",
  "sku": "t3.medium",
  "region": "ap-southeast-5",
  "price": 0.0416,
  "currency": "USD",
  "pricingModel": "on-demand",
  "source": "ccc",
  "retrievedAt": "2026-11-25T00:00:00Z"
}
```

If CCC is unavailable, use cached data and mark the result as stale
rather than pretending it is current.

------------------------------------------------------------------------

## 6. Feature: Terraform/OpenTofu Cost Analysis

This should be one of the first integrations.

Input:

``` text
main.tf
variables.tf
terraform.tfvars
```

Example:

``` hcl
resource "aws_instance" "api" {
  instance_type = "t3.medium"
}

resource "aws_db_instance" "postgres" {
  instance_class = "db.t4g.medium"
}
```

Flow:

``` text
Terraform/OpenTofu
        |
        v
Resource extraction
        |
        v
Resource normalization
        |
        v
CCC pricing lookup
        |
        v
Monthly estimate
```

Internal normalized model:

``` typescript
interface InfrastructureResource {
  provider: string;
  category: string;
  resourceType: string;
  sku?: string;
  region?: string;
  cpu?: number;
  memoryGb?: number;
  quantity?: number;
  attributes?: Record<string, unknown>;
}
```

Example:

``` json
{
  "provider": "aws",
  "category": "compute",
  "resourceType": "virtual_machine",
  "sku": "t3.medium",
  "region": "ap-southeast-5",
  "cpu": 2,
  "memoryGb": 4,
  "quantity": 2
}
```

------------------------------------------------------------------------

## 7. Feature: Multi-Cloud Alternative

For every normalized resource, search for comparable candidates.

Example:

``` text
Current:
AWS t3.medium

Candidates:
DigitalOcean
Azure
GCP
Oracle
Alibaba
```

Do not choose purely by price.

Rank candidates using:

1.  Price
2.  Region availability
3.  CPU
4.  Memory
5.  Architecture
6.  GPU compatibility
7.  Storage
8.  Network characteristics
9.  Managed-service availability
10. Match confidence

Example:

``` text
AWS t3.medium
$XX/month
Confidence: High

DigitalOcean equivalent
$YY/month
Confidence: Medium

Azure equivalent
$ZZ/month
Confidence: High
```

------------------------------------------------------------------------

## 8. Feature: Workload-Level Costing

For complete architectures, estimate the entire workload rather than
isolated SKUs.

Example:

``` text
3-tier application
├── Frontend
├── API
├── PostgreSQL
├── Redis
├── Load Balancer
└── Object Storage
```

Calculate:

``` text
Compute
Database
Cache
Load Balancer
Storage
Network
```

Example output:

``` text
AWS       $420/month
Azure     $455/month
GCP       $438/month
DigitalOcean $275/month
```

Every result must explain differences and caveats.

------------------------------------------------------------------------

## 9. Feature: Terraform Cost Diff

Integrate cost analysis into pull requests.

Example:

``` diff
- t3.small
+ t3.large
```

Ibrahim calculates:

``` text
Before: $120/month
After:  $230/month

Increase:
+$110/month
+$1,320/year
```

PR comment:

``` text
Infrastructure Cost Impact

Monthly change: +$110
Annual change:  +$1,320

Top driver:
2 × AWS t3.large

Cheaper candidate:
DigitalOcean equivalent

Confidence:
Medium
```

This is a high-value Ibrahim feature because the recommendation happens
before infrastructure is provisioned.

------------------------------------------------------------------------

## 10. Feature: Kubernetes Cost Intelligence

Ibrahim already has Kubernetes observability/inventory capabilities.

Use:

``` text
Node count
CPU capacity
Memory capacity
CPU requests
Memory requests
GPU requests
Architecture
Utilization
```

Example:

``` text
Cluster capacity:
24 vCPU
96 GB RAM

Requested:
8 vCPU
24 GB RAM
```

Potential recommendation:

``` text
3 nodes -> 2 nodes

Estimated saving:
$XX/month
```

Do not automatically resize infrastructure. Generate an evidence-backed
recommendation first.

------------------------------------------------------------------------

## 11. Feature: AI Model Cost Intelligence

Use CCC model pricing for Ibrahim's AI workloads.

Input:

``` text
10M input tokens
2M output tokens
```

Compare supported providers/models.

Consider:

``` text
Input cost
Output cost
Cached token cost
Context window
Latency
Reasoning capability
Multimodal capability
Tool/function calling
```

Never recommend a model solely because it is cheapest.

------------------------------------------------------------------------

## 12. Feature: Ibrahim AI Agent Tools

Expose normalized tools:

``` text
cloud_cost_compare
cloud_workload_estimate
terraform_cost_estimate
terraform_cost_diff
kubernetes_cost_estimate
cloud_migration_compare
ai_model_cost_compare
cloud_cost_optimize
```

Example:

``` json
{
  "provider": ["aws", "azure", "gcp"],
  "category": "compute",
  "region": "Singapore",
  "cpu": 4,
  "memoryGb": 16,
  "quantity": 2
}
```

The AI agent should receive normalized results rather than raw CCC
implementation details.

------------------------------------------------------------------------

## 13. Optimization Engine

Do not make the raw CCC response the final recommendation.

Combine:

``` text
CCC pricing
+
Ibrahim infrastructure inventory
+
Ibrahim utilization telemetry
+
Application requirements
+
Actual billing
```

Then:

``` text
Optimization Engine
        |
        +--> Cost saving
        +--> Capacity optimization
        +--> Provider migration
        +--> Architecture optimization
```

Example:

``` text
Current:
4 × t3.medium

Observed:
CPU 18%
Memory 31%

Candidate:
2 × larger instances

Estimated saving:
27%

Confidence:
Medium
```

------------------------------------------------------------------------

## 14. Confidence Model

Every recommendation needs a confidence level.

``` text
HIGH
Exact SKU/provider/region match.

MEDIUM
Similar CPU/memory/service characteristics.

LOW
Approximate architecture or missing pricing dimensions.
```

Example:

``` json
{
  "recommendation": "DigitalOcean",
  "estimatedSavingsPercent": 34,
  "confidence": "medium",
  "reasons": [
    "Lower compute list price",
    "Similar vCPU and memory",
    "Same target geography"
  ],
  "caveats": [
    "Network pricing differs",
    "HA database topology is not identical"
  ]
}
```

Never represent an approximate cross-cloud mapping as an exact
equivalent.

------------------------------------------------------------------------

## 15. Region Matching

Region is a first-class constraint.

For Malaysian workloads, prefer:

``` text
Malaysia
    |
    +--> AWS Malaysia
    +--> Azure Malaysia
    +--> Google Cloud Malaysia
```

If a provider has no equivalent region:

``` text
Malaysia
   |
   v
Singapore
   |
   v
Other nearby region
```

The UI must explicitly indicate that the region changed.

Do not compare a Malaysian workload to a distant region and call the
prices directly equivalent.

------------------------------------------------------------------------

## 16. Currency

Keep CCC pricing normalized in USD internally.

Convert separately:

``` text
CCC
 |
 v
USD
 |
 v
Ibrahim FX service
 |
 +--> MYR
 +--> SGD
```

Do not put FX logic into the CCC adapter.

------------------------------------------------------------------------

## 17. Actual Billing Integration

Eventually combine CCC with real billing:

``` text
CCC
= forward-looking list-price intelligence

AWS CUR / Cost Explorer
= actual historical spend

Ibrahim telemetry
= actual utilization
```

Combined result:

``` text
Predicted:
RM 1,800/month

Actual:
RM 2,050/month

Observed utilization:
CPU 22%

Alternative architecture:
RM 1,350/month
```

This transforms Ibrahim from a price comparison tool into a real
engineering cost-control plane.

------------------------------------------------------------------------

## 18. Scenario Modeling

Allow users to create scenarios.

Example:

``` text
Scenario:
"Move Ibrahim production to DigitalOcean"
```

Current:

``` text
AWS
$850/month
```

Target:

``` text
DigitalOcean
$540/month
```

Show:

``` text
Savings:
$310/month
$3,720/year

Migration complexity:
Medium

Required changes:
- Kubernetes cluster
- Load balancer
- Object storage
- Database
- IAM
```

Cost savings must always be shown together with migration impact.

------------------------------------------------------------------------

## 19. Migration Score

Use a multi-factor score rather than cost alone:

``` text
Cost
Compatibility
Region
Performance
Reliability
Security
Migration Complexity
```

Example:

``` text
AWS -> DigitalOcean

Cost:             9/10
Compatibility:    7/10
Region:           9/10
Performance:      8/10
Reliability:      6/10
Security:         7/10
Migration effort: 6/10

Overall:          7.4/10
```

------------------------------------------------------------------------

## 20. CI/CD Architecture

Recommended flow:

``` text
Developer
    |
    v
Git push
    |
    v
Ibrahim
    |
    v
Terraform/OpenTofu analysis
    |
    v
CCC pricing
    |
    v
Cost diff
    |
    v
GitHub PR comment
```

Example:

``` text
Ibrahim Infrastructure Cost Review

Monthly cost:
$340 -> $472

Change:
+$132/month
+$1,584/year

Top cost drivers:
1. RDS upgrade
2. Additional worker node
3. Load balancer

Cheaper candidate:
DigitalOcean

Confidence:
Medium

This is an on-demand list-price estimate.
```

------------------------------------------------------------------------

## 21. MCP Integration

CCC documents an MCP server with capabilities including:

``` text
compare_cloud_pricing
search_ai_models
estimate_workload_architecture
lookup_datacenter_compliance
```

Use MCP and REST for different purposes.

### REST API

Best for:

-   deterministic backend logic
-   caching
-   persistence
-   scheduled analysis
-   CI/CD
-   dashboards

Architecture:

``` text
Ibrahim backend
      |
      v
CCC REST API
```

### MCP

Best for:

-   interactive AI-agent queries
-   conversational architecture analysis
-   developer assistants

Architecture:

``` text
Ibrahim Agent
      |
      v
MCP
      |
      v
CCC
```

Recommended implementation:

``` text
Deterministic Cost Engine
        |
        +--> CCC REST API

Ibrahim AI Agent
        |
        +--> Ibrahim normalized cost tools
                    |
                    +--> CCC REST API/MCP
```

Do not make the deterministic cost engine dependent on LLM reasoning.

------------------------------------------------------------------------

## 22. Security

Never allow a cost recommendation to automatically execute:

``` text
terraform apply
```

without explicit authorization.

Safe flow:

``` text
Analyze
   |
   v
Recommend
   |
   v
Generate change
   |
   v
Human approval
   |
   v
Terraform plan
   |
   v
Human approval
   |
   v
Apply
```

Cost optimization should be advisory by default.

------------------------------------------------------------------------

## 23. Rate Limits and Failure Handling

Implement:

``` text
Timeout
Retry with exponential backoff
Circuit breaker
Cache fallback
Rate-limit handling
```

If CCC is unavailable:

``` text
Ibrahim
   |
   v
Cached pricing
   |
   v
Last known estimate
```

Return freshness:

``` json
{
  "pricingFreshness": "stale"
}
```

Never silently present stale data as current.

------------------------------------------------------------------------

## 24. Observability

Instrument the CCC integration itself.

Recommended metrics:

``` text
ccc_api_requests_total
ccc_api_errors_total
ccc_api_latency_ms
ccc_api_rate_limit_remaining
ccc_cache_hit_total
ccc_cache_miss_total
ccc_pricing_age_seconds
cost_analysis_duration_ms
cost_recommendations_total
```

Logs should include:

``` text
organization_id
project_id
provider
region
query_type
ccc_status
latency
cache_hit
```

Never log the CCC API key or cloud credentials.

------------------------------------------------------------------------

## 25. Dashboard

Add:

``` text
Cost Intelligence
```

Recommended pages:

``` text
Overview
├── Estimated monthly cost
├── Actual monthly cost
├── Potential savings
├── Expensive resources
└── Optimization opportunities

Infrastructure
├── Compute
├── Kubernetes
├── Database
├── Storage
└── Network

Compare Clouds
├── AWS
├── Azure
├── GCP
├── DigitalOcean
└── Other providers

Terraform
├── Cost estimate
├── Cost diff
└── Optimization

AI Costs
├── Model pricing
├── Token usage
└── Model alternatives

Scenarios
├── Migration
├── Scaling
└── Architecture changes
```

------------------------------------------------------------------------

## 26. Example End-to-End User Request

User:

> Can I reduce the cost of my production cluster?

Ibrahim should:

1.  Read Kubernetes inventory.
2.  Read node types.
3.  Read CPU/memory allocation.
4.  Read utilization metrics.
5.  Query CCC.
6.  Generate alternative configurations.
7.  Calculate estimated monthly costs.
8.  Rank recommendations.
9.  Explain trade-offs.
10. Provide a safe change proposal.

Example:

``` text
Current estimated cost:
$620/month

Recommendation:
Reduce workers from 5 -> 4

Estimated:
$496/month

Savings:
$124/month
$1,488/year

Confidence:
High

Evidence:
Average CPU utilization: 31%
Average memory utilization: 38%

Alternative:
DigitalOcean Kubernetes may reduce
estimated infrastructure cost further,
but migration complexity is Medium.
```

------------------------------------------------------------------------

## 27. Data Model

Recommended tables:

``` text
cost_provider
cost_pricing_snapshot
cost_resource_mapping
cost_workload
cost_workload_resource
cost_estimate
cost_recommendation
cost_actual
cost_scenario
```

Example:

``` text
cost_estimate

id
organization_id
project_id
provider
region
currency
monthly_cost
annual_cost
source
confidence
created_at
expires_at
```

------------------------------------------------------------------------

## 28. Implementation Phases

### Phase 1 --- CCC Adapter

Implement:

``` text
CCC API client
API key management
Caching
Pricing normalization
```

Deliver:

``` text
GET /cost/pricing
```

### Phase 2 --- Terraform/OpenTofu

Implement:

``` text
Terraform parser
AWS resource extraction
SKU mapping
CCC pricing lookup
Monthly estimate
```

Deliver:

``` text
terraform cost estimate
```

### Phase 3 --- Multi-Cloud

Add:

``` text
AWS
Azure
GCP
DigitalOcean
Oracle
Alibaba
```

Deliver:

``` text
Current architecture vs alternative providers
```

### Phase 4 --- Kubernetes

Combine Kubernetes inventory and utilization.

Deliver:

``` text
Current cluster cost
Node optimization
Capacity recommendations
```

### Phase 5 --- CI/CD

Implement:

``` text
GitHub PR
    |
    v
Terraform diff
    |
    v
CCC
    |
    v
Cost diff
    |
    v
PR comment
```

### Phase 6 --- AI Agent

Expose:

``` text
cloud_cost_compare
cloud_workload_estimate
terraform_cost_estimate
terraform_cost_diff
kubernetes_cost_estimate
cloud_migration_compare
ai_model_cost_compare
cloud_cost_optimize
```

### Phase 7 --- Actual Billing

Add:

``` text
AWS CUR
AWS Cost Explorer
Azure Cost Management
GCP Billing Export
```

Then combine:

``` text
Actual
+
Observed
+
Predicted
+
Alternative
```

------------------------------------------------------------------------

## 29. Product Positioning

Do not position Ibrahim as another cloud-price comparison website.

CCC already solves:

> "What does infrastructure cost?"

Ibrahim should solve:

> "What does YOUR infrastructure cost, why does it cost that much, what
> can you change, and what happens if you change it?"

This is the important product boundary.

Ibrahim's advantage comes from combining:

``` text
Observability
+
Infrastructure inventory
+
Terraform/OpenTofu
+
Kubernetes
+
Security
+
CCC pricing
+
Actual billing
+
AI reasoning
```

------------------------------------------------------------------------

## 30. Final Target Architecture

``` text
                         IBRAHIM
              Engineering Control Plane
                         |
       +-----------------+-----------------+
       |                 |                 |
       v                 v                 v
 Observability      Infrastructure       Security
       |                 |
       |        +--------+--------+
       |        v        v        v
       |    Terraform   K8s     Cloud
       |                        Inventory
       |        +--------+--------+
       |                 |
       |                 v
       |          COST INTELLIGENCE
       |                 |
       |       +---------+---------+
       |       v                   v
       |      CCC              Actual Billing
       |       |                   |
       |       +---------+---------+
       |                 |
       |                 v
       |        Optimization Engine
       |                 |
       |       +---------+---------+
       |       v         v         v
       |     Cost     Migration   AI Model
       |     Diff     Analysis    Cost
       |       |         |         |
       +-------+---------+---------+
                       |
                       v
                Ibrahim AI Agent
                       |
             +---------+---------+
             v         v         v
          Explain   Recommend   Generate
                    Change        IaC
```

------------------------------------------------------------------------

## 31. First Implementation Recommendation

Do not implement the entire FinOps platform initially.

Build this first:

``` text
CCC API
   |
   v
Terraform/OpenTofu parser
   |
   v
AWS resource mapping
   |
   v
Monthly cost estimate
   |
   v
AWS vs DigitalOcean/Azure/GCP comparison
   |
   v
Ibrahim dashboard
```

Then add Kubernetes, actual billing, optimization, migration, and
AI-agent functionality incrementally.

------------------------------------------------------------------------

## 32. References

-   CCC documentation: https://comparecloudcosts.com/docs
-   CCC public API: `GET /api/v1/pricing`
-   Authentication: `X-API-Key`
-   CCC MCP capabilities: pricing comparison, AI model search, workload
    architecture estimation, and datacenter/compliance lookup

Always verify the live CCC API schema, quota, filters, supported
providers, and pricing freshness before treating any field or endpoint
as a permanent production contract.
