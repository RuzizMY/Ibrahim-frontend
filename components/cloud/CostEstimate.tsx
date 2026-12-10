"use client";

// Cloud → Estimate (docs/CCC.md). Paste or upload Terraform/OpenTofu, get a
// monthly estimate, the same compute priced on other clouds, and — in Diff
// mode — what a change adds, with the PR comment it would post. Every number
// is an on-demand LIST price in USD, priced on the server (CCC when a key is
// configured, the Vantage reference catalogue otherwise); the bill stays on
// the Costs tab. Nothing here changes infrastructure.

import { Fragment, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { Calculator, Check, Copy, FileCode2, Loader2, Plus, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  FilterChips,
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  Notice,
  Panel,
  StatusPill,
  type Status,
} from "@/components/ops";
import {
  useCostIntelligenceStatus,
  useCostRegions,
  useTerraformDiff,
  useTerraformEstimate,
} from "@/hooks/api/useCostIntelligence";
import type {
  CiConfidence,
  CiDiff,
  CiEstimate,
  CiLineAlternatives,
  CiProvider,
  CiSourceFile,
  CiUnpriced,
} from "@/lib/api/endpoints/cost-intelligence";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { defineIbrahimTheme, IBRAHIM_MONACO_THEME } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

type Mode = "estimate" | "diff";
type Side = "before" | "after";

const PROVIDERS: { id: CiProvider; label: string }[] = [
  { id: "aws", label: "AWS" },
  { id: "azure", label: "Azure" },
  { id: "gcp", label: "Google Cloud" },
  { id: "digitalocean", label: "DigitalOcean" },
];
const providerLabel = (p: string) => PROVIDERS.find((x) => x.id === p)?.label ?? p;

const EXAMPLE_MAIN = `provider "aws" {
  region = var.region
}

variable "region" {
  default = "ap-southeast-5"
}

resource "aws_instance" "api" {
  instance_type = "t3.medium"
  count         = 2

  root_block_device {
    volume_size = 30
  }
}

resource "aws_db_instance" "postgres" {
  instance_class    = "db.t4g.medium"
  engine            = "postgres"
  allocated_storage = 100
}

resource "aws_lb" "web" {
  load_balancer_type = "application"
}

resource "aws_s3_bucket" "assets" {}
`;

const MAX_FILE_BYTES = 1024 * 1024;

const usd = (n: number) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedUsd = (n: number) => (n > 0 ? `+${usd(n)}` : usd(n));

const CONF_TONE: Record<CiConfidence, Status> = {
  high: "ok",
  medium: "info",
  low: "warn",
};
const UNPRICED_LABEL: Record<CiUnpriced["reason"], string> = {
  usage_based: "billed by use",
  not_in_catalog: "no list price",
  unresolved: "unresolved",
  unrecognized: "not mapped",
  module: "module",
};

function ConfidencePill({ c }: { c: CiConfidence }) {
  return (
    <StatusPill status={CONF_TONE[c]} className="w-[64px] justify-center">
      {c}
    </StatusPill>
  );
}

export function CostEstimate() {
  const workspaceSlug = useWorkspaceSlug();
  const status = useCostIntelligenceStatus();
  const regions = useCostRegions();
  const estimate = useTerraformEstimate();
  const diff = useTerraformDiff();

  const [mode, setMode] = useState<Mode>("estimate");
  const [side, setSide] = useState<Side>("after");
  const [files, setFiles] = useState<Record<Side, CiSourceFile[]>>({
    before: [],
    after: [{ name: "main.tf", content: "" }],
  });
  const [activeIdx, setActiveIdx] = useState<Record<Side, number>>({
    before: 0,
    after: 0,
  });
  const [defaultRegion, setDefaultRegion] = useState("");
  const [targets, setTargets] = useState<CiProvider[]>(PROVIDERS.map((p) => p.id));
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  // In estimate mode the editor always edits the "after" set — it is the one being estimated.
  const editing: Side = mode === "estimate" ? "after" : side;
  const list = files[editing];
  const idx = Math.min(activeIdx[editing], Math.max(0, list.length - 1));
  const current = list[idx];

  const allRegions = useMemo(() => {
    const s = new Set<string>();
    for (const g of regions.data?.geographies ?? [])
      for (const rs of Object.values(g.regions)) rs.forEach((r) => s.add(r));
    return [...s].sort();
  }, [regions.data]);

  const setList = (side: Side, next: CiSourceFile[]) => setFiles((f) => ({ ...f, [side]: next }));
  const updateContent = (content: string) =>
    setList(
      editing,
      list.map((f, i) => (i === idx ? { ...f, content } : f)),
    );
  const rename = (name: string) =>
    setList(
      editing,
      list.map((f, i) => (i === idx ? { ...f, name } : f)),
    );
  const addFile = () => {
    setList(editing, [
      ...list,
      {
        name: list.some((f) => f.name === "variables.tf") ? `file${list.length + 1}.tf` : "variables.tf",
        content: "",
      },
    ]);
    setActiveIdx((a) => ({ ...a, [editing]: list.length }));
  };
  const removeFile = (i: number) => {
    setList(
      editing,
      list.filter((_, j) => j !== i),
    );
    setActiveIdx((a) => ({ ...a, [editing]: Math.max(0, i - 1) }));
  };

  const onUpload = async (picked: FileList | null) => {
    setUploadError(null);
    if (!picked?.length) return;
    const next = [...list.filter((f) => f.content.trim() !== "")];
    for (const file of Array.from(picked)) {
      if (!/\.(tf|tfvars)$/.test(file.name)) continue;
      if (file.size > MAX_FILE_BYTES) {
        setUploadError(`${file.name} is larger than 1 MB — skipped`);
        continue;
      }
      const content = await file.text();
      const at = next.findIndex((f) => f.name === file.name);
      if (at >= 0) next[at] = { name: file.name, content };
      else next.push({ name: file.name, content });
    }
    if (!next.length) {
      setUploadError("Pick .tf or .tfvars files");
      return;
    }
    setList(editing, next);
    setActiveIdx((a) => ({ ...a, [editing]: 0 }));
  };

  const loadExample = () => {
    const changed = EXAMPLE_MAIN.replace('"t3.medium"', '"t3.large"').replace("count         = 2", "count         = 3");
    setFiles(
      mode === "estimate"
        ? {
            before: files.before,
            after: [{ name: "main.tf", content: EXAMPLE_MAIN }],
          }
        : {
            before: [{ name: "main.tf", content: EXAMPLE_MAIN }],
            after: [{ name: "main.tf", content: changed }],
          },
    );
    setActiveIdx({ before: 0, after: 0 });
  };

  const usable = (fs: CiSourceFile[]) => fs.filter((f) => f.name.trim() && f.content.trim());
  const options = {
    defaultRegion: defaultRegion.trim() || undefined,
    targets: targets.length ? targets : undefined,
  };
  const run = () => {
    if (mode === "estimate") estimate.mutate({ files: usable(files.after), ...options });
    else
      diff.mutate({
        before: usable(files.before),
        after: usable(files.after),
        ...options,
      });
  };
  const pending = mode === "estimate" ? estimate.isPending : diff.isPending;
  const error = mode === "estimate" ? estimate.error : diff.error;
  const canRun = usable(files.after).length > 0 && !pending;

  const ccc = status.data?.ccc;

  return (
    <div className="space-y-4">
      <Frame
        crumbs={[workspaceSlug, "cloud", "Estimate"]}
        right={
          ccc && (
            <Meta
              parts={[
                ccc.configured ? (
                  <span key="s">
                    Compare Cloud Costs {ccc.circuit === "closed" ? "connected" : `unavailable (${ccc.circuit})`}
                  </span>
                ) : (
                  <span key="s">reference catalogue only</span>
                ),
                "USD list prices",
              ]}
            />
          )
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <FilterChips
          options={[
            { value: "estimate", label: "Estimate" },
            { value: "diff", label: "Cost diff" },
          ]}
          value={mode}
          onChange={setMode}
          right={
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={loadExample}>
              <FileCode2 className="size-3.5" />
              Load example
            </Button>
          }
        />
        <div className="space-y-3 p-3 sm:p-4">
          <Notice tone="info">
            Estimates what Terraform/OpenTofu source would cost at{" "}
            <span className="font-medium">on-demand list prices</span>, before anything is provisioned — not your bill,
            which is on the Costs tab.
            {ccc && !ccc.configured && (
              <span className="block text-muted-foreground">
                Priced from the Vantage reference catalogue (AWS · Azure · GCP) and a dated DigitalOcean table. Set
                CCC_API_KEY on the server to price through Compare Cloud Costs.
              </span>
            )}
          </Notice>

          {mode === "diff" && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Editing</span>
              {(["before", "after"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={side === s}
                  onClick={() => setSide(s)}
                  className={cn(
                    "h-7 rounded-md border px-2 text-sm",
                    side === s
                      ? "border-border bg-background font-medium shadow-xs dark:bg-input/30"
                      : "border-transparent text-muted-foreground",
                  )}
                >
                  {s === "before" ? "Before (base branch)" : "After (this change)"}
                  <span className="ml-1.5 tabular-nums text-[11px] text-fg-subtle">{usable(files[s]).length}</span>
                </button>
              ))}
            </div>
          )}

          <div className="overflow-hidden rounded-lg border border-border">
            <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 px-2 py-1.5">
              {list.map((f, i) => (
                <div
                  key={i}
                  className={cn(
                    "group flex h-7 items-center gap-1 rounded-md border px-2 text-xs",
                    i === idx
                      ? "border-border bg-background shadow-xs dark:bg-input/30"
                      : "border-transparent text-muted-foreground",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setActiveIdx((a) => ({ ...a, [editing]: i }))}
                    className="font-mono"
                  >
                    {f.name || "untitled"}
                  </button>
                  {list.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => removeFile(i)}
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              ))}
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={addFile}>
                <Plus className="size-3.5" />
                File
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => uploadRef.current?.click()}>
                <Upload className="size-3.5" />
                Upload
              </Button>
              <input
                ref={uploadRef}
                type="file"
                multiple
                accept=".tf,.tfvars"
                className="hidden"
                onChange={(e) => {
                  void onUpload(e.target.files);
                  e.target.value = "";
                }}
              />
              {current && (
                <Input
                  aria-label="File name"
                  value={current.name}
                  onChange={(e) => rename(e.target.value)}
                  className="ml-auto h-7 w-44 font-mono text-xs"
                />
              )}
            </div>
            <div className="h-[340px]">
              {current ? (
                <Editor
                  height="100%"
                  language="hcl"
                  theme={IBRAHIM_MONACO_THEME}
                  beforeMount={defineIbrahimTheme}
                  value={current.content}
                  onChange={(v) => updateContent(v ?? "")}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: "var(--font-mono)",
                    scrollBeyondLastLine: false,
                    padding: { top: 12, bottom: 12 },
                    tabSize: 2,
                  }}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  {editing === "before"
                    ? "No base files — the diff will treat this as a new project."
                    : "Add a file to start."}
                </div>
              )}
            </div>
          </div>
          {uploadError && <Notice tone="warn">{uploadError}</Notice>}

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Region when the source states none
              <Input
                list="ci-regions"
                value={defaultRegion}
                onChange={(e) => setDefaultRegion(e.target.value)}
                placeholder="e.g. ap-southeast-5"
                className="h-8 w-52 text-sm"
              />
              <datalist id="ci-regions">
                {allRegions.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </label>
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              Compare against
              <div className="flex flex-wrap gap-1">
                {PROVIDERS.map((p) => {
                  const on = targets.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTargets((t) => (on ? t.filter((x) => x !== p.id) : [...t, p.id]))}
                      className={cn(
                        "inline-flex h-8 items-center gap-1 rounded-md border px-2 text-sm",
                        on
                          ? "border-border bg-background text-foreground shadow-xs dark:bg-input/30"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      {on && <Check className="size-3.5" />}
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Button className="cta ml-auto" disabled={!canRun} onClick={run}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Calculator className="size-4" />}
              {mode === "estimate" ? "Estimate cost" : "Compare change"}
            </Button>
          </div>
          {error && (
            <Notice tone="error">
              {isApiError(error) ? error.message : String((error as Error)?.message ?? error)}
            </Notice>
          )}
        </div>
      </Frame>

      {mode === "estimate" && estimate.data && <EstimateResult e={estimate.data} />}
      {mode === "diff" && diff.data && <DiffResult d={diff.data} />}
      {!pending && ((mode === "estimate" && !estimate.data) || (mode === "diff" && !diff.data)) && (
        <EmptyState
          icon={<Calculator />}
          title={mode === "estimate" ? "No estimate yet" : "No comparison yet"}
          description={
            mode === "estimate"
              ? "Paste or upload your .tf and .tfvars files, then estimate. Load example shows the shape of an answer."
              : "Put the base branch's files under Before and the change under After to see what it adds per month."
          }
        />
      )}
    </div>
  );
}

// --- results --------------------------------------------------------------------

function FreshnessNotices({ e }: { e: CiEstimate }) {
  return (
    <>
      {e.pricingFreshness === "stale" && (
        <Notice tone="warn">
          Some prices come from a stale copy — the pricing source could not be reached. Lines marked stale say when they
          were retrieved.
        </Notice>
      )}
      {e.gaps.length > 0 && (
        <Notice tone="warn">
          <span className="font-medium">Pricing gaps</span>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {e.gaps.slice(0, 8).map((g, i) => (
              <li key={i}>{g.reason}</li>
            ))}
          </ul>
        </Notice>
      )}
      {e.warnings.length > 0 && (
        <Notice tone="warn">
          <ul className="list-disc space-y-0.5 pl-4">
            {e.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}
    </>
  );
}

function EstimateResult({ e }: { e: CiEstimate }) {
  return (
    <div className="space-y-4">
      <KpiRow>
        <KpiTile label="Estimated monthly" value={usd(e.monthlyUsd)} hint="on-demand list price" />
        <KpiTile label="Annual" value={usd(e.annualUsd)} hint="12 × monthly" />
        <KpiTile
          label="Confidence"
          value={e.confidence}
          status={CONF_TONE[e.confidence]}
          hint={`sources: ${e.sources.join(", ") || "none"}`}
        />
        <KpiTile
          label="Not priced"
          value={e.unpriced.length}
          status={e.unpriced.some((u) => u.reason !== "usage_based") ? "warn" : undefined}
          hint={`${e.freeResources} resources have no direct charge`}
        />
      </KpiRow>
      <FreshnessNotices e={e} />
      <LinesTable e={e} />
      {e.unpriced.length > 0 && <UnpricedList items={e.unpriced} />}
      {e.alternatives.length > 0 && <CompareClouds e={e} />}
    </div>
  );
}

function LinesTable({ e }: { e: CiEstimate }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!e.lines.length) return <Notice tone="warn">Nothing in this source could be priced.</Notice>;
  return (
    <Panel title="What it costs" description="Each priced resource, most expensive first">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-normal">Resource</th>
              <th className="px-2 py-2 font-normal">Size</th>
              <th className="px-2 py-2 font-normal">Region</th>
              <th className="px-2 py-2 text-right font-normal">Each /mo</th>
              <th className="px-2 py-2 text-right font-normal">Monthly</th>
              <th className="px-2 py-2 font-normal">Confidence</th>
              <th className="px-3 py-2 font-normal">Source</th>
            </tr>
          </thead>
          <tbody>
            {e.lines.map((l) => {
              const key = `${l.address}|${l.component}`;
              const expanded = open === key;
              return (
                <Fragment key={key}>
                  <tr
                    className="cursor-pointer border-b border-border hover:bg-muted/40"
                    onClick={() => setOpen(expanded ? null : key)}
                  >
                    <td className="px-3 py-1.5">
                      <div className="font-mono text-xs">{l.address}</div>
                      <div className="text-xs text-muted-foreground">
                        {l.component}
                        {l.caveats.length > 0 && (
                          <span className="ml-1 text-fg-subtle">
                            · {l.caveats.length} note
                            {l.caveats.length > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      {l.quantity > 1 && <span className="text-muted-foreground">{l.quantity} × </span>}
                      {l.sku ?? "—"}
                      {l.vcpu != null && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          {l.vcpu} vCPU · {l.memoryGb} GB
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.region ?? "—"}</td>
                    <td className="px-2 py-1.5 text-right text-muted-foreground">{usd(l.unitMonthlyUsd)}</td>
                    <td className="px-2 py-1.5 text-right font-medium">{usd(l.monthlyUsd)}</td>
                    <td className="px-2 py-1.5">
                      <ConfidencePill c={l.confidence} />
                    </td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">
                      {l.source}
                      {l.freshness === "stale" && <span className="ml-1 text-warn">stale</span>}
                    </td>
                  </tr>
                  {expanded && l.caveats.length > 0 && (
                    <tr className="border-b border-border bg-muted/30">
                      <td colSpan={7} className="px-3 py-2">
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                          {l.caveats.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="text-sm">
              <td colSpan={4} className="px-3 py-2 text-right text-muted-foreground">
                Total
              </td>
              <td className="px-2 py-2 text-right font-semibold">{usd(e.monthlyUsd)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function UnpricedList({ items }: { items: CiUnpriced[] }) {
  return (
    <Panel title="Not in the total" description="Counted as unknown, never as zero">
      <ul className="divide-y divide-border text-sm">
        {items.map((u) => (
          <li key={u.address} className="flex items-start gap-3 px-3 py-2">
            <StatusPill
              status={u.reason === "usage_based" ? "neutral" : "warn"}
              className="w-[104px] shrink-0 justify-center"
            >
              {UNPRICED_LABEL[u.reason]}
            </StatusPill>
            <div className="min-w-0">
              <div className="font-mono text-xs">{u.address}</div>
              <div className="text-xs text-muted-foreground">{u.detail}</div>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function CompareClouds({ e }: { e: CiEstimate }) {
  const currentProviders = new Set(e.lines.map((l) => l.provider));
  return (
    <Panel
      title="The same compute elsewhere"
      description="Nearest size with at least the same vCPU and memory, in the same geography when the provider has one"
    >
      <div className="space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm tabular-nums">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-normal">Provider</th>
                <th className="px-2 py-2 text-right font-normal">Compute /mo</th>
                <th className="px-2 py-2 text-right font-normal">vs today</th>
                <th className="px-2 py-2 font-normal">Matched</th>
                <th className="px-2 py-2 font-normal">Confidence</th>
                <th className="px-3 py-2 font-normal">Region</th>
              </tr>
            </thead>
            <tbody>
              {e.providers.map((p) => {
                const isCurrent = currentProviders.has(p.provider);
                const delta = p.computeMonthlyUsd - p.comparedCurrentUsd;
                return (
                  <tr key={p.provider} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      {providerLabel(p.provider)}
                      {isCurrent && <span className="ml-1.5 text-xs text-muted-foreground">today</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right font-medium">{usd(p.computeMonthlyUsd)}</td>
                    <td className={cn("px-2 py-1.5 text-right", !isCurrent && delta < 0 && "text-ok")}>
                      {isCurrent ? "—" : signedUsd(delta)}
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">
                      {p.matchedLines} of {p.matchedLines + p.unmatchedLines}
                    </td>
                    <td className="px-2 py-1.5">
                      <ConfidencePill c={p.confidence} />
                    </td>
                    <td className="px-3 py-1.5 text-xs">
                      {p.regionChanged ? (
                        <span className="text-warn">different region</span>
                      ) : (
                        <span className="text-muted-foreground">same geography</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Compute only — databases, storage, load balancers and egress are not moved across clouds here. A cross-cloud
          match is never called identical: at best it is medium confidence.
        </p>
        <div className="space-y-3">
          {e.alternatives.map((a) => (
            <LineCandidates key={`${a.address}|${a.component}`} a={a} />
          ))}
        </div>
      </div>
    </Panel>
  );
}

function LineCandidates({ a }: { a: CiLineAlternatives }) {
  return (
    <div className="rounded-lg border border-border">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-3 py-2 text-sm">
        <span>
          <span className="font-mono text-xs">{a.address}</span>
          <span className="ml-2 text-muted-foreground">
            {providerLabel(a.current.provider)} {a.current.sku} · {a.current.region}
          </span>
        </span>
        <span className="tabular-nums font-medium">{usd(a.current.monthlyUsd)}/mo</span>
      </div>
      <ul className="divide-y divide-border text-sm">
        {a.candidates.map((c) => (
          <li key={c.provider} className="grid gap-1 px-3 py-2 sm:grid-cols-[9rem_1fr_auto] sm:items-start sm:gap-3">
            <div>
              <div>{providerLabel(c.provider)}</div>
              <ConfidencePill c={c.confidence} />
            </div>
            <div className="min-w-0 text-xs text-muted-foreground">
              <div className="text-sm text-foreground">
                {c.sku}
                <span className="ml-1 text-muted-foreground">
                  {c.vcpu} vCPU · {c.memoryGb} GB · {c.region}
                </span>
              </div>
              {c.regionChanged && c.regionNote && <div className="text-warn">{c.regionNote}</div>}
              <div>{c.reasons.join(" · ")}</div>
              <div className="text-fg-subtle">{c.caveats.join(" · ")}</div>
            </div>
            <div className="text-right tabular-nums">
              <div className="font-medium">{usd(c.monthlyUsd)}</div>
              <div className={cn("text-xs", c.savingsMonthlyUsd > 0 ? "text-ok" : "text-muted-foreground")}>
                {c.savingsMonthlyUsd > 0
                  ? `saves ${usd(c.savingsMonthlyUsd)} (${c.savingsPercent}%)`
                  : `${signedUsd(-c.savingsMonthlyUsd)}`}
              </div>
            </div>
          </li>
        ))}
        {a.missing.map((m) => (
          <li key={m.provider} className="flex gap-3 px-3 py-2 text-xs text-muted-foreground">
            <span className="w-[9rem] shrink-0">{providerLabel(m.provider)}</span>
            <span>{m.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DiffResult({ d }: { d: CiDiff }) {
  const [copied, setCopied] = useState(false);
  const up = d.deltaMonthlyUsd > 0;
  return (
    <div className="space-y-4">
      <KpiRow>
        <KpiTile label="Before" value={usd(d.before.monthlyUsd)} hint="per month" />
        <KpiTile label="After" value={usd(d.after.monthlyUsd)} hint="per month" />
        <KpiTile
          label="Monthly change"
          value={signedUsd(d.deltaMonthlyUsd)}
          status={up ? "warn" : d.deltaMonthlyUsd < 0 ? "ok" : undefined}
          hint={d.deltaPercent != null ? `${d.deltaPercent > 0 ? "+" : ""}${d.deltaPercent}%` : "new project"}
        />
        <KpiTile label="Annual change" value={signedUsd(d.deltaAnnualUsd)} hint={`confidence ${d.confidence}`} />
      </KpiRow>
      <FreshnessNotices e={d.after} />
      <Panel title="What changed" description="Priced lines that differ, largest change first">
        {d.changes.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">No priced change between the two sides.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-normal">Resource</th>
                  <th className="px-2 py-2 font-normal">Change</th>
                  <th className="px-2 py-2 text-right font-normal">Before</th>
                  <th className="px-2 py-2 text-right font-normal">After</th>
                  <th className="px-3 py-2 text-right font-normal">Δ /mo</th>
                </tr>
              </thead>
              <tbody>
                {d.changes.map((c) => (
                  <tr key={`${c.address}|${c.component}`} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      <div className="font-mono text-xs">{c.address}</div>
                      <div className="text-xs text-muted-foreground">{c.component}</div>
                    </td>
                    <td className="px-2 py-1.5 text-xs">
                      <StatusPill
                        status={c.status === "added" ? "info" : c.status === "removed" ? "neutral" : "deploy"}
                        className="mr-1.5"
                      >
                        {c.status}
                      </StatusPill>
                      {c.before && `${c.before.quantity} × ${c.before.sku ?? "—"}`}
                      {c.before && c.after && " → "}
                      {c.after && `${c.after.quantity} × ${c.after.sku ?? "—"}`}
                    </td>
                    <td className="px-2 py-1.5 text-right text-muted-foreground">{usd(c.beforeMonthlyUsd)}</td>
                    <td className="px-2 py-1.5 text-right text-muted-foreground">{usd(c.afterMonthlyUsd)}</td>
                    <td
                      className={cn(
                        "px-3 py-1.5 text-right font-medium",
                        c.deltaMonthlyUsd > 0 ? "text-warn" : c.deltaMonthlyUsd < 0 && "text-ok",
                      )}
                    >
                      {signedUsd(c.deltaMonthlyUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {d.newlyUnpriced.length > 0 && <UnpricedList items={d.newlyUnpriced} />}
      <Panel
        title="Pull request comment"
        description="What a PR check would post — Markdown"
        meta={
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              void navigator.clipboard.writeText(d.markdown).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        }
      >
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">{d.markdown}</pre>
      </Panel>
      {d.after.alternatives.length > 0 && <CompareClouds e={d.after} />}
    </div>
  );
}
