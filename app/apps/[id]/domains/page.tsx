"use client";

// PLAN_6 A5 §17 — domains and SSL.
//
// The whole screen answers two questions: "what record do I publish?" and "is it
// working yet?". The second one answers itself — a background check polls DNS
// and flips the badge — so the user never has to press anything after adding.
//
// Two ways to publish: `manual` prints the record, `cloudflare` writes it into
// the zone through the workspace's own cloud account. Nothing else about DNS is
// invented here; the certificate comes from cert-manager, and when cert-manager
// is not installed the page says exactly that instead of showing a pending spinner
// forever.

import { use, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Frame, Meta, Pill, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { AppDomainStrip } from "@/components/cloudflare/AppDomainStrip";
import {
  useAppDomains,
  useApplication,
  useCreateAppDomain,
  useDeleteAppDomain,
  useVerifyAppDomain,
} from "@/hooks/api/useApplications";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { isApiError } from "@/lib/api";
import type { AcmeState, AppDomain, DomainProvider, DomainStatus } from "@/lib/api/endpoints/applications";
import { ChangeDomain } from "@/components/apps/AppDomainsCard";
import { cn } from "@/lib/utils";

const STATUS_META: Record<DomainStatus, { label: string; status: Status }> = {
  active: { label: "live", status: "ok" },
  pending: { label: "waiting for DNS", status: "warn" },
  error: { label: "not resolving", status: "error" },
};

const SSL_META: Record<AcmeState, { label: string; status: Status }> = {
  issued: { label: "SSL active", status: "ok" },
  pending: { label: "SSL issuing", status: "warn" },
  failed: { label: "SSL failed", status: "error" },
  none: { label: "SSL not started", status: "neutral" },
  unsupported: { label: "SSL not available", status: "neutral" },
};

export default function ApplicationDomainsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const domainsQuery = useAppDomains(id);
  const items = domainsQuery.data?.items ?? [];

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <AddDomainCard
        appId={id}
        appName={appQuery.data?.name ?? "application"}
        environments={appQuery.data?.environments ?? []}
      />

      <Frame
        crumbs={[appQuery.data?.name ?? "application", "domains"]}
        right={
          items.length > 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {items.length} {items.length === 1 ? "hostname" : "hostnames"}
            </span>
          ) : undefined
        }
      >
        <p className="text-[13px] text-muted-foreground">
          Each hostname is checked in the background until it resolves here — nothing to press.
        </p>
        <QueryState
          isLoading={domainsQuery.isLoading}
          isError={domainsQuery.isError}
          error={domainsQuery.error}
          isEmpty={items.length === 0}
          emptyIcon={Globe}
          emptyTitle="No domains yet"
          emptyText="Add a hostname above and we will show you the DNS record to publish."
          className="py-10"
        >
          <div className="space-y-3">
            {items.map((domain) => (
              <DomainRow key={domain.id} appId={id} domain={domain} />
            ))}
          </div>
        </QueryState>
      </Frame>
    </div>
  );
}

