# Build Requirement: Enterprise Analytics & Dashboard Studio

## 1. Objective

Build a production-grade **Analytics & Dashboard Studio** inside the existing SaaS platform.

The feature should allow users to:

1. Connect multiple data sources.
2. Discover and manage datasets.
3. Create reusable metrics and dimensions.
4. Build interactive dashboards using a drag-and-drop visual editor.
5. Create charts, tables, KPIs, filters, maps, and other visualizations.
6. Combine multiple datasets into dashboards.
7. Apply filtering, grouping, aggregation, sorting, calculated fields, and date comparisons.
8. Save and publish dashboards.
9. Share dashboards with other users or organizations.
10. Embed dashboards into external applications.
11. Schedule reports.
12. Export dashboards and reports.
13. Use AI to generate dashboards and insights.
14. Support multi-tenancy, RBAC, auditing, and enterprise security.

The final product should feel like a combination of:

* Looker Studio
* Metabase
* Power BI
* Grafana
* A modern AI-native analytics platform

Do NOT simply build a static chart page. Build a reusable analytics platform with a proper data/query/semantic architecture.

---

# 2. Core Architecture

Implement the following architecture:

```text
                    DATA SOURCES
                         |
        +----------------+----------------+
        |                |                |
        v                v                v
     DATABASE           FILES            APIs
 PostgreSQL/MySQL     CSV/Excel        REST/GraphQL
 SQL Server           Parquet          SaaS APIs
 MongoDB              JSON
 OpenSearch
        |
        v
                 DATA CONNECTOR LAYER
                         |
                         v
                    DATASET LAYER
                         |
                         v
                    QUERY ENGINE
                         |
                         v
                   SEMANTIC LAYER
                         |
                         v
                  ANALYTICS ENGINE
                         |
              +----------+----------+
              |                     |
              v                     v
       VISUALIZATION ENGINE     AI ENGINE
              |
              v
          DASHBOARD STUDIO
              |
       +------+------+------+
       |      |      |      |
       v      v      v      v
    Sharing  Embed  Export  Alerts
```

Design every layer as an independent module.

---

# 3. Multi-Tenant Architecture

The entire feature must be multi-tenant.

Every resource must belong to an organization/tenant.

Resources include:

```text
Organization
Workspace
DataSource
Dataset
Metric
Dimension
Dashboard
DashboardPage
DashboardComponent
Report
Alert
Schedule
Query
SemanticModel
```

Every API must enforce tenant isolation.

Never allow one tenant to access another tenant's:

* data
* dashboards
* queries
* credentials
* datasets
* reports
* configuration

Use the existing authentication and authorization system.

Support:

```text
OWNER
ADMIN
ANALYST
EDITOR
VIEWER
```

Use RBAC for:

* creating dashboards
* editing dashboards
* connecting data sources
* viewing sensitive datasets
* sharing dashboards
* exporting data
* managing schedules

---

# 4. Data Source Management

Create a Data Sources module.

Users should be able to create connections to:

### Relational databases

```text
PostgreSQL
MySQL
MariaDB
SQL Server
Oracle
```

### Analytics databases

```text
ClickHouse
Trino
DuckDB
```

### NoSQL

```text
MongoDB
OpenSearch
Elasticsearch
```

### Files

```text
CSV
Excel
JSON
Parquet
```

Storage:

```text
S3
Cloudflare R2
MinIO
```

### APIs

Support generic:

```text
REST API
GraphQL API
```

Create a connector abstraction:

```text
DataConnector
 ├── PostgreSQLConnector
 ├── MySQLConnector
 ├── MongoConnector
 ├── OpenSearchConnector
 ├── ClickHouseConnector
 ├── S3Connector
 ├── RESTConnector
 └── ...
```

Each connector should expose:

```text
testConnection()
listSchemas()
listTables()
getColumns()
previewData()
executeQuery()
getMetadata()
```

Never expose database passwords/secrets to the frontend.

Store credentials securely and encrypted.

---

# 5. Dataset Management

Users should be able to create datasets from:

```text
Table
View
SQL Query
File
API
Saved Query
Joined Dataset
```

Dataset metadata:

```text
id
name
description
source
schema
columns
dataTypes
owner
visibility
createdAt
updatedAt
```

