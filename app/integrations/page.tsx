"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  Eyebrow,
  Frame,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  Panel,
  Pill,
  StatusDot,
  StatusPill,
  type Status,
} from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Boxes,
  CreditCard,
  Database,
  Github,
  KeyRound,
  Landmark,
  LayoutGrid,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Phone,
  Plug,
  Rocket,
  Search,
  Send,
  Table2,
  Trash2,
  ArrowUpCircle,
  Webhook,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import {
  useAppCatalog,
  useAppInstalls,
  useInstallApp,
  useUpgradeApp,
  useUninstallApp,
} from "@/hooks/api/useApps";
import { useDataSources } from "@/hooks/api/useDataSources";
import type { CatalogApp, AppInstall, AppEndpoint } from "@/lib/api/endpoints/apps";
import { FineractServerDialog } from "@/components/integrations/FineractServerDialog";
import { StacksPanel } from "@/components/integrations/StacksPanel";
import { thirdPartyApps, type ThirdPartyApp } from "@/lib/integrations";
import { isSqlSourceType, sqlDialectOf } from "@/lib/sql-introspect";

// ─── Icon maps ──────────────────────────────────────────────────────────────

const CATEGORY_ICON: Record<string, React.ElementType> = {
  finance: Landmark,
  crm: MessageSquare,
  commerce: Package,
  support: MessageCircle,
};

const THIRD_PARTY_ICON: Record<string, React.ElementType> = {
  slack: MessageSquare,
  stripe: CreditCard,
  github: Github,
  telegram: Send,
  twilio: Phone,
  sendgrid: Mail,
  salesforce: Database,
  whatsapp: MessageCircle,
};

const INSTALL_STATUS_TONE: Record<AppInstall["status"], Status> = {
  installed: "ok",
  installing: "deploy",
  failed: "error",
  removed: "neutral",
};

/** Neutral icon tile on a marketplace card: subtle until hovered, then brand. */
function IconTile({ icon: Icon }: { icon: React.ElementType }) {
  return (
    <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
      <Icon className="size-4 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
    </div>
  );
}

/** Card head: icon tile, name + subtitle, optional state chip on the right. */
function CardHead({
  icon,
  title,
  subtitle,
  chip,
}: {
  icon: React.ElementType;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  chip?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <IconTile icon={icon} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{title}</p>
          {subtitle != null && <p className="truncate text-[11px] tabular-nums text-fg-subtle">{subtitle}</p>}
        </div>
      </div>
      {chip}
    </div>
  );
}

// GlowCard wraps its children in one `.relative` div; stretch it so the card's
// action row can sit on the bottom edge in a grid of unequal descriptions.
const CARD_CLASS =
  "flex h-full flex-col p-4 [&>div.relative]:flex [&>div.relative]:flex-1 [&>div.relative]:flex-col [&>div.relative]:gap-3.5";

// ─── Page ───────────────────────────────────────────────────────────────────

