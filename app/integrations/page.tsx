"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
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
import { thirdPartyApps, type ThirdPartyApp } from "@/lib/integrations";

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

const INSTALL_STATUS_BADGE: Record<AppInstall["status"], string> = {
  installed: "border-emerald-500 text-emerald-500",
  installing: "border-amber-500 text-amber-500",
  failed: "border-destructive text-destructive",
  removed: "border-border text-muted-foreground",
};

// ─── Page ───────────────────────────────────────────────────────────────────

export default function ApplicationsPage() {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("store");
  const [connected, setConnected] = useState<Record<string, boolean>>({});
  const [installApp, setInstallApp] = useState<CatalogApp | null>(null);
  const [fineractServerOpen, setFineractServerOpen] = useState(false);
  const [connectApp, setConnectApp] = useState<ThirdPartyApp | null>(null);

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

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Marketplace</h1>
          <p className="text-muted-foreground">
            Install open-source integrations such as Apache Fineract core banking, or connect
            third-party services. For software you deploy yourself, see My Apps.
          </p>
        </div>
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search applications..."
            className="pl-8 h-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "store")}>
        <TabsList>
          <TabsTrigger value="store">App Store</TabsTrigger>
          <TabsTrigger value="third-party">Third-Party</TabsTrigger>
          <TabsTrigger value="installed">
            Installed
            {activeCount > 0 && (
              <span className="ml-1.5 rounded-full bg-primary/15 text-primary px-1.5 text-[10px] tabular-nums">
                {activeCount}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── App Store ── */}
        <TabsContent value="store" className="mt-4">
          <QueryState
            isLoading={catalog.isLoading}
            isError={catalog.isError}
            error={catalog.error}
            isEmpty={filteredApps.length === 0}
            onRetry={() => catalog.refetch()}
            emptyIcon={LayoutGrid}
            emptyTitle="No apps in the catalog"
          >
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredApps.map((app) => {
                const Icon = CATEGORY_ICON[app.category.toLowerCase()] ?? Package;
                const installedFlag = isInstalled(app.id);
                return (
                  <Card key={app.id} className="flex flex-col">
                    <CardHeader className="pb-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-primary/10 rounded-lg">
                            <Icon className="h-6 w-6 text-primary" />
                          </div>
                          <div>
                            <CardTitle className="text-base">{app.name}</CardTitle>
                            <CardDescription>{app.category}</CardDescription>
                          </div>
                        </div>
                        {installedFlag && (
                          <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                            installed
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="flex-1 flex flex-col gap-4">
                      <p className="text-sm text-muted-foreground flex-1">{app.description}</p>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Table2 className="h-3 w-3" />
                          {app.tables.length} tables
                        </span>
                        <span className="flex items-center gap-1">
                          <Webhook className="h-3 w-3" />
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
                            <Rocket className="h-3.5 w-3.5 mr-1.5" />
                            Deploy server
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </QueryState>
        </TabsContent>

        {/* ── Third-Party ── */}
        <TabsContent value="third-party" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredThirdParty.map((app) => {
              const Icon = THIRD_PARTY_ICON[app.id] ?? Plug;
              const isConnected = !!connected[app.id];
              return (
                <Card key={app.id} className="flex flex-col">
                  <CardHeader className="pb-4">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-muted rounded-lg">
                          <Icon className="h-6 w-6 text-muted-foreground" />
                        </div>
                        <div>
                          <CardTitle className="text-base">{app.name}</CardTitle>
                          <CardDescription>{app.category}</CardDescription>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          isConnected
                            ? "border-emerald-500 text-emerald-500"
                            : "border-border text-muted-foreground"
                        }
                      >
                        {isConnected ? "connected" : "not connected"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex-1 flex flex-col gap-4">
                    <p className="text-sm text-muted-foreground flex-1">{app.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {app.capabilities.map((cap) => (
                        <Badge key={cap} variant="outline" className="text-[10px] font-normal">
                          {cap}
                        </Badge>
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
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ── Installed ── */}
        <TabsContent value="installed" className="mt-4">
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
            <div className="grid gap-4 md:grid-cols-2">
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

const METHOD_BADGE: Record<string, string> = {
  GET: "border-sky-500 text-sky-500",
  POST: "border-emerald-500 text-emerald-500",
  PUT: "border-amber-500 text-amber-500",
  PATCH: "border-amber-500 text-amber-500",
  DELETE: "border-destructive text-destructive",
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
    return <p className="text-xs text-muted-foreground">This app seeds no API endpoints.</p>;
  }
  return (
    <div className="space-y-1">
      {endpoints.map((ep) => {
        const bodyParams = ep.params.filter((p) => p.in === "body");
        return (
          <div
            key={`${ep.method} ${ep.path}`}
            className="flex items-start gap-2 rounded border border-border bg-muted/50 px-2 py-1.5"
          >
            <Badge
              variant="outline"
              className={cn(
                "shrink-0 text-[10px] font-mono tabular-nums",
                METHOD_BADGE[ep.method] ?? "border-border text-muted-foreground",
              )}
            >
              {ep.method}
            </Badge>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <code className="truncate text-xs text-foreground">
                  {basePath ? `${basePath}${ep.path}` : ep.path}
                </code>
                <span
                  className={cn(
                    "shrink-0 text-[10px]",
                    ep.mode === "write" ? "text-amber-500" : "text-muted-foreground",
                  )}
                >
                  {ep.mode}
                </span>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">{ep.summary}</p>
              {bodyParams.length > 0 && (
                <p className="truncate text-[10px] font-mono text-muted-foreground">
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
    <Card>
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-primary/10 rounded-lg">
              <Package className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">{appName}</CardTitle>
              <CardDescription>
                v{install.appVersion}
                {install.installedAt ? ` · installed ${install.installedAt.slice(0, 10)}` : ""}
              </CardDescription>
            </div>
          </div>
          <Badge variant="outline" className={INSTALL_STATUS_BADGE[install.status]}>
            {install.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {install.error && <p className="text-xs text-destructive">{install.error}</p>}
        <div className="text-xs font-mono text-muted-foreground bg-muted/50 p-2 rounded border border-border">
          {install.dataSourceName} · schema <span className="text-foreground">{install.schemaName}</span>
        </div>
        {install.status === "installed" && endpoints.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Webhook className="h-3.5 w-3.5" />
              Generated API ·{" "}
              <code className="text-foreground">/x/{install.schemaName}/</code>
            </div>
            <EndpointList endpoints={endpoints} basePath={`/x/${install.schemaName}/`} />
          </div>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            disabled={upgrade.isPending || install.status !== "installed"}
            onClick={handleUpgrade}
          >
            {upgrade.isPending ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <ArrowUpCircle className="h-3.5 w-3.5 mr-1.5" />
            )}
            Upgrade
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-destructive hover:text-destructive"
            disabled={uninstall.isPending}
            onClick={handleUninstall}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            Uninstall
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Install dialog ─────────────────────────────────────────────────────────

const SQL_TYPES = new Set(["postgresql", "mysql"]);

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
  const sqlSources = (sourcesQuery.data?.items ?? []).filter((s) => SQL_TYPES.has(s.type));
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
  const dialect = target?.type === "mysql" ? "mysql" : "postgresql";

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
            <span className="text-xs font-normal text-muted-foreground">v{app.version}</span>
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">{app.description}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Target data source (SQL)</span>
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
            <span className="text-xs text-muted-foreground">Schema name</span>
            <Input
              value={schemaName}
              onChange={(e) => setSchemaName(e.target.value.replace(/[^a-z0-9_]/gi, "_").toLowerCase())}
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">
            SQL preview ({dialect}, {app.tables.length} tables)
          </span>
          <pre className="h-64 overflow-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-xs whitespace-pre">
            {ddl.isLoading
              ? "Loading DDL…"
              : ddl.isError
                ? (isApiError(ddl.error) ? ddl.error.message : "Could not load DDL.")
                : ddl.data?.sql || (ddl.data?.statements ?? []).join("\n\n")}
          </pre>
        </div>

        {(app.endpoints ?? []).length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">
              Generated API ({(app.endpoints ?? []).length} endpoints, served at{" "}
              <code className="text-foreground">/x/{schemaName || "<schema>"}/</code>)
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
              fineractConnectors.length === 0 ? "text-amber-500" : "text-muted-foreground",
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
          <p className="text-xs text-amber-500">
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
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5 mr-1.5" />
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

        <p className="text-sm text-muted-foreground">{app.description}</p>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <KeyRound className="h-3.5 w-3.5" />
            Authentication: <span className="text-foreground">{app.authType}</span>
          </div>

          {isOAuth ? (
            <div className="rounded-md border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
              You will be redirected to {app.name} to authorize Ibrahim. Granted scopes:{" "}
              {app.capabilities.join(", ").toLowerCase()}.
            </div>
          ) : (
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">{app.authType}</span>
              <Input
                autoFocus
                type="password"
                value={credential}
                onChange={(e) => setCredential(e.target.value)}
                placeholder={app.authType === "Bot Token" ? "123456:ABC-DEF..." : "sk_live_..."}
                className="h-8 text-xs font-mono"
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
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Plug className="h-3.5 w-3.5 mr-1.5" />
            )}
            {isOAuth ? `Authorize with ${app.name}` : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