For every column store:

```text
name
dataType
nullable
description
semanticType
isDimension
isMetric
isSensitive
defaultAggregation
```

Semantic types:

```text
TEXT
NUMBER
CURRENCY
PERCENTAGE
DATE
DATETIME
BOOLEAN
GEO
EMAIL
PHONE
ID
```

---

# 6. Semantic Layer

Build a reusable semantic layer.

This is one of the most important parts of the system.

Users should be able to define:

## Dimensions

Examples:

```text
Customer
Product
Branch
Country
Order Status
Created Date
Salesperson
```

## Metrics

Examples:

```text
Revenue
Orders
Profit
Average Order Value
Refund Rate
Customer Count
```

Metrics must support:

```text
SUM
COUNT
COUNT_DISTINCT
AVG
MIN
MAX
MEDIAN
PERCENTILE
```

Allow calculated metrics:

```text
Profit Margin =
Profit / Revenue * 100
```

Allow calculated dimensions:

```text
Customer Segment =
CASE
  WHEN revenue > 10000 THEN 'Enterprise'
  WHEN revenue > 5000 THEN 'Premium'
  ELSE 'Standard'
END
```

Metrics should be reusable across dashboards.

---

# 7. Query Engine

Create an abstraction layer between dashboards and databases.

Dashboard components must NOT directly generate database-specific SQL.

Instead:

```text
Dashboard Configuration
        |
        v
Analytics Query Model
        |
        v
Query Planner
        |
        v
Dialect Adapter
        |
        v
Database
```

Example internal query model:

```json
{
  "dataset": "sales",
  "dimensions": ["month", "branch"],
  "metrics": ["revenue", "orders"],
  "filters": [
    {
      "field": "status",
      "operator": "equals",
      "value": "COMPLETED"
    }
  ],
  "groupBy": ["month", "branch"],
  "orderBy": [
    {
      "field": "revenue",
      "direction": "desc"
    }
  ],
  "limit": 100
}
```

The query engine translates this into the correct SQL/query language.

Support:

```text
filtering
grouping
aggregation
sorting
pagination
joins
date ranges
relative dates
calculated fields
drill-down
```

---

# 8. Query Optimization

Implement:

```text
Query Cache
Result Cache
Metadata Cache
Connection Pooling
Query Timeout
Query Cancellation
Pagination
Limit Protection
```

Use Redis where appropriate.

Prevent expensive queries from taking down the database.

Every query should have:

```text
timeout
maxRows
maxExecutionTime
tenantId
userId
```

Track query execution:

```text
queryId
dashboardId
userId
executionTime
rowsReturned
source
status
error
```

---

# 9. Dashboard Builder

Create a visual drag-and-drop dashboard editor.

The editor should have:

```text
---------------------------------------------------
Toolbar
---------------------------------------------------
Data | Charts | Filters | Text | Images | Layout
---------------------------------------------------

Sidebar              Canvas              Properties

Components            Dashboard          Configuration

KPI                    +------------+     Data
Bar Chart              |            |     Dataset
Line Chart             |   Revenue  |     Dimension
Pie Chart              |            |     Metric
Table                  +------------+     Filter
Pivot
Map
Text
Image
Filter
Date Picker
---------------------------------------------------
```

Use a responsive grid layout.

Each dashboard component should have:

```text
id
type
position
size
dataset
query
configuration
style
interactions
visibility
```

Support:

```text
drag
drop
resize
duplicate
delete
copy
paste
undo
redo
lock
group
align
snap-to-grid
```

---

# 10. Visualization Components

Implement at minimum:

### KPI

```text
Revenue
RM 1,240,000
+12.4%
```

Support:

```text
primary value
comparison value
percentage change
target
sparkline
```

### Charts

Implement:

```text
Bar
Stacked Bar
Line
Area
Stacked Area
Pie
Donut
Scatter
Combo
Funnel
Gauge
Radar
Heatmap
```

### Data

```text
Table
Pivot Table
Leaderboard
```

### Other

```text
Text
Image
Divider
Shape
Iframe
```

### Geographic

Eventually support:

```text
Country Map
Malaysia State Map
Bubble Map
Geo Heatmap
```

