# Compare Cloud Costs (CCC): API & MCP Integration Guide

> Compiled from `https://comparecloudcosts.com/docs` (last updated Nov 24, 2026), `/llms.txt`, and live probes of the API endpoints on **Nov 25, 2026**.
> CCC is an independent pricing service that normalizes on-demand cloud and AI pricing. It covers **20,300+ SKUs** across **31 providers**.

---

## 1. Endpoint discovery results

| Path | HTTP status | Content-Type | Notes |
|---|---|---|---|
| `/api/v1/pricing` | **401** | `application/json` | Live. Every request needs an `X-API-Key` header. |
| `/openapi.json` | **404** | `text/html` | No OpenAPI spec is published here. |
| `/api/openapi.json` | **404** | `text/html` | No OpenAPI spec is published here. |
| `/llms.txt` | **200** | `text/plain` | LLM-oriented site index. See §6. |
| `/api/pricing` | n/a | n/a | Internal endpoint used by the dashboard. It is unauthenticated and **not a stable contract**, so don't build against it. |

> ⚠️ CCC publishes **no machine-readable OpenAPI schema**. The details below come from the prose docs and observed responses. The response schema for a successful call is undocumented, so check it against a real response once you have a key.

---

## 2. Quick start

1. **Generate an API key** (1 click) at <https://comparecloudcosts.com/mcp>. Keys look like `ccc_live_…`.
2. **Call the API:**

```bash
curl "https://comparecloudcosts.com/api/v1/pricing?product=compute&provider=aws,azure&minVcpu=4" \
  -H "X-API-Key: ccc_live_your_key_here"
```

---

## 3. Authentication

| Method | Where it's used |
|---|---|
| `X-API-Key: <key>` request header | All `/api/v1/*` REST calls |
| `CCC_API_KEY` environment variable | MCP server (see §5) |

### Unauthenticated response (observed)

`GET /api/v1/pricing` with no key returns `401 Unauthorized`:

```json
{
  "error": "Missing X-API-Key header.",
  "generateKeyUrl": "https://comparecloudcosts.com/mcp",
  "donationUrl": "https://connect.intuit.com/pay/comparecloudcosts",
  "freeToolsUrl": "https://comparecloudcosts.com",
  "message": "To continue using the service, please generate a new API key. Consider making a donation to support keeping Compare Cloud Costs free!"
}
```

---

## 4. REST API reference

### `GET /api/v1/pricing`

Returns pricing records as JSON. The records come from the same dataset as the CCC dashboard, and the endpoint accepts the same filters (provider, geography, category, vCPU/memory range, search, etc.).

**Base URL:** `https://comparecloudcosts.com`

#### Query parameters

| Parameter | Status | Example | Description |
|---|---|---|---|
| `product` | ✅ Documented | `compute` | Product category slug (see table below). |
| `provider` | ✅ Documented | `aws,azure` | Comma-separated list of provider IDs. |
| `minVcpu` | ✅ Documented | `4` | Minimum vCPU count. |
| geography / region | 📝 Mentioned, name not given | n/a | The docs say geography filtering exists but don't give the parameter name. |
| vCPU max, memory range | 📝 Mentioned, name not given | n/a | Probably `maxVcpu`, `minMemory`, `maxMemory` by analogy with `minVcpu`. **Unverified.** |
| search | 📝 Mentioned, name not given | n/a | Free-text search. **Unverified.** |

#### `product` values

These slugs come from the dashboard's `?product=` links:

| Slug | Category |
|---|---|
| `ai` | AI & Machine Learning (LLM token pricing) |
| `app-hosting` | Web / PaaS & edge hosting |
| `compute` | Virtual Machines |
| `containers` | Kubernetes node pools, serverless containers, registries |
| `data-analytics` | Data warehouses & analytics |
| `database` | Managed relational / NoSQL / in-memory DBs |
| `developer-tools` | Code assistants, CI/CD runners, cloud IDEs, code security |
| `gpu` | GPU accelerators (H100, H200, B200, A100, L40S, …) |
| `integration` | Queues, pub/sub, API gateways, workflows |
| `networking` | Egress, VPC, LB, VPN, NAT, dedicated links |
| `security` | KMS, secrets, WAF, DDoS |
| `serverless` | Functions-as-a-Service |
| `storage` | Object, block, and file storage |

#### Response headers

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | Request ceiling for your key |
| `X-RateLimit-Remaining` | Requests left in the current window |

#### Status codes

| Code | Meaning |
|---|---|
| `200` | Success. Body is a JSON array/list of matching pricing records. |
| `401` | `X-API-Key` header missing or invalid (body shown in §3). |
| `429` | Rate limit or quota exceeded. While the service is in preview, new keys get **up to 10 AI-powered pricing evaluations**. After that, calls return 429. |

#### Data conventions

- **Pricing model:** on-demand / pay-as-you-go list rates.
- **Currency:** USD.
- **Units:** USD/hr (compute), USD/GB-month (storage), USD per 1M tokens (AI models).
- **Monthly cost:** hourly rate × **730** hours.
- **CPU:** Oracle OCPUs are converted to vCPUs.
- **Schema:** aligned with FinOps **FOCUS™ v1.2** (`ProviderName`, `ServiceCategory`, `ChargeCategory`, `PricingUnit`, `BilledCost`, `EffectiveCost`).
- **Storage model** (per the docs): `providers`, `services`, and `pricing_records` tables, plus an `attributes` JSONB field holding vCPU, RAM, storage tier, engine, GPU memory, and network limits. Expect response records to carry similar fields.
- **Refresh cadence:** about weekly. If an automated ingest fails, CCC falls back to a curated static configuration.

