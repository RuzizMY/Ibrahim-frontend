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
//
// A hostname can be shared: `api.mycompany.com/service-a` gives this app one path
// of it and leaves the rest to other apps. Still one field — the path is typed
// where a path goes — and what the app is sent is a sentence with a Change.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AppWindow,
  Check,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  Route,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { Frame, Meta, Pill, StatusPill, type Status, confirmAction } from "@/components/ops";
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
  useApplications,
  useApplication,
  useCreateAppDomain,
  useDeleteAppDomain,
  useDetectAppDomain,
  useMoveAppDomain,
  useVerifyAppDomain,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AcmeState, AppDomain, AppEnvSlot, DomainStatus, RouteStep } from "@/lib/api/endpoints/applications";
import { ChangeDomain, domainAddress, domainEnvironment, parseDomainAddress } from "@/components/apps/AppDomainsCard";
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
  const appsQuery = useApplications({ limit: 100 });
  const domainsQuery = useAppDomains(id);
  const items = domainsQuery.data?.items ?? [];

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <AddRouteCard
        appId={id}
        appName={appQuery.data?.name ?? "application"}
        environments={appQuery.data?.environments ?? []}
        apps={appsQuery.data?.items ?? (appQuery.data ? [appQuery.data] : [])}
      />

      <Frame
        crumbs={[appQuery.data?.name ?? "application", "Routes"]}
        right={
          items.length > 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {items.length} {items.length === 1 ? "route" : "routes"}
            </span>
          ) : undefined
        }
      >
        <p className="text-[13px] text-muted-foreground">
          Each route is checked in the background from DNS to the app, so the table names the broken step.
        </p>
        <QueryState
          isLoading={domainsQuery.isLoading}
          isError={domainsQuery.isError}
          error={domainsQuery.error}
          isEmpty={items.length === 0}
          emptyIcon={Route}
          emptyTitle="No routes yet"
          emptyText="Add a route above and Ibrahim will create the Kubernetes Service and Ingress behind it."
          className="py-10"
        >
          <div className="space-y-3">
            {items.map((domain) => (
              <DomainRow key={domain.id} appId={id} domain={domain} environments={appQuery.data?.environments ?? []} />
            ))}
          </div>
        </QueryState>
      </Frame>
    </div>
  );
}