Use a professional visualization library such as Apache ECharts or another suitable chart engine.

Create a common visualization abstraction so additional chart types can be added later.

---

# 11. Chart Configuration

Every chart should support:

```text
Dataset
Dimensions
Metrics
Filters
Sort
Limit
Date Range
Comparison Period
Aggregation
Formatting
Legend
Axis
Labels
Tooltip
Colors
Grid
Title
Subtitle
```

Example:

```text
Chart:

Dataset:
Sales

Dimension:
Month

Metric:
Revenue

Filter:
Status = Completed

Date:
Last 12 months

Comparison:
Previous year
```

---

# 12. Dashboard Filters

Create reusable dashboard filters.

Types:

```text
Dropdown
Multi-select
Checkbox
Radio
Search
Date Range
Number Range
Slider
```

Example:

```text
Branch: [All]
Product: [All]
Status: [Completed]
Date: [Jan 2026 - Aug 2026]
```

Filters must be able to control:

```text
one component
multiple components
entire dashboard
entire page
```

---

# 13. Cross Filtering

Allow users to click a chart and filter other charts.

Example:

User clicks:

```text
Kuala Lumpur
```

All other components automatically filter:

```text
Branch = Kuala Lumpur
```

Support:

```text
chart → chart
chart → table
chart → KPI
map → chart
```

---

# 14. Dashboard Pages

A dashboard can contain multiple pages.

Example:

```text
Sales Dashboard

Overview
Sales
Products
Customers
Branches
Profitability
```

Users can:

```text
create page
rename page
duplicate page
delete page
reorder pages
```

---

# 15. Drill Down

Support hierarchical drill-down.

Example:

```text
Year
 ↓
Quarter
 ↓
Month
 ↓
Day
```

Or:

```text
Country
 ↓
State
 ↓
City
 ↓
Branch
```

Clicking a value should allow users to drill into the next level.

---

# 16. Dashboard Interactions

Support:

```text
click actions
filter actions
drill-down
navigate to page
navigate to dashboard
open URL
open record
```

Example:

Click customer:

```text
Customer Dashboard
```

---

# 17. Dashboard Sharing

Support:

```text
Private
Organization
Specific Users
Public Link
```

Permissions:

```text
View
Edit
Admin
```

Allow dashboard links such as:

```text
/dashboard/{dashboardId}
```

For public dashboards, generate secure tokens.

Never expose private data through predictable IDs.

---

# 18. Embedded Analytics

Build an embedding system.

Customers should be able to embed dashboards inside their own applications.

Support:

```text
iframe
JavaScript SDK
signed embed URL
```

Example:

```html
<analytics-dashboard
    dashboard-id="sales-overview"
    token="SIGNED_TOKEN">
</analytics-dashboard>
```

Support:

```text
white-label
custom logo
custom theme
hide toolbar
hide filters
```

---

# 19. Export

Support:

```text
PDF
PNG
CSV
Excel
JSON
```

Export:

```text
single chart
single table
dashboard
dashboard page
```

---

# 20. Scheduled Reports

Users can schedule dashboards/reports.

Example:

```text
Every Monday 8:00 AM
```

Send:

```text
Email
```

Attachment:

```text
PDF
Excel
CSV
```

Allow:

```text
daily
weekly
monthly
custom cron
```

---

# 21. Alerts

Users can configure alerts.

Example:

```text
IF revenue < RM100,000
THEN send alert
```

Or:

```text
IF error rate > 5%
THEN notify DevOps
```

Support:

```text
threshold
percentage change
anomaly
missing data
query failure
```

Notification channels:

```text
Email
Webhook
Slack
Microsoft Teams
```

Design notification providers as plugins.

---

# 22. AI Dashboard Builder

Add an AI assistant.

User can type:

> Create a sales dashboard showing monthly revenue, orders, top 10 products and revenue by branch.

AI should:

1. Understand the request.
2. Inspect available datasets.
3. Identify relevant metrics/dimensions.
4. Generate queries.
5. Create dashboard components.
6. Arrange components.
7. Explain the dashboard.
8. Allow the user to modify it conversationally.

Example:

```text
User:

Show me revenue by branch for this year.

AI:

I found the Sales dataset.

Creating:
- Revenue KPI
- Revenue by Branch
- Monthly Revenue Trend
- Branch filter
- Date filter
```

