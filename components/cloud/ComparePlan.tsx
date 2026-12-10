"use client";

// Compare & plan (docs/CLOUD.md Phase 6) — instance specifications and
// regional list prices from the Vantage reference catalogue, side-by-side
// comparison, and alternatives for the instances an AWS account actually runs.
//
// Every price on this screen is a PUBLIC LIST price for the stated region,
// variant and purchase option. It is never the organisation's bill — credits,
// private pricing and commitments live in Costs — and it is labelled as such
// wherever it appears.

import { useMemo, useState } from "react";
import { Check, Loader2, RefreshCw, Scale, Search, Server, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  EmptyState,
  FilterChips,
  Frame,
  Meta,
  Notice,
  Panel,
  StatusPill,
} from "@/components/ops";
import { AccountPicker } from "@/components/cloud/shared";
import { useCloudAccounts, useCloudResources, useObservedCpu } from "@/hooks/api/useCloudAccounts";
import {
  useCatalogAlternatives,
  useCatalogCompare,
  useCatalogFacets,
  useCatalogInstances,
  useCatalogStatus,
  useRefreshCatalog,
} from "@/hooks/api/useCloud";
import type { CatalogAlternativesQuery, CatalogKind, CatalogMeta, CatalogRow, CatalogTerms } from "@/lib/api/endpoints/cloud";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import { isApiError } from "@/lib/api/errors";
import { relativeTime } from "@/lib/infra-format";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

const HOURS = 730;
const usd = (n: number | null | undefined, digits = 0) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(n);
const monthly = (hourly: number | null | undefined) => (hourly == null ? null : hourly * HOURS);

const KIND_OPTIONS: { value: CatalogKind; label: string }[] = [
  { value: "ec2", label: "AWS EC2" },
  { value: "rds", label: "AWS RDS" },
  { value: "azure", label: "Azure VMs" },
  { value: "gcp", label: "GCP Compute" },
];

/** Which connected-account provider runs the instances a catalogue prices, and how to read one. */
const KIND_SOURCE: Record<
  CatalogKind,
  { provider: "aws" | "azure" | "gcp"; service: string; typeKey: string; label: string; cpuSource: string }
> = {
  ec2: { provider: "aws", service: "ec2", typeKey: "instanceType", label: "EC2 instances", cpuSource: "CloudWatch" },
  rds: { provider: "aws", service: "rds", typeKey: "instanceClass", label: "RDS instances", cpuSource: "CloudWatch" },
  azure: { provider: "azure", service: "vm", typeKey: "vmSize", label: "virtual machines", cpuSource: "Azure Monitor" },
  gcp: { provider: "gcp", service: "instance", typeKey: "machineType", label: "VM instances", cpuSource: "Cloud Monitoring" },
};

const MAX_COMPARE = 4;

/** An instance picked from the account, plus what the panel needs to read its observed usage. */
type AltPick = CatalogAlternativesQuery & { label: string; resourceId?: string; accountId?: string };

/** AWS AZ / GCP zone → region (the server does the same, and maps Azure's `eastus` too). */
const toRegion = (r: string | null | undefined) =>
  (r ?? "").replace(/^([a-z]{2}(?:-gov)?-[a-z]+-\d+)[a-z]$/, "$1").replace(/^([a-z]+-[a-z]+\d+)-[a-z]$/, "$1");