function AddDomainCard({
  appId,
  appName,
  environments,
}: {
  appId: string;
  appName: string;
  environments: { id: string; name: string; slot: string }[];
}) {
  const [domain, setDomain] = useState("");
  const [environmentId, setEnvironmentId] = useState<string>("");
  const [provider, setProvider] = useState<DomainProvider>("manual");
  const [cloudAccountId, setCloudAccountId] = useState<string>("");
  const create = useCreateAppDomain();
  // only Cloudflare can publish a record for the user today; other providers
  // stay on the manual path rather than being offered and then failing
  const accounts = useCloudAccounts({ provider: "cloudflare" });
  const cloudflareAccounts = accounts.data?.items ?? [];

  const submit = () => {
    create.mutate(
      {
        id: appId,
        body: {
          domain: domain.trim(),
          environmentId: environmentId || undefined,
          provider,
          cloudAccountId: provider === "cloudflare" ? cloudAccountId : null,
        },
      },
      {
        onSuccess: (created) => {
          setDomain("");
          toast.success(
            created.record
              ? `${created.domain} added — publish the DNS record below`
              : `${created.domain} added — the record was published for you`,
          );
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add the domain"),
      },
    );
  };

  return (
    <Frame crumbs={[appName, "domains", "add"]}>
      <div>
        <p className="text-xs font-medium text-foreground">Add a domain</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">Point a hostname you own at this application</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Domain</Label>
          <Input
            value={domain}
            placeholder="api.mycompany.com"
            className="w-64 tabular-nums text-xs"
            onChange={(e) => setDomain(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Environment</Label>
          <Select value={environmentId} onValueChange={(v) => setEnvironmentId(v ?? "")}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder="Production" />
            </SelectTrigger>
            <SelectContent>
              {environments.map((env) => (
                <SelectItem key={env.id} value={env.id}>
                  {env.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">DNS</Label>
          <Select value={provider} onValueChange={(v) => setProvider((v ?? "manual") as DomainProvider)}>
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">I&apos;ll add the record myself</SelectItem>
              <SelectItem value="cloudflare">Cloudflare — add it for me</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {provider === "cloudflare" && (
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Cloudflare account</Label>
            <Select value={cloudAccountId} onValueChange={(v) => setCloudAccountId(v ?? "")}>
              <SelectTrigger className="w-52">
                <SelectValue placeholder="Pick an account" />
              </SelectTrigger>
              <SelectContent>
                {cloudflareAccounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Button
          disabled={!domain.trim() || create.isPending || (provider === "cloudflare" && !cloudAccountId)}
          onClick={submit}
        >
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Add domain
        </Button>
      </div>

      {provider === "cloudflare" && cloudflareAccounts.length === 0 && !accounts.isLoading && (
        <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          No Cloudflare account is connected.{" "}
          <Link href="/settings" className="underline">
            Connect one
          </Link>{" "}
          or publish the record yourself.
        </p>
      )}
    </Frame>
  );
}

function DomainRow({ appId, domain }: { appId: string; domain: AppDomain }) {
  const [copied, setCopied] = useState(false);
  const verify = useVerifyAppDomain();
  const remove = useDeleteAppDomain();
  const status = STATUS_META[domain.status];
  const ssl = SSL_META[domain.acmeState];

  const copyValue = async (value: string) => {
    await navigator.clipboard.writeText(value).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`https://${domain.domain}`}
            target="_blank"
            rel="noreferrer"
            className="text-[13px] tabular-nums text-foreground hover:underline"
          >
            {domain.domain}
          </a>
          <StatusPill status={status.status}>{status.label}</StatusPill>
          <StatusPill status={ssl.status} className="gap-1">
            <ShieldCheck className="size-3" />
            {ssl.label}
          </StatusPill>
          {domain.provider === "cloudflare" && <Pill className="text-[11px]">cloudflare</Pill>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ChangeDomain appId={appId} domain={domain} />
          <Button
            variant="outline"
            size="xs"
            disabled={verify.isPending}
            onClick={() =>
              verify.mutate(
                { id: appId, domainId: domain.id },
                {
                  onSuccess: (updated) =>
                    updated.status === "active"
                      ? toast.success(`${updated.domain} resolves here`)
                      : toast.info(updated.lastError ?? "Still waiting for DNS"),
                  onError: (err) => toast.error(isApiError(err) ? err.message : "Check failed"),
                },
              )
            }
          >
            {verify.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Check now
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="text-fg-subtle hover:text-error"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(
                { id: appId, domainId: domain.id },
                {
                  onSuccess: () => toast.success(`${domain.domain} removed`),
                  onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the domain"),
                },
              )
            }
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* CLOUDFLARE C5 — the edge half of this hostname, from the binding the
          app already stored. Renders nothing for a manual domain. */}
      {domain.provider === "cloudflare" && <AppDomainStrip domain={domain} />}

      {/* §17 — the record to publish, in the shape a DNS panel asks for */}
      {domain.record && domain.status !== "active" && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-2.5 text-xs">
          <span className="text-fg-subtle">Add this record:</span>
          <Pill className="text-[11px]">{domain.record.type}</Pill>
          <span className="text-muted-foreground">{domain.record.name}</span>
          <span className="text-fg-subtle">→</span>
          <span className="text-foreground">{domain.record.value}</span>
          <Button variant="ghost" size="icon" onClick={() => copyValue(domain.record!.value)}>
            {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        </div>
      )}

      <Meta
        parts={[
          domain.target && (
            <>
              points at <span className="text-muted-foreground">{domain.target}</span>
            </>
          ),
          domain.certExpiresAt && `certificate renews ${new Date(domain.certExpiresAt).toLocaleDateString()}`,
          domain.lastCheckAt && `checked ${new Date(domain.lastCheckAt).toLocaleTimeString()}`,
        ]}
        className="block"
      />

      {domain.lastError && (
        <p
          className={cn(
            "flex items-start gap-1.5 rounded-md px-2.5 py-2 text-xs",
            domain.status === "active" ? "bg-elev-3 text-muted-foreground" : "bg-warn/12 text-warn",
          )}
        >
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {domain.lastError}
        </p>
      )}
    </div>
  );
}