Then generate the dashboard configuration.

Do NOT allow the AI to execute unrestricted SQL.

All AI-generated queries must go through the same query validation and permission layer.

---

# 23. AI Insights

Add an "Insights" capability.

For example:

```text
Revenue increased 14.2% compared with last month.

The largest contributor was Branch KL-03.

Product Category A generated 38% of total revenue.

There was an unusual 21% drop in orders on 18 August.
```

Insights must be generated from actual query results.

Never fabricate metrics.

Clearly distinguish:

```text
Observed
Calculated
Estimated
AI interpretation
```

---

# 24. Dashboard Templates

Provide templates:

```text
Sales Dashboard
Marketing Dashboard
Finance Dashboard
HR Dashboard
Inventory Dashboard
Customer Support Dashboard
DevOps Dashboard
ML Model Monitoring Dashboard
SaaS Business Dashboard
```

Users can create dashboards from templates.

---

# 25. Versioning

Dashboard configuration must be versioned.

Support:

```text
draft
published
archived
```

Allow:

```text
version history
restore
duplicate
compare
```

---

# 26. Audit Logging

Track:

```text
dashboard created
dashboard edited
dashboard published
dashboard deleted
dataset created
data source created
query executed
report exported
dashboard shared
permissions changed
```

Store:

```text
user
tenant
action
resource
timestamp
IP
metadata
```

---

# 27. Security

Implement:

```text
RBAC
Tenant isolation
Row-level security
Column-level security
Encrypted credentials
Secret masking
Query validation
SQL injection protection
Rate limiting
Audit logging
Data export permissions
```

Support row-level security such as:

```text
User A:
branch_id IN (1,2)

User B:
branch_id IN (3,4)
```

The dashboard should automatically apply the user's security context.

---

# 28. Performance

The system must be designed for large datasets.

Implement:

```text
server-side aggregation
query caching
result caching
pagination
lazy loading
incremental dashboard loading
parallel query execution
connection pooling
query timeout
query cancellation
```

Avoid loading entire datasets into the browser.

Charts should receive only the data required for visualization.

---

# 29. Backend Services

Create logical modules:

```text
analytics-service
connector-service
query-service
semantic-service
dashboard-service
report-service
alert-service
ai-analytics-service
```

They may initially exist inside one backend application, but maintain clear module boundaries so they can later become microservices.

---

# 30. Suggested Technology

Use the existing platform stack where possible.

Frontend:

```text
Next.js
React
TypeScript
Material UI
React Grid Layout
Apache ECharts
```

Backend:

```text
Node.js
Fastify
TypeScript
Zod
```

Database:

```text
PostgreSQL
```

Cache:

```text
Redis
```

Object Storage:

```text
S3
Cloudflare R2
MinIO
```

Analytics:

```text
DuckDB
ClickHouse
Trino
```

Use the appropriate engine depending on the data source and query requirements.

Do not introduce all analytics engines immediately.

Start with:

```text
PostgreSQL/MySQL
+
DuckDB
+
Redis
```

Then design adapters for ClickHouse/Trino later.

---

# 31. Frontend Project Structure

Use a modular architecture similar to:

```text
src/
  modules/
    analytics/
      dashboards/
      dashboard-editor/
      charts/
      filters/
      datasets/
      data-sources/
      semantic-model/
      reports/
      alerts/
      embedding/
      ai/
```

Dashboard components should be plugin-like.

Example:

```text
VisualizationRegistry

register("kpi", KPIComponent)
register("bar", BarChart)
register("line", LineChart)
register("pie", PieChart)
register("table", DataTable)
```

This allows new visualization types to be added without modifying the dashboard core.

---

# 32. Dashboard JSON Model

Create a versioned dashboard schema.

Example:

```json
{
  "version": 1,
  "dashboard": {
    "name": "Sales Overview",
    "pages": [
      {
        "id": "overview",
        "components": [
          {
            "id": "revenue-kpi",
            "type": "kpi",
            "dataset": "sales",
            "query": {
              "metrics": ["revenue"]
            },
            "position": {
              "x": 0,
              "y": 0,
              "w": 3,
              "h": 2
            }
          }
        ]
      }
    ]
  }
}
```