#### Rate limits & tiers

- **Free community tier:** standard burst and concurrency limits.
- **Enterprise / CI pipelines:** you can request a dedicated quota through <https://comparecloudcosts.com/about#contact-us>.

#### Example: Python

```python
import os, requests

resp = requests.get(
    "https://comparecloudcosts.com/api/v1/pricing",
    params={"product": "compute", "provider": "aws,azure", "minVcpu": 4},
    headers={"X-API-Key": os.environ["CCC_API_KEY"]},
    timeout=30,
)
print("Remaining:", resp.headers.get("X-RateLimit-Remaining"))
resp.raise_for_status()
records = resp.json()
```

#### Example: Node.js

```js
const url = new URL("https://comparecloudcosts.com/api/v1/pricing");
url.search = new URLSearchParams({ product: "gpu", provider: "coreweave,aws" });

const res = await fetch(url, { headers: { "X-API-Key": process.env.CCC_API_KEY } });
if (res.status === 429) throw new Error("CCC quota exhausted");
if (!res.ok) throw new Error(`CCC ${res.status}: ${await res.text()}`);
const records = await res.json();
```

---

## 5. MCP server (Model Context Protocol)

CCC's MCP server lets AI agents query its pricing data. Supported clients include Claude Desktop, Cursor, VS Code/Continue, Windsurf, and Gemini CLI. The server returns only structured JSON, so the client pays for all LLM tokens.

| Item | Value |
|---|---|
| npm package | [`@comparecloudcosts/mcp-server`](https://www.npmjs.com/package/@comparecloudcosts/mcp-server) (v1.0.0, MIT) |
| Source | <https://github.com/rodrigo-orzari/ccc-mcp-server> |
| Official MCP Registry ID | `com.comparecloudcosts/mcp-server` (active, published Oct 31, 2026) |
| Directory listing | <https://mcpservers.org/servers/comparecloudcosts-com-mcp> |
| Auth | `CCC_API_KEY` environment variable |

### Tools

| Tool | Purpose |
|---|---|
| `compare_cloud_pricing` | Side-by-side VM, database, and serverless pricing across AWS, Azure, GCP, Oracle, DigitalOcean, Alibaba, and Cloudflare. |
| `search_ai_models` | Input, output, and cached token pricing for OpenAI, Anthropic, DeepSeek, Mistral, and Cohere. |
| `estimate_workload_architecture` | Full-stack architecture TCO benchmarks with multi-cloud comparisons. |
| `lookup_datacenter_compliance` | Data center locations, latency zones, and compliance certifications (SOC 2, ISO 27001, HIPAA, FedRAMP). |

### Claude Desktop config (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "compare-cloud-costs": {
      "command": "npx",
      "args": ["-y", "@comparecloudcosts/mcp-server"],
      "env": {
        "CCC_API_KEY": "ccc_live_YOUR_API_KEY_HERE"
      }
    }
  }
}
```

The same `npx` command and env var should work in Cursor (`.cursor/mcp.json`), VS Code, and Windsurf. CCC's step-by-step guide for those clients is at <https://comparecloudcosts.com/blog/setting-up-the-compare-cloud-costs-mcp-server>.

---

## 6. `llms.txt` summary

`/llms.txt` lists the following resources:

- **Core pages:** `/` (pricing database), `/methodology`, `/docs`, `/mcp`, `/compare`
- **Head-to-head comparisons:** `/compare/aws-vs-azure`, `/compare/aws-vs-google-cloud`, `/compare/aws-vs-huawei-cloud`, `/compare/aws-vs-cloudflare`, `/compare/coreweave-vs-lambdalabs`
- **Analysis tools:** `/bringyourbill` (invoice auditor), `/bringyourestimate` (calculator-estimate parser), `/bringyourarchitecture` (diagram/Terraform transpiler)
- **Trust pages:** `/datacenters`, `/compliance`
- **Providers (31):** AWS, Azure, Google Cloud, Oracle, Alibaba, Huawei, DigitalOcean, Cloudflare, GitLab, CircleCI, Cockroach Labs, MongoDB, IBM, CoreWeave, Lambda Labs, OpenAI, Anthropic, DeepSeek, Mistral, xAI Grok, Moonshot Kimi, Cohere, Pinecone, Milvus/Zilliz, Qdrant, Radium, Weaviate, Chroma, Aiven, Qwen, Zhipu AI
- **Data notes:** crawled about weekly; USD; 730 h/month; specs mapped to vCPU / RAM (GB) / GPU model & VRAM / storage tier

> Note: `llms.txt` refers to "FOCUS v1.0" and lists spot, reserved, and savings-plan rates. The `/docs` page instead says **FOCUS v1.2** and **on-demand only**. Treat `/docs` as authoritative.

---

## 7. Integration checklist & caveats

- [ ] Build against `/api/v1/pricing`, never the internal `/api/pricing`.
- [ ] Store the key in a secret manager or env var (`CCC_API_KEY`). Don't hard-code it.
- [ ] Watch `X-RateLimit-Remaining` and back off on `429`.
- [ ] Preview keys have a small AI-evaluation quota (10). For CI or high-volume use, request a dedicated quota.
- [ ] No OpenAPI spec is published, so pin your own response schema from a real `200` response and validate it.
- [ ] Prices are **directional list rates**. They don't include negotiated discounts, support plans, or proprietary SKUs. Confirm with the provider before committing.
- [ ] CCC is independent and not affiliated with any provider. Terms: <https://comparecloudcosts.com/terms>.
- **Contact:** hello@comparecloudcosts.com