export function ComparePlan({ initialAccountId }: { initialAccountId?: string }) {
  const workspaceSlug = useWorkspaceSlug();
  const [kind, setKind] = useState<CatalogKind>("ec2");
  const [regionPick, setRegion] = useState("");
  const [variant, setVariant] = useState("");
  const [qText, setQText] = useState("");
  const [minVcpu, setMinVcpu] = useState("");
  const [minMem, setMinMem] = useState("");
  const [arch, setArch] = useState("any");
  const [currentOnly, setCurrentOnly] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [altQuery, setAltQuery] = useState<AltPick | null>(null);

  const status = useCatalogStatus();
  const refresh = useRefreshCatalog();
  const facets = useCatalogFacets(kind);
  const effVariant = variant || facets.data?.defaultVariant || (kind === "rds" ? "PostgreSQL" : "linux");
  // a region the catalogue does not sell in (an Azure API name, say) falls back to its default
  const region =
    regionPick && (!facets.data || facets.data.regions.includes(regionPick)) ? regionPick : (facets.data?.defaultRegion ?? "us-east-1");

  const instances = useCatalogInstances(
    kind,
    {
      region,
      variant: effVariant,
      q: qText || undefined,
      minVcpu: minVcpu ? Number(minVcpu) : undefined,
      minMemoryGb: minMem ? Number(minMem) : undefined,
      arch: arch === "any" ? undefined : arch,
      currentOnly: currentOnly ? "true" : "false",
      sort: "price",
      limit: 150,
    },
    facets.isSuccess,
  );
  const compare = useCatalogCompare(kind, { region, variant: effVariant, types: selected.join(",") });

  const switchKind = (k: CatalogKind) => {
    setKind(k);
    setVariant("");
    setRegion("");
    setSelected([]);
    setAltQuery(null);
  };
  const toggle = (type: string) =>
    setSelected((s) => (s.includes(type) ? s.filter((t) => t !== type) : s.length >= MAX_COMPARE ? s : [...s, type]));

  const kindStatus = status.data?.kinds.find((k) => k.kind === kind);
  const loadingCatalog =
    kindStatus?.state === "loading" ||
    (isApiError(facets.error) && facets.error.code === "catalog_loading") ||
    (facets.isFetching && !facets.data && facets.failureCount > 0);
  const catalogError =
    facets.isError && !(isApiError(facets.error) && facets.error.code === "catalog_loading") ? facets.error : null;
  const meta: CatalogMeta | undefined = instances.data ?? facets.data;

  return (
    <div className="space-y-4">
      <Frame
        crumbs={[workspaceSlug, "cloud", "Compare & plan"]}
        right={
          <div className="flex items-center gap-2">
            {meta && <Meta parts={[`catalogue ${relativeTime(meta.fetchedAt)}`, "USD list prices"]} />}
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={refresh.isPending || kindStatus?.state === "loading"}
              onClick={() => refresh.mutate(kind)}
              title="Re-download the reference catalogue (admin)"
            >
              {refresh.isPending || kindStatus?.state === "loading" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              Refresh catalogue
            </Button>
          </div>
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <FilterChips options={KIND_OPTIONS} value={kind} onChange={switchKind} />
        <div className="space-y-3 p-3 sm:p-4">
          <Notice tone="info">
            Reference list prices from Vantage, <span className="font-medium">not your billed cost</span>. Your real
            spend — with credits, discounts and commitments — is on the Costs tab.
            {meta && (
              <span className="block text-muted-foreground">
                Catalogue downloaded {relativeTime(meta.fetchedAt)}
                {meta.sourceLastModified && <> · feed published {new Date(meta.sourceLastModified).toLocaleDateString()}</>}
                {" "}· Vantage does not guarantee it is current — review before changing anything.
              </span>
            )}
          </Notice>
          {refresh.isError && (
            <Notice tone="error">
              {isApiError(refresh.error) && refresh.error.status === 403
                ? "Only a workspace admin can re-download the catalogue."
                : String((refresh.error as Error)?.message ?? refresh.error)}
            </Notice>
          )}

          {loadingCatalog ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Downloading the reference catalogue on the server — this takes a moment the first time.
            </div>
          ) : catalogError ? (
            <Notice tone="error">
              {isApiError(catalogError) && catalogError.code === "catalog_disabled"
                ? "The reference catalogue is turned off on this deployment (CLOUD_CATALOG_ENABLED)."
                : (catalogError as Error).message}
            </Notice>
          ) : (
            facets.data && (
              <>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Region">
                    <Select value={region} onValueChange={(v) => setRegion(v ?? "")}>
                      <SelectTrigger className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {facets.data.regions.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={kind === "rds" ? "Engine" : "Operating system"}>
                    <Select value={effVariant} onValueChange={(v) => setVariant(v ?? "")}>
                      <SelectTrigger className="w-48">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {facets.data.variants.map((v) => (
                          <SelectItem key={v} value={v}>
                            {v.replace(":multi_az", " · Multi-AZ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Architecture">
                    <Select value={arch} onValueChange={(v) => setArch(v ?? "any")}>
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Any</SelectItem>
                        <SelectItem value="x86">x86</SelectItem>
                        <SelectItem value="arm">ARM</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Min vCPU">
                    <Input className="w-20" inputMode="numeric" value={minVcpu} onChange={(e) => setMinVcpu(e.target.value.replace(/\D/g, ""))} />
                  </Field>
                  <Field label="Min memory (GiB)">
                    <Input className="w-24" inputMode="decimal" value={minMem} onChange={(e) => setMinMem(e.target.value.replace(/[^\d.]/g, ""))} />
                  </Field>
                  <Field label="Search">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input className="w-40 pl-7" placeholder="m7g, r6i…" value={qText} onChange={(e) => setQText(e.target.value)} />
                    </div>
                  </Field>
                  <label className="flex h-8 items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" checked={currentOnly} onChange={(e) => setCurrentOnly(e.target.checked)} />
                    Current generation only
                  </label>
                </div>

                <YourInstances
                  kind={kind}
                  initialAccountId={initialAccountId}
                  onPick={(q) => {
                    setAltQuery(q);
                    setRegion(q.region);
                  }}
                />
              </>
            )
          )}
        </div>
      </Frame>

      {altQuery && facets.data && (
        <AlternativesPanel kind={kind} query={altQuery} onClose={() => setAltQuery(null)} onCompare={(types) => setSelected(types.slice(0, MAX_COMPARE))} />
      )}

      {selected.length > 0 && facets.data && (
        <Frame
          crumbs={["Side by side"]}
          right={
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSelected([])}>
              Clear
            </Button>
          }
        >
          {compare.data ? (
            <CompareTable rows={compare.data.items} missing={compare.data.missing} onRemove={toggle} terms={compare.data.terms} />
          ) : (
            <div className="flex h-24 items-center justify-center text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
            </div>
          )}
        </Frame>
      )}

      {facets.data && (
        <Frame
          crumbs={["Catalogue"]}
          right={
            <Meta
              parts={[
                instances.data ? `${instances.data.items.length} of ${instances.data.total} types` : "…",
                `${region} · ${effVariant.replace(":multi_az", " Multi-AZ")}`,
                `${selected.length}/${MAX_COMPARE} selected`,
              ]}
            />
          }
          bodyClassName="space-y-0 p-0 sm:p-0"
        >
          {instances.isLoading ? (
            <div className="flex h-32 items-center justify-center text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
            </div>
          ) : !instances.data || instances.data.items.length === 0 ? (
            <EmptyState icon={<Server />} title="No priced types match" description="Widen the filters, or pick another region." />
          ) : (
            <CatalogTable rows={instances.data.items} selected={selected} onToggle={toggle} terms={instances.data.terms} />
          )}
        </Frame>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

function CatalogTable({
  rows,
  selected,
  onToggle,
  terms,
}: {
  rows: CatalogRow[];
  selected: string[];
  onToggle: (type: string) => void;
  terms: CatalogTerms;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="w-10 px-3 py-2" />
            <th className="px-2 py-2 font-normal">Type</th>
            <th className="px-2 py-2 text-right font-normal">vCPU</th>
            <th className="px-2 py-2 text-right font-normal">Memory</th>
            <th className="px-2 py-2 font-normal">Architecture</th>
            <th className="px-2 py-2 font-normal">Network</th>
            <th className="px-2 py-2 text-right font-normal">{terms.onDemand} /mo</th>
            {terms.commit1y && (
              <th className="px-2 py-2 text-right font-normal" title={terms.commit1y}>
                1-year commitment /mo
              </th>
            )}
            {terms.spot && <th className="px-3 py-2 text-right font-normal">{terms.spot} /mo</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const on = selected.includes(r.type);
            return (
              <tr key={r.type} className={cn("border-b border-border last:border-0 hover:bg-muted/40", on && "bg-muted/50")}>
                <td className="px-3 py-1.5">
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={on ? `Remove ${r.type} from comparison` : `Compare ${r.type}`}
                    onClick={() => onToggle(r.type)}
                    className={cn(
                      "flex size-4 items-center justify-center rounded-sm border",
                      on ? "border-foreground bg-foreground text-background" : "border-border-strong",
                    )}
                  >
                    {on && <Check className="size-3" />}
                  </button>
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">{r.type}</span>
                    {r.burstable && <StatusPill status="neutral">burstable</StatusPill>}
                    {r.generation === "previous" && <StatusPill status="neutral">previous gen</StatusPill>}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.family}</div>
                </td>
                <td className="px-2 py-1.5 text-right">{r.vcpu}</td>
                <td className="px-2 py-1.5 text-right">{r.memoryGb} GiB</td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground">{r.arch.join(", ") || "—"}</td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground">{r.network ?? "—"}</td>
                <td className="px-2 py-1.5 text-right text-foreground">{usd(r.monthlyOnDemand)}</td>
                {terms.commit1y && <td className="px-2 py-1.5 text-right">{usd(monthly(r.price?.commit1y))}</td>}
                {terms.spot && <td className="px-3 py-1.5 text-right">{usd(monthly(r.price?.spot))}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const specRows = (terms: CatalogTerms): Array<{ label: string; get: (r: CatalogRow) => string }> => [
  { label: "Family", get: (r) => r.family },
  { label: "vCPU", get: (r) => String(r.vcpu) },
  { label: "Memory", get: (r) => `${r.memoryGb} GiB` },
  { label: "Architecture", get: (r) => r.arch.join(", ") || "—" },
  { label: "Processor", get: (r) => r.processor ?? "—" },
  { label: "Generation", get: (r) => r.generation },
  { label: "Burstable", get: (r) => (r.burstable ? "yes — CPU credits" : "no") },
  { label: "Local storage", get: (r) => r.storage ?? "EBS only" },
  { label: "Network", get: (r) => r.network ?? "—" },
  { label: "GPU", get: (r) => String(r.gpu) },
  { label: `${terms.onDemand} /hr`, get: (r) => usd(r.price?.onDemand, 4) },
  { label: `${terms.onDemand} /mo`, get: (r) => usd(r.monthlyOnDemand) },
  ...(terms.commit1y ? [{ label: `${terms.commit1y} /mo`, get: (r: CatalogRow) => usd(monthly(r.price?.commit1y)) }] : []),
  ...(terms.commit3y ? [{ label: `${terms.commit3y} /mo`, get: (r: CatalogRow) => usd(monthly(r.price?.commit3y)) }] : []),
  ...(terms.spot ? [{ label: `${terms.spot} /mo`, get: (r: CatalogRow) => usd(monthly(r.price?.spot)) }] : []),
];

function CompareTable({
  rows,
  missing,
  onRemove,
  terms,
}: {
  rows: CatalogRow[];
  missing: string[];
  onRemove: (t: string) => void;
  terms: CatalogTerms;
}) {
  return (
    <Panel className="overflow-x-auto p-0">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border">
            <th className="w-48 px-3 py-2 text-left text-xs font-normal text-muted-foreground">Specification</th>
            {rows.map((r) => (
              <th key={r.type} className="px-3 py-2 text-left font-medium text-foreground">
                <span className="inline-flex items-center gap-1">
                  {r.type}
                  <button type="button" aria-label={`Remove ${r.type}`} onClick={() => onRemove(r.type)} className="text-muted-foreground hover:text-foreground">
                    <X className="size-3" />
                  </button>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {specRows(terms).map((s) => (
            <tr key={s.label} className="border-b border-border last:border-0">
              <td className="px-3 py-1.5 text-xs text-muted-foreground">{s.label}</td>
              {rows.map((r) => (
                <td key={r.type} className="px-3 py-1.5">
                  {s.get(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {missing.length > 0 && <p className="px-3 py-2 text-xs text-muted-foreground">Not in the catalogue: {missing.join(", ")}</p>}
    </Panel>
  );
}

// --- the account's own instances ---------------------------------------------

function instanceTypeOf(kind: CatalogKind, r: CloudResource): string | null {
  const v = (r.metadata ?? {})[KIND_SOURCE[kind].typeKey];
  return typeof v === "string" && v ? v : null;
}

function YourInstances({
  kind,
  initialAccountId,
  onPick,
}: {
  kind: CatalogKind;
  initialAccountId?: string;
  onPick: (q: AltPick) => void;
}) {
  const src = KIND_SOURCE[kind];
  const accountsQ = useCloudAccounts({ provider: src.provider });
  const accounts = accountsQ.data?.items ?? [];
  const [selId, setSelId] = useState("");
  const preferredId = accounts.find((a) => a.id === initialAccountId)?.id;
  const accountId = selId || preferredId || accounts[0]?.id || "";
  const resources = useCloudResources(accountId, { type: kind === "rds" ? "database" : "compute" });
  const own = useMemo(
    () =>
      (resources.data?.items ?? [])
        .filter((r) => (r.metadata?.service as string | undefined) === src.service)
        .map((r) => ({ r, type: instanceTypeOf(kind, r) }))
        .filter((x): x is { r: CloudResource; type: string } => !!x.type),
    [resources.data, kind, src.service],
  );

  if (accountsQ.isLoading) return null;
  if (accounts.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Connect {src.provider === "aws" ? "an AWS" : src.provider === "azure" ? "an Azure" : "a GCP"} account to compare the{" "}
        {src.label} it runs. DigitalOcean, Linode, Hetzner and Vultr have no reference catalogue — comparison is unavailable for them.
      </p>
    );
  }
  return (
    <Panel
      title="Your instances"
      description={`${src.label} in the selected account — pick one to see alternatives`}
      icon={<Scale />}
      meta={accounts.length > 1 && <AccountPicker accounts={accounts} selectedId={accountId} onSelect={setSelId} />}
      className="shadow-none"
    >
      {resources.isLoading ? (
        <div className="flex h-12 items-center text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : resources.isError ? (
        <Notice tone="error">{(resources.error as Error).message}</Notice>
      ) : own.length === 0 ? (
        <p className="text-xs text-muted-foreground">No {src.label} in this account.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {own.slice(0, 40).map(({ r, type }) => (
            <button
              key={r.id}
              type="button"
              onClick={() =>
                onPick({
                  label: r.name,
                  type,
                  // the server maps an Azure location or a zone onto the catalogue's region
                  region: kind === "azure" ? (r.region ?? "") : toRegion(r.region),
                  ...(kind === "rds"
                    ? { engine: String(r.metadata?.engine ?? ""), multiAz: r.metadata?.multiAz ? "true" : "false" }
                    : {}),
                  resourceId: r.id,
                  accountId,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs hover:border-border-strong"
            >
              <span className="max-w-[160px] truncate text-foreground">{r.name}</span>
              <span className="text-muted-foreground">{type}</span>
              <span className="text-muted-foreground">{toRegion(r.region)}</span>
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}

function AlternativesPanel({
  kind,
  query,
  onClose,
  onCompare,
}: {
  kind: CatalogKind;
  query: AltPick;
  onClose: () => void;
  onCompare: (types: string[]) => void;
}) {
  const [useObserved, setUseObserved] = useState(false);
  // Peak of 1-hour CPU averages over a week, from the provider's own platform
  // metric (CloudWatch · Azure Monitor · Cloud Monitoring). Memory is not
  // published without an in-guest agent, so it is never guessed.
  const metrics = useObservedCpu(
    query.accountId ?? "",
    { resourceId: query.resourceId ?? "", range: "7d", ...(kind === "ec2" || kind === "rds" ? { service: kind } : {}) },
    useObserved && !!query.accountId && !!query.resourceId,
  );
  const cpuPeak = metrics.data?.peakPct ?? undefined;
  const { label, resourceId: _r, accountId: _a, ...base } = query;
  const alt = useCatalogAlternatives(kind, {
    ...base,
    ...(useObserved && cpuPeak != null ? { cpuPeakPct: Math.round(cpuPeak * 10) / 10 } : {}),
  });

  return (
    <Frame
      crumbs={["Alternatives", `${label} · ${query.type}`]}
      right={
        <Button variant="ghost" size="icon" className="size-7" aria-label="Close alternatives" onClick={onClose}>
          <X className="size-4" />
        </Button>
      }
    >
      {alt.isLoading ? (
        <div className="flex h-24 items-center justify-center text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : alt.isError ? (
        <Notice tone="error">{(alt.error as Error).message}</Notice>
      ) : (
        alt.data && (
          <div className="space-y-3">
            <Panel>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-sm text-foreground">
                    <span className="font-medium">{alt.data.current.type}</span> · {alt.data.current.vcpu} vCPU ·{" "}
                    {alt.data.current.memoryGb} GiB · {alt.data.region} · {alt.data.variant.replace(":multi_az", " Multi-AZ")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    List price {usd(alt.data.current.monthlyOnDemand)}/month {alt.data.terms.onDemand.toLowerCase()} — reference only, not your bill.
                  </p>
                </div>
                {query.accountId && query.resourceId && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" checked={useObserved} onChange={(e) => setUseObserved(e.target.checked)} />
                    Use observed CPU ({KIND_SOURCE[kind].cpuSource}, 7 days)
                    {useObserved && metrics.isLoading && <Loader2 className="size-3 animate-spin" />}
                    {useObserved && cpuPeak != null && <span className="text-foreground">peak {cpuPeak.toFixed(0)}%</span>}
                    {useObserved && metrics.isSuccess && cpuPeak == null && <span>no datapoints</span>}
                    {useObserved && metrics.isError && <span className="text-warn">{(metrics.error as Error).message}</span>}
                  </label>
                )}
              </div>
              {alt.data.purchaseOptions.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {alt.data.purchaseOptions.map((o) => (
                    <div key={o.option} className="rounded-md border border-border bg-elev-2 px-2.5 py-2">
                      <div className="text-xs text-muted-foreground">{o.option}</div>
                      <div className="text-sm font-medium tabular-nums text-foreground">{usd(o.monthly)}/mo</div>
                      {o.savingPct > 0 && <div className="text-xs tabular-nums text-ok">−{o.savingPct}% vs on-demand</div>}
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            {alt.data.alternatives.length === 0 ? (
              <p className="text-sm text-muted-foreground">No cheaper type at least this size is sold here.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {alt.data.alternatives.map((a) => (
                  <li key={a.row.type} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-sm">
                        <span className="font-medium text-foreground">{a.row.type}</span>
                        <span className="text-muted-foreground">
                          {a.row.vcpu} vCPU · {a.row.memoryGb} GiB
                        </span>
                        <StatusPill status={a.relation === "equivalent" ? "info" : "warn"}>
                          {a.relation === "equivalent" ? "same size or larger" : "smaller — fits observed use"}
                        </StatusPill>
                      </div>
                      {a.tradeoffs.length === 0 ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">No trade-off found in the specifications.</p>
                      ) : (
                        <ul className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                          {a.tradeoffs.map((t) => (
                            <li key={t}>· {t}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-sm text-foreground">{usd(a.row.monthlyOnDemand)}/mo</div>
                      <div className="text-xs text-ok">
                        −{usd(a.monthlySaving)} ({a.savingPct}%)
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {alt.data.notes.map((n) => (
              <p key={n} className="text-xs text-muted-foreground">
                {n}
              </p>
            ))}
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={alt.data.alternatives.length === 0}
                onClick={() => onCompare([alt.data!.current.type, ...alt.data!.alternatives.slice(0, MAX_COMPARE - 1).map((a) => a.row.type)])}
              >
                Compare side by side
              </Button>
            </div>
          </div>
        )
      )}
    </Frame>
  );
}