The dashboard should be completely reconstructable from this configuration.

---

# 33. API Requirements

Create REST APIs such as:

```text
GET    /api/analytics/datasources
POST   /api/analytics/datasources
POST   /api/analytics/datasources/test

GET    /api/analytics/datasets
POST   /api/analytics/datasets
GET    /api/analytics/datasets/:id

POST   /api/analytics/query
POST   /api/analytics/query/preview

GET    /api/analytics/metrics
POST   /api/analytics/metrics

GET    /api/analytics/dashboards
POST   /api/analytics/dashboards
GET    /api/analytics/dashboards/:id
PUT    /api/analytics/dashboards/:id
DELETE /api/analytics/dashboards/:id

POST   /api/analytics/dashboards/:id/publish
POST   /api/analytics/dashboards/:id/share

GET    /api/analytics/reports
POST   /api/analytics/reports

GET    /api/analytics/alerts
POST   /api/analytics/alerts

POST   /api/analytics/ai/generate-dashboard
POST   /api/analytics/ai/insights
```

Follow the existing API conventions in the project instead of blindly copying these routes.

---

# 34. UX Requirements

The UX should be:

```text
Fast
Clean
Enterprise-grade
Responsive
Minimal
Intuitive
```

A non-technical user should be able to create:

```text
Revenue by Month
```

without writing SQL.

Advanced users should still have:

```text
SQL Editor
```

with query preview and validation.

Provide two modes:

```text
Simple Mode
Advanced Mode
```

---

# 35. Development Phases

Do NOT attempt to build everything at once.

### Phase 1 — Foundation

Build:

```text
Data sources
Datasets
Query engine
Dashboard CRUD
Dashboard JSON schema
Basic RBAC
```

### Phase 2 — Dashboard Studio

Build:

```text
Drag/drop editor
Grid layout
KPI
Bar
Line
Pie
Table
Filters
Date picker
```

### Phase 3 — Semantic Layer

Build:

```text
Dimensions
Metrics
Calculated fields
Joins
Reusable metrics
```

### Phase 4 — Enterprise Analytics

Build:

```text
Drill-down
Cross-filtering
Pivot tables
Maps
Dashboard sharing
Embedding
Export
```

### Phase 5 — Automation

Build:

```text
Scheduled reports
Alerts
Webhooks
Email notifications
```

### Phase 6 — AI

Build:

```text
AI dashboard generation
Natural language queries
AI insights
Anomaly detection
Dashboard recommendations
```

---

# 36. Acceptance Criteria

The feature is considered successful when a user can:

1. Connect PostgreSQL.
2. Discover tables.
3. Select a table as a dataset.
4. Preview the dataset.
5. Create metrics and dimensions.
6. Create a new dashboard.
7. Drag a chart onto the dashboard.
8. Select dataset.
9. Select dimension.
10. Select metric.
11. Execute the query.
12. Render the visualization.
13. Add dashboard filters.
14. Add multiple charts.
15. Resize and reposition charts.
16. Save the dashboard.
17. Publish the dashboard.
18. Share it with another user.
19. Export it to PDF.
20. Create a scheduled report.
21. Configure an alert.
22. Ask AI to create a dashboard from natural language.

The system must remain secure and tenant-isolated throughout all operations.

---

# 37. Important Engineering Principles

Do not build this as a collection of hardcoded chart pages.

Build a **metadata-driven analytics platform**.

The key abstraction should be:

```text
Data
 ↓
Dataset
 ↓
Semantic Model
 ↓
Query
 ↓
Visualization
 ↓
Dashboard
 ↓
Report / Embed / Alert
```

A dashboard should contain configuration, not hardcoded business logic.

Charts should consume a generic query result.

Datasets should be independent from dashboards.

Metrics should be reusable across dashboards.

Data connectors should be pluggable.

Visualization components should be pluggable.

The architecture must allow new:

```text
data sources
analytics engines
chart types
AI providers
notification providers
```

without redesigning the core system.

Build the feature incrementally, keep the implementation production-ready, write migrations, APIs, types, validation, authorization, tests, and documentation, and ensure existing SaaS functionality is not broken.