export default function ApplicationsPage() {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("store");
  const [connected, setConnected] = useState<Record<string, boolean>>({});
  const [installApp, setInstallApp] = useState<CatalogApp | null>(null);
  const [fineractServerOpen, setFineractServerOpen] = useState(false);
  const [connectApp, setConnectApp] = useState<ThirdPartyApp | null>(null);

  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const catalog = useAppCatalog();
  const installsQuery = useAppInstalls();

  const apps = catalog.data?.apps ?? [];
  const installs = (installsQuery.data?.items ?? []).filter((i) => i.status !== "removed");
  const activeCount = installs.length;

  const q = search.toLowerCase();
  const filteredApps = apps.filter(
    (a) => a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q),
  );
  const filteredThirdParty = thirdPartyApps.filter(
    (a) => a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q),
  );

  const isInstalled = (appId: string) => installs.some((i) => i.appId === appId);
  const connectedCount = Object.values(connected).filter(Boolean).length;
  const failedCount = installs.filter((i) => i.status === "failed").length;

  const crumbs = (leaf: string) => [workspace?.slug ?? "workspace", "marketplace", leaf];
  const shown = (visible: number, total: number, noun: string) =>
    visible === total ? `${total} ${noun}` : `${visible} of ${total} shown`;

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>platform · marketplace</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Marketplace</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Install open-source integrations such as Apache Fineract core banking, or connect
            third-party services. For software you deploy yourself, see My Apps.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            placeholder="Search applications…"
            className="h-8 pl-7 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <KpiRow>
        <KpiTile label="In the catalog" value={catalog.isLoading ? "—" : apps.length} unit="apps" />
        <KpiTile
          label="Installed"
          status={activeCount > 0 ? "ok" : "neutral"}
          value={installsQuery.isLoading ? "—" : activeCount}
          hint={failedCount > 0 ? `${failedCount} failed` : undefined}
        />
        <KpiTile label="Third-party services" value={thirdPartyApps.length} />
        <KpiTile
          label="Connected"
          status={connectedCount > 0 ? "ok" : "neutral"}
          value={connectedCount}
          unit={`/ ${thirdPartyApps.length}`}
        />
      </KpiRow>

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "store")}>
        <TabsList>
          <TabsTrigger value="store">
            <LayoutGrid className="size-3.5" />
            App Store
          </TabsTrigger>
          <TabsTrigger value="stacks">
            <Boxes className="size-3.5" />
            Stacks
          </TabsTrigger>
          <TabsTrigger value="third-party">
            <Plug className="size-3.5" />
            Third-Party
          </TabsTrigger>
          <TabsTrigger value="installed">
            <Package className="size-3.5" />
            Installed
            {activeCount > 0 && (
              <span className="ml-0.5 tabular-nums text-[11px] text-fg-subtle">{activeCount}</span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── App Store ── */}
        <TabsContent value="store">
          <Frame
            crumbs={crumbs("app store")}
            right={<Meta parts={[shown(filteredApps.length, apps.length, "apps")]} />}
          >
            <QueryState
              isLoading={catalog.isLoading}
              isError={catalog.isError}
              error={catalog.error}
              isEmpty={filteredApps.length === 0}
              onRetry={() => catalog.refetch()}
              emptyIcon={LayoutGrid}
              emptyTitle="No apps in the catalog"
            >
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filteredApps.map((app) => {
                  const Icon = CATEGORY_ICON[app.category.toLowerCase()] ?? Package;
                  const installedFlag = isInstalled(app.id);
                  return (
                    <GlowCard key={app.id} className={CARD_CLASS}>
                      <CardHead
                        icon={Icon}
                        title={app.name}
                        subtitle={app.category}
                        chip={
                          installedFlag && (
                            <StatusPill status="ok" className="w-[74px] justify-center">
                              installed
                            </StatusPill>
                          )
                        }
                      />
                      <p className="flex-1 text-[13px] text-muted-foreground">{app.description}</p>
                      <div className="flex items-center gap-3 tabular-nums text-[11px] text-fg-subtle">
                        <span className="flex items-center gap-1">
                          <Table2 className="size-3" />
                          {app.tables.length} tables
                        </span>
                        <span className="flex items-center gap-1">
                          <Webhook className="size-3" />
                          {(app.endpoints ?? []).length} endpoints
                        </span>
                        <span>v{app.version}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant={installedFlag ? "outline" : "default"}
                          size="sm"
                          className="flex-1"
                          onClick={() => setInstallApp(app)}
                        >
                          {installedFlag ? "View & Reinstall" : "View & Install"}
                        </Button>
                        {(app.installOptions ?? []).some((o) => o.kind === "fleet_agent") && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => setFineractServerOpen(true)}
                          >
                            <Rocket className="size-3.5" />
                            Deploy server
                          </Button>
                        )}
                      </div>
                    </GlowCard>
                  );
                })}
              </div>
            </QueryState>
          </Frame>
        </TabsContent>

        {/* ── Container stacks: compose bundles on a Docker-only host ── */}
        <TabsContent value="stacks">
          <StacksPanel crumbs={crumbs("stacks")} search={search} />
        </TabsContent>

        {/* ── Third-Party ── */}
        <TabsContent value="third-party">
          <Frame
            crumbs={crumbs("third-party")}
            right={<Meta parts={[shown(filteredThirdParty.length, thirdPartyApps.length, "services")]} />}
          >
            {filteredThirdParty.length === 0 ? (
              <EmptyState icon={<Plug />} title="Nothing matches that search" />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filteredThirdParty.map((app) => {
                  const Icon = THIRD_PARTY_ICON[app.id] ?? Plug;
                  const isConnected = !!connected[app.id];
                  return (
                    <GlowCard key={app.id} className={CARD_CLASS}>
                      <CardHead
                        icon={Icon}
                        title={app.name}
                        subtitle={app.category}
                        chip={
                          <StatusPill
                            status={isConnected ? "ok" : "neutral"}
                            className="w-[92px] justify-center"
                          >
                            {isConnected ? "connected" : "not connected"}
                          </StatusPill>
                        }
                      />
                      <p className="flex-1 text-[13px] text-muted-foreground">{app.description}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {app.capabilities.map((cap) => (
                          <Pill key={cap} className="px-2 text-[11px]">
                            {cap}
                          </Pill>
                        ))}
                      </div>
                      <Button
                        variant={isConnected ? "outline" : "default"}
                        size="sm"
                        onClick={() =>
                          isConnected
                            ? setConnected((p) => ({ ...p, [app.id]: false }))
                            : setConnectApp(app)
                        }
                      >
                        {isConnected ? "Disconnect" : "Connect"}
                      </Button>
                    </GlowCard>
                  );
                })}
              </div>
            )}
          </Frame>
        </TabsContent>

        {/* ── Installed ── */}
        <TabsContent value="installed">
          <Frame
            crumbs={crumbs("installed")}
            right={<Meta parts={[`${installs.length} installed`]} />}
          >
            <QueryState
              isLoading={installsQuery.isLoading}
              isError={installsQuery.isError}
              error={installsQuery.error}
              isEmpty={installs.length === 0}
              onRetry={() => installsQuery.refetch()}
              emptyIcon={LayoutGrid}
              emptyTitle="No applications installed"
              emptyText="Install an app from the App Store to provision its schema on one of your SQL data sources."
            >
              <div className="grid gap-3 lg:grid-cols-2">
                {installs.map((inst) => {
                  const app = apps.find((a) => a.id === inst.appId);
                  return (
                    <InstalledCard
                      key={inst.id}
                      install={inst}
                      appName={app?.name ?? inst.appId}
                      endpoints={app?.endpoints ?? []}
                    />
                  );
                })}
              </div>
            </QueryState>
          </Frame>
        </TabsContent>
      </Tabs>

      {/* Install / schema dialog */}
      {fineractServerOpen && <FineractServerDialog onClose={() => setFineractServerOpen(false)} />}

      {installApp && (
        <InstallDialog
          app={installApp}
          onClose={() => setInstallApp(null)}
          onInstalled={() => {
            setInstallApp(null);
            setTab("installed");
          }}
        />
      )}

      {/* Third-party connect dialog */}
      {connectApp && (
        <ConnectDialog
          app={connectApp}
          onClose={() => setConnectApp(null)}
          onConnected={() => setConnected((p) => ({ ...p, [connectApp.id]: true }))}
        />
      )}
    </div>
  );
}