// One field. Which environment and who publishes the DNS record are both things
// the platform already knows, so they are stated as sentences with a Change,
// not asked as questions.
function AddRouteCard({
  appId,
  appName,
  environments,
  apps,
}: {
  appId: string;
  appName: string;
  environments: { id: string; name: string; slot: string }[];
  apps: { id: string; name: string; status?: string; serviceId?: string | null }[];
}) {
  const router = useRouter();
  const [domain, setDomain] = useState("");
  const [lookup, setLookup] = useState("");
  const [environmentId, setEnvironmentId] = useState<string>("");
  // the one override: publish it myself even though the platform could
  const [byHand, setByHand] = useState(false);
  // only asked when there is a path: most apps serve /users, not /service-a/users
  const [keepPath, setKeepPath] = useState(false);
  const create = useCreateAppDomain();

  const address = parseDomainAddress(domain);
  // DNS knows hostnames only, so the lookup is by host whatever path follows it
  const typed = address.host;
  const pathPrefix = address.pathPrefix;
  const valid = address.valid;
  // look up after the typing stops, and never for half a hostname
  useEffect(() => {
    const timer = setTimeout(() => setLookup(valid ? typed : ""), 400);
    return () => clearTimeout(timer);
  }, [typed, valid]);
  const detect = useDetectAppDomain(appId, lookup);
  const found = lookup === typed ? detect.data : undefined;
  const automatic = found?.provider === "cloudflare" && !byHand;

  const production = environments.find((e) => e.slot === "production") ?? environments[0];
  const environment = environments.find((e) => e.id === environmentId) ?? production;
  const selectedApp = apps.find((app) => app.id === appId);

  const submit = () => {
    create.mutate(
      {
        id: appId,
        body: {
          domain: typed,
          ...(pathPrefix ? { pathPrefix, stripPrefix: !keepPath } : {}),
          environmentId: environment?.id,
          // the server looks the zone up again, so what is stored is what was done
          provider: byHand ? "manual" : "auto",
        },
      },
      {
        onSuccess: (created) => {
          setDomain("");
          setKeepPath(false);
          toast.success(
            created.provider === "cloudflare"
              ? `${domainAddress(created)} route added. The DNS record is published for you`
              : `${domainAddress(created)} route added. Create the DNS record shown below`,
          );
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add the domain"),
      },
    );
  };

  return (
    <Frame crumbs={[appName, "routes", "Add a route"]}>
      <div>
        <p className="text-xs font-medium text-foreground">Add a route</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Select the app, choose the public address, and Ibrahim wires the Service and Ingress.
        </p>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(220px,0.85fr)_minmax(260px,1fr)_auto] lg:items-end">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Target app</Label>
          <Select value={appId} onValueChange={(next) => next && next !== appId && router.push(`/apps/${next}/domains`)}>
            <SelectTrigger className="w-full">
              <SelectValue>
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <AppWindow className="size-3.5 text-fg-subtle" />
                  <span className="truncate">{selectedApp?.name ?? appName}</span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {apps.map((app) => (
                <SelectItem key={app.id} value={app.id}>
                  {app.name}
                  {!app.serviceId && <span className="text-[11px] text-fg-subtle">not deployed</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Public address</Label>
          <Input
            value={domain}
            placeholder="app.mycompany.com or app.mycompany.com/api"
            className="w-full text-xs"
            onChange={(e) => setDomain(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && valid && !create.isPending) submit();
            }}
          />
        </div>
        <Button className="cta" disabled={!valid || create.isPending} onClick={submit}>
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Add route
        </Button>
      </div>

      {domain.trim() && !valid && (
        <p className="text-[11px] text-fg-subtle">
          A name like app.mycompany.com. To share one name between apps, add a path:
          api.mycompany.com/service-a. Paths use letters, digits, dots, dashes and underscores.
        </p>
      )}

      {valid && (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            Selected target: <span className="text-foreground">{selectedApp?.name ?? appName}</span>
            {environment && (
              <>
                {" "}
                in <span className="text-foreground">{environment.name}</span>
              </>
            )}
          </p>
          {pathPrefix && (
            <p>
              Only <span className="text-foreground">{pathPrefix}</span> on {typed} comes to this app, so other
              apps can use the rest of the name.{" "}
              {keepPath ? (
                <>
                  The app is sent the path as typed, like{" "}
                  <span className="text-foreground">{pathPrefix}/users</span>.
                </>
              ) : (
                <>
                  The app is sent the path without it: {pathPrefix}/users arrives as{" "}
                  <span className="text-foreground">/users</span>.
                </>
              )}
            </p>
          )}
          {lookup !== typed || detect.isLoading ? (
            <p className="flex items-center gap-1.5 text-fg-subtle">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking who manages this domain…
            </p>
          ) : detect.isError ? (
            <p>
              Could not check your connected DNS accounts. You can still add it and create the DNS record
              yourself.
            </p>
          ) : automatic ? (
            <p>
              <span className="text-foreground">{found!.zone}</span> is on your Cloudflare
              {found!.accountName ? ` (${found!.accountName})` : ""}. The DNS record is added for you.
            </p>
          ) : found?.provider === "cloudflare" ? (
            <p>You will create the DNS record yourself. It is shown after you add the domain.</p>
          ) : (
            <p>
              This domain is not on a connected Cloudflare account, so you create one DNS record at your
              provider. It is shown after you add the domain.{" "}
              <Link href="/settings" className="underline">
                Connect Cloudflare
              </Link>{" "}
              to skip this.
            </p>
          )}
          {found?.unreadable.map((u) => (
            <p key={u.name} className="text-warn">
              Could not ask Cloudflare account {u.name}: {u.reason}
            </p>
          ))}
        </div>
      )}

      {valid && (
        <div className="grid gap-3 rounded-lg border border-border bg-elev-2 p-3 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Environment</Label>
            <Select value={environment?.id ?? ""} onValueChange={(v) => setEnvironmentId(v ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue>{environment?.name}</SelectValue>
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
            <Label className="text-[11px] font-normal text-fg-subtle">DNS record</Label>
            <Select value={byHand ? "manual" : "auto"} onValueChange={(v) => setByHand(v === "manual")}>
              <SelectTrigger className="w-full">
                <SelectValue>{byHand ? "I\u2019ll add it myself" : "Add it for me when possible"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Add it for me when possible</SelectItem>
                <SelectItem value="manual">I&apos;ll add it myself</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {pathPrefix && (
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Path sent to the app</Label>
              <Select value={keepPath ? "keep" : "strip"} onValueChange={(v) => setKeepPath(v === "keep")}>
                <SelectTrigger className="w-full">
                  <SelectValue>{keepPath ? `Keep ${pathPrefix}` : `Remove ${pathPrefix}`}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="strip">Remove {pathPrefix}</SelectItem>
                  <SelectItem value="keep">Keep {pathPrefix}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}
    </Frame>
  );
}

const STEP_ORDER: RouteStep["name"][] = ["dns", "ingress", "service", "app"];
const STEP_LABEL: Record<RouteStep["name"], string> = { dns: "DNS", ingress: "Ingress", service: "Service", app: "App" };

function DomainRow({
  appId,
  domain,
  environments,
}: {
  appId: string;
  domain: AppDomain;
  environments: { id: string; name: string; slot: AppEnvSlot }[];
}) {
  const env = domainEnvironment(domain, environments);
  const [copied, setCopied] = useState(false);
  const verify = useVerifyAppDomain();
  const remove = useDeleteAppDomain();
  const move = useMoveAppDomain();
  const status = STATUS_META[domain.status];
  const ssl = SSL_META[domain.acmeState];
  const address = domainAddress(domain);
  // Each hop is the server's own verdict from the last check. Before there is
  // one, only DNS is known (from the status) and nothing is claimed for the rest.
  const steps: RouteStep[] =
    domain.steps && domain.steps.length > 0
      ? domain.steps
      : [
          {
            name: "dns",
            state: domain.status === "active" ? "ok" : "fail",
            message: domain.status === "active" ? "Resolves here" : (domain.lastError ?? "Not resolving here yet"),
          },
        ];
  const broken = steps.filter((step) => step.state !== "ok");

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
            href={`https://${address}`}
            target="_blank"
            rel="noreferrer"
            className="text-[13px] tabular-nums text-foreground hover:underline"
          >
            {address}
          </a>
          {env && environments.length > 1 ? (
            // which environment answers on this hostname — moving it rewrites the Ingresses
            <Select
              value={env.id}
              onValueChange={(v) => {
                if (!v || v === env.id) return;
                const to = environments.find((e) => e.id === v);
                move.mutate(
                  { id: appId, domainId: domain.id, environmentId: v },
                  {
                    onSuccess: () => toast.success(`${address} now serves ${to?.name ?? "that environment"}`),
                    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not move the domain"),
                  },
                );
              }}
            >
              <SelectTrigger size="sm" className="h-6 w-auto gap-1 text-[11px]" disabled={move.isPending}>
                {move.isPending && <Loader2 className="size-3 animate-spin" />}
                <SelectValue>{env.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {environments.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            env && (
              <Pill className="text-[11px]" title={`Serves the ${env.name} environment`}>
                {env.name}
              </Pill>
            )
          )}
          <StatusPill status={status.status}>{status.label}</StatusPill>
          <StatusPill status={ssl.status} className="gap-1">
            <ShieldCheck className="size-3" />
            {ssl.label}
          </StatusPill>
          {domain.provider === "cloudflare" && <Pill className="text-[11px]">cloudflare</Pill>}
          {domain.pathPrefix && (
            <Pill className="text-[11px]">{domain.stripPrefix ? "path removed" : "path kept"}</Pill>
          )}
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
                      ? toast.success(`${domainAddress(updated)} resolves here`)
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
            onClick={async () => {
              if (
                !(await confirmAction({
                  title: `Remove ${address}?`,
                  description: "The application stops answering on this address.",
                  confirmLabel: "Remove domain",
                  tone: "danger",
                  typed: domain.domain,
                }))
              )
                return;
              remove.mutate(
                { id: appId, domainId: domain.id },
                {
                  onSuccess: () => toast.success(`${address} removed`),
                  onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the domain"),
                },
              );
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-2 rounded-md border border-border bg-card p-2.5 text-xs">
        <div className="grid gap-2 sm:grid-cols-4">
          {STEP_ORDER.map((name, index) => {
            const step = steps.find((s) => s.name === name);
            return (
              <div key={name} className="flex min-w-0 items-center gap-2" title={step?.message}>
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border",
                    step?.state === "ok"
                      ? "border-ok/40 bg-ok/10 text-ok"
                      : step?.state === "fail"
                        ? "border-error/40 bg-error/10 text-error"
                        : "border-border bg-elev-2 text-fg-subtle",
                  )}
                >
                  {step?.state === "ok" ? (
                    <Check className="size-3" />
                  ) : step?.state === "fail" ? (
                    <X className="size-3" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className={cn("truncate", step?.state === "fail" ? "text-foreground" : "text-muted-foreground")}>
                  {STEP_LABEL[name]}
                </span>
                {step?.state === "unknown" && <span className="text-fg-subtle">not checked</span>}
              </div>
            );
          })}
        </div>
        {/* the broken hops, in the order a request meets them — the first is the one to fix */}
        {broken.map((step) => (
          <p key={step.name} className={cn("flex gap-1.5", step.state === "fail" ? "text-error" : "text-fg-subtle")}>
            <span className="shrink-0">{STEP_LABEL[step.name]}:</span>
            <span className="min-w-0 break-words">{step.message}</span>
          </p>
        ))}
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
          <>
            route to <span className="text-muted-foreground">{env?.name ?? "production"}</span>
          </>,
          domain.target && (
            <>
              points at <span className="text-muted-foreground">{domain.target}</span>
            </>
          ),
          domain.pathPrefix &&
            (domain.stripPrefix
              ? `${domain.pathPrefix}/… reaches the app as /…`
              : `the app is sent ${domain.pathPrefix}/… as typed`),
          domain.certExpiresAt && `certificate renews ${new Date(domain.certExpiresAt).toLocaleDateString()}`,
          domain.lastCheckAt && `checked ${new Date(domain.lastCheckAt).toLocaleTimeString()}`,
        ]}
        className="block"
      />

      {/* the hop list above already says it when the error is a hop's own message */}
      {domain.lastError && !broken.some((step) => domain.lastError!.endsWith(step.message)) && (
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