// ─── Endpoint list (generated API routes) ────────────────────────────────────

// HTTP verbs read as state (safe read → info, create → ok, change → warn,
// destroy → error).
const METHOD_TONE: Record<string, Status> = {
  GET: "info",
  POST: "ok",
  PUT: "warn",
  PATCH: "warn",
  DELETE: "error",
};

// Renders the app's seeded endpoints. `basePath` prefixes each route (e.g.
// "/x/core_banking/") so installed cards can show the live URL; the catalog
// preview passes just the relative form.
function EndpointList({
  endpoints,
  basePath,
}: {
  endpoints: AppEndpoint[];
  basePath?: string;
}) {
  if (endpoints.length === 0) {
    return <p className="text-[11px] text-fg-subtle">This app seeds no API endpoints.</p>;
  }
  return (
    <div className="space-y-1">
      {endpoints.map((ep) => {
        const bodyParams = ep.params.filter((p) => p.in === "body");
        return (
          <div
            key={`${ep.method} ${ep.path}`}
            className="flex items-start gap-2.5 rounded-md border border-border bg-elev-2 px-2.5 py-1.5"
          >
            <StatusPill status={METHOD_TONE[ep.method] ?? "neutral"} className="w-[52px] justify-center">
              {ep.method}
            </StatusPill>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <code className="truncate font-mono text-xs text-foreground">
                  {basePath ? `${basePath}${ep.path}` : ep.path}
                </code>
                <span
                  className={cn(
                    "shrink-0 text-[11px]",
                    ep.mode === "write" ? "text-warn" : "text-fg-subtle",
                  )}
                >
                  {ep.mode}
                </span>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">{ep.summary}</p>
              {bodyParams.length > 0 && (
                <p className="truncate text-[11px] text-fg-subtle">
                  body: {bodyParams.map((p) => (p.required ? p.name : `${p.name}?`)).join(", ")}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Installed card ──────────────────────────────────────────────────────────

function InstalledCard({
  install,
  appName,
  endpoints,
}: {
  install: AppInstall;
  appName: string;
  endpoints: AppEndpoint[];
}) {
  const upgrade = useUpgradeApp();
  const uninstall = useUninstallApp();

  const handleUpgrade = async () => {
    try {
      const res = await upgrade.mutateAsync(install.id);
      toast.success(
        res.upgraded ? `Upgraded to v${res.toVersion}.` : "Already on the latest version.",
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Upgrade failed.");
    }
  };

  const handleUninstall = async () => {
    if (!window.confirm(`Uninstall ${appName}?`)) return;
    const dropSchema = window.confirm(
      `Also DROP the schema "${install.schemaName}"?\n\nOK = drop it and destroy all its data.\nCancel = keep the tables in place.`,
    );
    try {
      await uninstall.mutateAsync({ id: install.id, dropSchema });
      toast.success("Uninstalled.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Uninstall failed.");
    }
  };

  return (
    <GlowCard className={CARD_CLASS}>
      <CardHead
        icon={Package}
        title={appName}
        subtitle={
          <Meta
            parts={[
              `v${install.appVersion}`,
              install.installedAt ? `installed ${install.installedAt.slice(0, 10)}` : null,
            ]}
          />
        }
        chip={
          <StatusPill status={INSTALL_STATUS_TONE[install.status]} className="w-[74px] justify-center">
            {install.status}
          </StatusPill>
        }
      />
      {install.error && (
        <div className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
          <StatusDot status="error" className="mt-1" />
          <span className="min-w-0 break-words">{install.error}</span>
        </div>
      )}
      <div className="flex items-center gap-1.5 rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">
        <Database className="size-3.5 shrink-0 text-fg-subtle" />
        <span className="truncate">
          {install.dataSourceName} · schema <span className="text-foreground">{install.schemaName}</span>
        </span>
      </div>
      {install.status === "installed" && endpoints.length > 0 && (
        <Panel
          icon={<Webhook />}
          title="Generated API"
          meta={<code className="font-mono">/x/{install.schemaName}/</code>}
          className="p-3"
        >
          <EndpointList endpoints={endpoints} basePath={`/x/${install.schemaName}/`} />
        </Panel>
      )}
      <div className="mt-auto flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={upgrade.isPending || install.status !== "installed"}
          onClick={handleUpgrade}
        >
          {upgrade.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <ArrowUpCircle className="size-3.5" />
          )}
          Upgrade
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1 text-error hover:text-error"
          disabled={uninstall.isPending}
          onClick={handleUninstall}
        >
          <Trash2 className="size-3.5" />
          Uninstall
        </Button>
      </div>
    </GlowCard>
  );
}

// ─── Install dialog ─────────────────────────────────────────────────────────

function InstallDialog({
  app,
  onClose,
  onInstalled,
}: {
  app: CatalogApp;
  onClose: () => void;
  onInstalled: () => void;
}) {
  const sourcesQuery = useDataSources();
  const install = useInstallApp();
  const sqlSources = (sourcesQuery.data?.items ?? []).filter((s) => isSqlSourceType(s.type));
  // apache-fineract installs a staging schema; delivery needs a separate API connector.
  const needsFineract = app.id === "apache-fineract";
  const fineractConnectors = (sourcesQuery.data?.items ?? []).filter((s) => s.type === "apache_fineract");

  const [targetId, setTargetId] = useState<string>("");
  const [schemaName, setSchemaName] = useState(app.id.replace(/-/g, "_"));

  // Default target once sources resolve.
  useEffect(() => {
    if (!targetId && sqlSources[0]) setTargetId(sqlSources[0].id);
  }, [targetId, sqlSources]);

  const target = sqlSources.find((s) => s.id === targetId);
  const dialect = sqlDialectOf(target?.type) ?? "postgresql";

  const ddl = useQuery({
    queryKey: ["app-ddl", app.id, dialect, schemaName],
    queryFn: () => api.apps.ddl(app.id, { dialect, schema: schemaName }),
    enabled: !!schemaName,
  });

  const handleInstall = async () => {
    if (!targetId) return;
    try {
      await install.mutateAsync({ appId: app.id, dataSourceId: targetId, schemaName });
      toast.success(`Installing ${app.name} on ${target?.name}…`);
      onInstalled();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not install app.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {app.name}
            <span className="tabular-nums text-xs font-normal text-fg-subtle">v{app.version}</span>
          </DialogTitle>
        </DialogHeader>

        <p className="text-[13px] text-muted-foreground">{app.description}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-[11px] text-fg-subtle">Target data source (SQL)</span>
            <Select value={targetId} onValueChange={(v) => setTargetId(v ?? "")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue placeholder={sqlSources.length ? "Select…" : "No SQL sources"} />
              </SelectTrigger>
              <SelectContent>
                {sqlSources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.type})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span className="text-[11px] text-fg-subtle">Schema name</span>
            <Input
              value={schemaName}
              onChange={(e) => setSchemaName(e.target.value.replace(/[^a-z0-9_]/gi, "_").toLowerCase())}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="tabular-nums text-[11px] text-fg-subtle">
            SQL preview ({dialect}, {app.tables.length} tables)
          </span>
          <pre className="h-64 overflow-auto rounded-lg border border-border bg-elev-2 p-3 font-mono text-xs leading-5 whitespace-pre text-muted-foreground">
            {ddl.isLoading
              ? "Loading DDL…"
              : ddl.isError
                ? (isApiError(ddl.error) ? ddl.error.message : "Could not load DDL.")
                : ddl.data?.sql || (ddl.data?.statements ?? []).join("\n\n")}
          </pre>
        </div>

        {(app.endpoints ?? []).length > 0 && (
          <div className="space-y-1.5">
            <span className="tabular-nums text-[11px] text-fg-subtle">
              Generated API ({(app.endpoints ?? []).length} endpoints, served at{" "}
              <code className="font-mono text-foreground">/x/{schemaName || "<schema>"}/</code>)
            </span>
            <div className="max-h-48 overflow-auto pr-1">
              <EndpointList endpoints={app.endpoints ?? []} />
            </div>
          </div>
        )}

        {needsFineract && !sourcesQuery.isLoading && (
          <p
            className={cn(
              "text-xs",
              fineractConnectors.length === 0
                ? "rounded-md bg-warn/12 px-2.5 py-2 text-warn"
                : "text-muted-foreground",
            )}
          >
            {fineractConnectors.length === 0 ? (
              <>
                This installs the staging schema only. Queued events will fail until you add an Apache
                Fineract connector in{" "}
                <Link href="/settings?tab=sources" className="underline underline-offset-2">
                  Settings → Data Sources
                </Link>
                .
              </>
            ) : (
              <>
                Events deliver to <span className="text-foreground">{fineractConnectors[0].name}</span>
                {fineractConnectors.length > 1 && " (first connector) unless a mapping's transform sets connectorId"}.
              </>
            )}
          </p>
        )}

        {sqlSources.length === 0 && !sourcesQuery.isLoading && (
          <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            No PostgreSQL or MySQL data source connected. Add one in Settings first.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={install.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleInstall}
            disabled={!targetId || !schemaName || install.isPending}
          >
            {install.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Database className="size-3.5" />
            )}
            Install{target ? ` to ${target.name}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Third-party connect dialog (UI-only; not backed by the API yet) ─────────

function ConnectDialog({
  app,
  onClose,
  onConnected,
}: {
  app: ThirdPartyApp;
  onClose: () => void;
  onConnected: () => void;
}) {
  const [credential, setCredential] = useState("");
  const [connecting, setConnecting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const isOAuth = app.authType === "OAuth 2.0";
  const canConnect = isOAuth || credential.trim().length > 0;

  const handleConnect = () => {
    setConnecting(true);
    timer.current = setTimeout(() => {
      onConnected();
      onClose();
    }, 1200);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !connecting && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect {app.name}</DialogTitle>
        </DialogHeader>

        <p className="text-[13px] text-muted-foreground">{app.description}</p>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <KeyRound className="size-3.5 text-fg-subtle" />
            Authentication: <span className="text-foreground">{app.authType}</span>
          </div>

          {isOAuth ? (
            <div className="rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
              You will be redirected to {app.name} to authorize Ibrahim. Granted scopes:{" "}
              {app.capabilities.join(", ").toLowerCase()}.
            </div>
          ) : (
            <div className="space-y-1.5">
              <span className="text-[11px] text-fg-subtle">{app.authType}</span>
              <Input
                autoFocus
                type="password"
                value={credential}
                onChange={(e) => setCredential(e.target.value)}
                placeholder={app.authType === "Bot Token" ? "123456:ABC-DEF..." : "sk_live_..."}
                className="h-8 text-xs"
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={connecting}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleConnect} disabled={!canConnect || connecting}>
            {connecting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Plug className="size-3.5" />
            )}
            {isOAuth ? `Authorize with ${app.name}` : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
