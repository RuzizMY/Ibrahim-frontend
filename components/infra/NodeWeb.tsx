"use client";

// docs/BARE_HOST.md W1–W4 + T1 — the web server on one Fleet Agent host (nginx, Apache,
// Caddy or Traefik — one per host), the sites Ibrahim manages on it (static · proxy ·
// redirect · PHP), their certificates with one verdict per hostname, approved custom
// directives, and the vhosts it did not write, listed read-only.
//
// A site is typed — kind, spec, options — never config text: the agent renders the nginx
// file and, for PHP, a pool running as the site's own Linux user, checks it with nginx -t
// and puts the previous files back on any failure. The row here follows the host, so a
// refused change leaves the site as it was and says why.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Code2, Globe, Loader2, Lock, Plus, RefreshCw, RotateCw, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { confirmAction, EmptyState, Meta, Notice, Panel, Pill, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import {
  useHostWeb,
  useNodePolicy,
  useSiteMutations,
  useUpdateNodePolicy,
  useWebStatus,
} from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import {
  PHP_PRESETS,
  PHP_VERSIONS,
  SITE_KINDS,
  WEB_ACTIONS,
  type HostSite,
  type InfraNode,
  type PhpPreset,
  type PhpVersion,
  type CertVerdict,
  type SiteInput,
  type SiteKind,
  type WebServer,
  type WebSupport,
} from "@/lib/api/endpoints/infra";
import { useAuthStore } from "@/lib/auth-store";
import { relativeTime } from "@/lib/infra-format";

const KIND_LABEL: Record<SiteKind, string> = {
  static: "Static files",
  proxy: "Proxy to a local port",
  redirect: "Redirect",
  php: "PHP",
};

const SERVER_LABEL: Record<WebServer, string> = { nginx: "nginx", apache: "Apache", caddy: "Caddy", traefik: "Traefik" };

/** what each server can serve — the agent refuses the rest by name */
const KINDS_ON: Record<WebServer, SiteKind[]> = {
  nginx: ["static", "proxy", "redirect", "php"],
  apache: ["static", "proxy", "redirect", "php"],
  caddy: ["static", "proxy", "redirect", "php"],
  traefik: ["proxy", "redirect"],
};
/** servers whose certificates come from the agent (the others get their own) */
const AGENT_ACME: WebServer[] = ["nginx", "apache"];
/** servers that read the $6$ hash Ibrahim stores for password protection */
const BASIC_AUTH_ON: WebServer[] = ["nginx", "apache"];

const VERDICT_LABEL: Record<CertVerdict["state"], string> = {
  off: "http only",
  ok: "https",
  expiring: "expiring",
  issuing: "issuing",
  dns_missing: "no dns",
  dns_elsewhere: "dns elsewhere",
  cloudflare_proxied: "cloudflare",
  port_80: "port 80",
  caa: "caa",
  rate_limited: "rate limited",
  challenge_failed: "challenge",
  failed: "failed",
};

const PRESET_LABEL: Record<PhpPreset, string> = {
  plain: "Plain PHP",
  laravel: "Laravel (serves public/)",
  wordpress: "WordPress",
};

function siteTone(s: HostSite): { tone: Status; label: string } {
  if (s.status === "unknown") return { tone: "info", label: "sent" };
  if (s.status === "failed") return { tone: "error", label: "failed" };
  if (!s.inSync) return { tone: "warn", label: "not applied" };
  return { tone: "ok", label: "applied" };
}

function siteTarget(s: HostSite): string {
  switch (s.kind) {
    case "proxy":
      return s.spec.app ? `app ${s.spec.app} (port set by its deploys)` : `127.0.0.1:${s.spec.port}`;
    case "redirect":
      return `${s.spec.code ?? 301} → ${s.spec.to}`;
    case "php":
      return `PHP ${s.spec.phpVersion} · ${PRESET_LABEL[s.spec.preset ?? "plain"]} · ${s.spec.root}`;
    default:
      return s.spec.root ?? "";
  }
}

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

export function NodeWeb({ node }: { node: InfraNode }) {
  const web = useHostWeb(node.id);
  const support = web.data?.support;
  const status = useWebStatus(node.id, Boolean(support?.status));
  const m = useSiteMutations(node.id);
  const [editing, setEditing] = useState<HostSite | "new" | null>(null);
  const [deleting, setDeleting] = useState<HostSite | null>(null);
  const [snippetFor, setSnippetFor] = useState<HostSite | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const report = status.data?.report;
  const canManage = Boolean(support?.manage);
  const nginxReady = Boolean(report?.installed);
  const server = (report?.server || web.data?.server || null) as WebServer | null;
  const verdicts = status.data?.verdicts ?? {};

  async function refresh() {
    setRefreshing(true);
    try {
      await status.refresh();
    } catch (err) {
      toast.error(errText(err, "Could not read the web server"));
    } finally {
      setRefreshing(false);
    }
  }

  async function serverOp(op: "reload" | "restart" | "renew") {
    const label = server ? SERVER_LABEL[server] : "the web server";
    if (op === "restart") {
      const ok = await confirmAction({
        title: `Restart ${label} on ${node.name}?`,
        description: "Every site on this host stops answering for a few seconds and open connections are dropped while it restarts.",
        confirmLabel: "Restart",
        tone: "danger",
        typed: node.name,
      });
      if (!ok) return;
    } else if (op === "reload") {
      const ok = await confirmAction({
        title: `Reload ${label} on ${node.name}?`,
        description: "The web server re-reads its configuration and applies it to every site on this host. Open connections are kept.",
        confirmLabel: "Reload",
      });
      if (!ok) return;
    }
    try {
      const res = await m.server.mutateAsync(op);
      toast.success(op === "renew" ? res.message || "Renewal checked" : `${server ? SERVER_LABEL[server] : "server"} ${op}ed`);
    } catch (err) {
      toast.error(errText(err, `Could not ${op} nginx`));
    }
  }

  async function reapply(site: HostSite) {
    if (
      !(await confirmAction({
        title: `Apply ${site.name} on ${node.name}?`,
        description: `Writes this site's configuration to the host and reloads the web server, so ${site.hosts.join(", ")} starts serving what is saved here.`,
        confirmLabel: "Apply",
      }))
    )
      return;
    try {
      const res = await m.apply.mutateAsync(site.id);
      if (res.pending) toast.info(res.pending);
      else toast.success(`${site.name} applied`);
    } catch (err) {
      toast.error(errText(err, "Could not apply the site"));
    }
  }

  if (web.isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </div>
    );
  }
  if (support && !support.status) {
    return <EmptyState icon={<Globe />} title="Web hosting is not available on this node" description={support.statusReason} />;
  }

  const sites = web.data?.sites ?? [];

  return (
    <div className="space-y-3">
      {support?.manageBlock && <WebBlockNotice node={node} support={support} />}

      <Panel
        title="Web server"
        meta={
          <div className="flex items-center gap-2">
            {status.data && <span className="tabular-nums">read {relativeTime(status.data.observedAt)}</span>}
            <Button size="sm" variant="ghost" onClick={() => void refresh()} disabled={refreshing || status.isFetching}>
              <RefreshCw className={refreshing || status.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
              Refresh
            </Button>
          </div>
        }
      >
        {status.isLoading && (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Asking the agent…
          </div>
        )}
        {status.isError && <Notice tone="error">{errText(status.error, "Could not read the web server.")}</Notice>}
        {report && !report.installed && (
          <div className="space-y-2 text-[13px]">
            <p className="text-muted-foreground">No web server is installed on this host.</p>
            {report.otherServers.length > 0 && (
              <Notice tone="warn">
                {report.otherServers.join(", ")} already runs here and owns the web ports — one web server per host.
              </Notice>
            )}
            <Button size="sm" variant="outline" render={<Link href={`/infrastructure/nodes/${node.id}/software`} />}>
              Install a web server from Software
            </Button>
          </div>
        )}
        {report?.installed && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-medium text-foreground">
                {server ? SERVER_LABEL[server] : report.server} {report.version}
              </span>
              <StatusPill status={report.active ? "ok" : "error"}>{report.active ? "running" : "stopped"}</StatusPill>
              <StatusPill status={report.configOk ? "ok" : "error"}>{report.configOk ? "config ok" : "config error"}</StatusPill>
            </div>
            {canManage && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={m.server.isPending} onClick={() => void serverOp("reload")}>
                  <RotateCw className="size-3.5" /> Reload
                </Button>
                <Button size="sm" variant="outline" disabled={m.server.isPending} onClick={() => void serverOp("restart")}>
                  Restart
                </Button>
                {server && AGENT_ACME.includes(server) && sites.some((x) => x.tls?.enabled) && (
                  <Button size="sm" variant="outline" disabled={m.server.isPending} onClick={() => void serverOp("renew")}>
                    <Lock className="size-3.5" /> Renew due certificates
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {report?.installed && report.configOk === false && report.configTest && (
          <pre className="mt-3 overflow-x-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">
            {report.configTest}
          </pre>
        )}
      </Panel>

      <Panel
        title="Sites"
        meta={
          canManage && nginxReady ? (
            <Button size="sm" className="cta" onClick={() => setEditing("new")}>
              <Plus className="size-3.5" /> Add site
            </Button>
          ) : (
            <Meta parts={[`${sites.length} site${sites.length === 1 ? "" : "s"}`]} />
          )
        }
      >
        {sites.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {nginxReady ? "No sites yet." : "Install a web server first, then add sites here."}
          </p>
        ) : (
          <div className="divide-y divide-border">
            {sites.map((s) => {
              const t = siteTone(s);
              return (
                <div key={s.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <StatusPill status={t.tone} className="mt-0.5 w-[74px] shrink-0 justify-center">
                    {t.label}
                  </StatusPill>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-foreground">{s.name}</span>
                      <Pill>{KIND_LABEL[s.kind]}</Pill>
                      {s.options.basicAuth && <Pill>password</Pill>}
                    </div>
                    <p className="text-[12px] text-foreground">{s.hosts.join(", ")}</p>
                    <p className="truncate text-[12px] text-muted-foreground">{siteTarget(s)}</p>
                    {s.tls?.enabled && <CertLine verdicts={verdicts[s.id]} />}
                    {s.snippet.text && (
                      <p className="text-[12px] text-muted-foreground">
                        Custom directives: {s.snippet.applied ? "applied" : s.snippet.approved ? "approved, not applied" : "waiting for approval"}
                      </p>
                    )}
                    {s.lastError && <p className="whitespace-pre-wrap text-[12px] text-error">{s.lastError}</p>}
                  </div>
                  {canManage && (
                    <div className="flex gap-1.5">
                      {(!s.inSync || s.status !== "applied") && (
                        <Button size="sm" variant="outline" disabled={m.apply.isPending} onClick={() => void reapply(s)}>
                          Apply again
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setEditing(s)}>
                        Edit
                      </Button>
                      {server && (server === "nginx" || server === "apache") && (
                        <Button size="icon" variant="ghost" aria-label={`Custom directives for ${s.name}`} onClick={() => setSnippetFor(s)}>
                          <Code2 className="size-3.5" />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => setDeleting(s)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {report && report.unmanaged.length > 0 && (
        <Panel title="Not managed by Ibrahim" meta={<Meta parts={["read-only"]} />}>
          <p className="mb-2 text-[12px] text-muted-foreground">
            Server blocks Ibrahim did not write. They are listed, never edited; a hostname here cannot be given to an
            Ibrahim site.
          </p>
          <div className="space-y-1.5">
            {report.unmanaged.map((u) => (
              <div key={u.file} className="flex flex-wrap items-baseline gap-x-3 text-[12px]">
                <code className="font-mono text-[11px] text-foreground">{u.file}</code>
                <span className="text-muted-foreground">{u.serverNames.join(", ")}</span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {editing && server && (
        <SiteSheet
          node={node}
          server={server}
          site={editing === "new" ? null : editing}
          phpInstalled={(report?.php ?? []).filter((p) => p.installed).map((p) => p.version as PhpVersion)}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && <DeleteSiteDialog node={node} site={deleting} onClose={() => setDeleting(null)} />}
      {snippetFor && server && (
        <SnippetDialog
          node={node}
          server={server}
          site={sites.find((x) => x.id === snippetFor.id) ?? snippetFor}
          onClose={() => setSnippetFor(null)}
        />
      )}
    </div>
  );
}

// ---- add / edit ---------------------------------------------------------------------------

function SiteSheet({
  node,
  server,
  site,
  phpInstalled,
  onClose,
}: {
  node: InfraNode;
  server: WebServer;
  site: HostSite | null;
  phpInstalled: PhpVersion[];
  onClose: () => void;
}) {
  const m = useSiteMutations(node.id);
  const [name, setName] = useState(site?.name ?? "");
  const [hosts, setHosts] = useState(site?.hosts.join("\n") ?? "");
  const kinds = KINDS_ON[server];
  const [kind, setKind] = useState<SiteKind>(site?.kind ?? kinds[0]!);
  const [target, setTarget] = useState<"port" | "app">(site?.spec.app ? "app" : "port");
  const [app, setApp] = useState(site?.spec.app ?? "");
  const [tlsOn, setTlsOn] = useState(Boolean(site?.tls?.enabled));
  const [force, setForce] = useState(Boolean(site?.tls?.forceHttps));
  const [email, setEmail] = useState(site?.tls?.email ?? "");
  const [root, setRoot] = useState(site?.spec.root ?? "");
  const [port, setPort] = useState(site?.spec.port ? String(site.spec.port) : "");
  const [to, setTo] = useState(site?.spec.to ?? "");
  const [code, setCode] = useState(String(site?.spec.code ?? 301));
  const [keepPath, setKeepPath] = useState(Boolean(site?.spec.keepPath));
  const [phpVersion, setPhpVersion] = useState<string>(site?.spec.phpVersion ?? phpInstalled.at(-1) ?? "8.3");
  const [preset, setPreset] = useState<PhpPreset>(site?.spec.preset ?? "plain");
  const [maxUpload, setMaxUpload] = useState(String(site?.options.maxUploadMb ?? 64));
  const [headers, setHeaders] = useState(site?.options.securityHeaders ?? true);
  const [auth, setAuth] = useState(Boolean(site?.options.basicAuth));
  const [authUser, setAuthUser] = useState(site?.options.basicAuth?.user ?? "");
  const [authPassword, setAuthPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = m.create.isPending || m.update.isPending;

  const defaultRoot = `/srv/www/${name || site?.name || "<name>"}`;

  const body = useMemo((): SiteInput => {
    const spec: SiteInput["spec"] =
      kind === "static"
        ? { ...(root.trim() ? { root: root.trim() } : {}) }
        : kind === "proxy"
          ? target === "app"
            ? { app: app.trim() }
            : { port: Number(port) }
          : kind === "redirect"
            ? { to: to.trim(), code: Number(code) as 301 | 302 | 307 | 308, ...(keepPath ? { keepPath: true } : {}) }
            : { ...(root.trim() ? { root: root.trim() } : {}), phpVersion: phpVersion as PhpVersion, preset };
    return {
      ...(site ? {} : { name: name.trim() }),
      hosts: hosts
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean),
      kind,
      spec,
      options: {
        maxUploadMb: Number(maxUpload) || 64,
        securityHeaders: headers,
        basicAuth:
          auth && BASIC_AUTH_ON.includes(server)
            ? { user: authUser.trim(), ...(authPassword ? { password: authPassword } : {}) }
            : null,
      },
      tls: tlsOn ? { enabled: true, forceHttps: force, ...(email.trim() ? { email: email.trim() } : {}) } : { enabled: false },
    };
  }, [site, name, hosts, kind, target, app, root, port, to, code, keepPath, phpVersion, preset, maxUpload, headers, auth, authUser, authPassword, tlsOn, force, email, server]);

  async function save() {
    setError(null);
    try {
      const res = site ? await m.update.mutateAsync({ siteId: site.id, body }) : await m.create.mutateAsync(body);
      if (res.pending) toast.info(res.pending);
      else if (res.tls?.state === "failed") toast.info(`Saved — HTTPS is not on yet: ${res.tls.error ?? "see the site's certificate line"}`);
      else toast.success(site ? `${site.name} updated` : `${res.site.name} is live`);
      onClose();
    } catch (err) {
      setError(errText(err, "The site could not be saved"));
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{site ? `Edit ${site.name}` : "Add a site"}</SheetTitle>
          <SheetDescription>
            Ibrahim writes the {SERVER_LABEL[server]} configuration for you and checks it before it is loaded. If
            anything fails, the previous configuration stays.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          {!site && (
            <Field label="Name" hint="Lowercase letters, digits and dashes. PHP sites: up to 28 characters (it names the site's Linux user).">
              <Input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="shop" />
            </Field>
          )}
          <Field label="Domains" hint="One per line. Point their DNS at this host first — the certificate is checked against it.">
            <textarea
              className="min-h-[72px] w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-[13px] outline-none focus-visible:border-border-strong"
              value={hosts}
              onChange={(e) => setHosts(e.target.value)}
              placeholder={"shop.example.com\nwww.shop.example.com"}
            />
          </Field>
          <Field label="What it serves">
            <Select value={kind} onValueChange={(v) => setKind((v ?? "static") as SiteKind)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SITE_KINDS.filter((k) => kinds.includes(k)).map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {(kind === "static" || kind === "php") && (
            <Field label="Folder" hint={`Under /srv/www or /var/www. Empty means ${defaultRoot}.`}>
              <Input className="font-mono text-xs" value={root} onChange={(e) => setRoot(e.target.value)} placeholder={defaultRoot} />
            </Field>
          )}
          {server === "traefik" && (
            <p className="text-[12px] text-muted-foreground">Traefik proxies and redirects; PHP and static sites need nginx, Apache or Caddy.</p>
          )}
          {kind === "proxy" && (
            <>
              <Field label="Send traffic to">
                <Select value={target} onValueChange={(v) => setTarget((v ?? "port") as "port" | "app")}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="port">A fixed local port</SelectItem>
                    <SelectItem value="app">An application whose deploys set the port</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {target === "port" ? (
                <Field label="Local port" hint="The port your app listens on, on this host (127.0.0.1).">
                  <Input className="tabular-nums" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} placeholder="3000" />
                </Field>
              ) : (
                <Field
                  label="Application name"
                  hint="Until the first deploy the site answers 503. A deploy points it at its new port with: ibrahim-agent upstream <name> <port>"
                >
                  <Input className="font-mono text-xs" value={app} onChange={(e) => setApp(e.target.value.toLowerCase())} placeholder="shop" />
                </Field>
              )}
            </>
          )}
          {kind === "redirect" && (
            <>
              <Field label="Send visitors to">
                <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="https://www.example.com" />
              </Field>
              <Field label="Kind of redirect">
                <Select value={code} onValueChange={(v) => setCode(v ?? "301")}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="301">301 — moved for good</SelectItem>
                    <SelectItem value="308">308 — moved for good, keep the method</SelectItem>
                    <SelectItem value="302">302 — temporary</SelectItem>
                    <SelectItem value="307">307 — temporary, keep the method</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Check checked={keepPath} onChange={setKeepPath}>
                Keep the path (/pricing goes to the same /pricing there) — the target must be just the domain
              </Check>
            </>
          )}
          {kind === "php" && (
            <>
              <Field label="PHP version">
                <Select value={phpVersion} onValueChange={(v) => setPhpVersion(v ?? "8.3")}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PHP_VERSIONS.map((v) => (
                      <SelectItem key={v} value={v}>
                        PHP {v}
                        {phpInstalled.includes(v) ? "" : " — not installed"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {!phpInstalled.includes(phpVersion as PhpVersion) && (
                <Notice tone="warn">PHP {phpVersion} is not installed on this host. Install it from Software first.</Notice>
              )}
              <Field label="Application">
                <Select value={preset} onValueChange={(v) => setPreset((v ?? "plain") as PhpPreset)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PHP_PRESETS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PRESET_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <p className="text-[12px] text-muted-foreground">
                The site runs as its own Linux user, web-{name || site?.name || "<name>"}, and cannot read other sites’
                files.
              </p>
            </>
          )}

          <div className="space-y-3 border-t border-border pt-4">
            <Field label="Largest upload (MB)">
              <Input className="tabular-nums" inputMode="numeric" value={maxUpload} onChange={(e) => setMaxUpload(e.target.value)} />
            </Field>
            <Check checked={headers} onChange={setHeaders}>
              Security headers (nosniff, same-origin framing, referrer policy)
            </Check>
            {BASIC_AUTH_ON.includes(server) ? (
              <Check checked={auth} onChange={setAuth}>
                Ask for a password before showing the site
              </Check>
            ) : (
              <p className="text-[12px] text-muted-foreground">Password protection needs nginx or Apache for now.</p>
            )}
            {auth && BASIC_AUTH_ON.includes(server) && (
              <div className="grid grid-cols-2 gap-2">
                <Input value={authUser} onChange={(e) => setAuthUser(e.target.value)} placeholder="user" autoComplete="off" />
                <Input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={site?.options.basicAuth ? "unchanged" : "password (8+)"}
                  autoComplete="new-password"
                />
              </div>
            )}
          </div>
          <div className="space-y-3 border-t border-border pt-4">
            <Check checked={tlsOn} onChange={(v) => { setTlsOn(v); if (!v) setForce(false); }}>
              HTTPS with a free Let’s Encrypt certificate
            </Check>
            {tlsOn && (
              <>
                <Check checked={force} onChange={setForce}>
                  Send all visitors to HTTPS (and tell browsers to remember it)
                </Check>
                {AGENT_ACME.includes(server) ? (
                  <Field label="Email for expiry notices (optional)">
                    <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ops@example.com" />
                  </Field>
                ) : (
                  <p className="text-[12px] text-muted-foreground">
                    {SERVER_LABEL[server]} gets and renews the certificate itself once the domains point here.
                  </p>
                )}
                <p className="text-[12px] text-muted-foreground">
                  Let’s Encrypt checks each domain over plain HTTP on port 80, so it must reach this host. Until the
                  certificate is issued the site keeps working over HTTP.
                </p>
              </>
            )}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {site ? "Save and apply" : "Create site"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[12px] font-medium">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-[12px] text-muted-foreground">
      <input
        type="checkbox"
        className="mt-0.5 size-3.5 accent-[var(--brand)]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

function CertLine({ verdicts }: { verdicts?: CertVerdict[] }) {
  if (!verdicts?.length) return <p className="text-[12px] text-muted-foreground">HTTPS: refresh to see the certificate.</p>;
  return (
    <div className="space-y-1 pt-0.5">
      {verdicts.map((v) => (
        <div key={v.host} className="flex items-start gap-2 text-[12px]">
          <StatusPill status={v.tone === "neutral" ? "neutral" : v.tone} className="w-[96px] shrink-0 justify-center">
            {VERDICT_LABEL[v.state]}
          </StatusPill>
          <span className="text-muted-foreground">
            <span className="text-foreground">{v.host}</span> — {v.message}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * docs/BARE_HOST.md W4 — free-text directives inside one site. Dual control: whoever
 * writes them saves a draft; a different admin reads exactly that text and approves it,
 * which applies it. The server checks it, and a refusal puts the previous text back.
 */
function SnippetDialog({ node, server, site, onClose }: { node: InfraNode; server: WebServer; site: HostSite; onClose: () => void }) {
  const m = useSiteMutations(node.id);
  const me = useAuthStore((st) => st.user?.id);
  const isAdmin = useCanGovernEgress();
  const [text, setText] = useState(site.snippet.text);
  const [error, setError] = useState<string | null>(null);
  const dirty = text !== site.snippet.text;
  const canApprove = isAdmin && !dirty && Boolean(site.snippet.editedBy) && site.snippet.editedBy !== me && !site.snippet.applied;

  async function save() {
    setError(null);
    try {
      await m.saveSnippet.mutateAsync({ siteId: site.id, text });
      toast.success("Saved — a second admin must approve it before it reaches the host");
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  async function approve() {
    setError(null);
    try {
      // the server's hash of the stored text this admin is reading; a change since → 409
      await m.approveSnippet.mutateAsync({ siteId: site.id, hash: site.snippet.hash });
      toast.success("Approved and applied");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not approve"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">Custom directives — {site.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            {SERVER_LABEL[server]} directives, inserted inside this site’s configuration. Free text, so it needs a
            second admin’s approval; {SERVER_LABEL[server]} checks it before it is loaded. Leave empty and approve to
            remove.
          </p>
          <textarea
            className="min-h-[220px] w-full rounded-md border border-border bg-transparent p-2.5 font-mono text-[12px] outline-none focus-visible:border-border-strong"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={server === "nginx" ? "location /legacy { return 410; }" : "Header set X-Robots-Tag \"noindex\""}
          />
          <p className="text-[12px] text-muted-foreground">
            {site.snippet.applied
              ? "This text is applied."
              : site.snippet.editedBy
                ? site.snippet.editedBy === me
                  ? "Waiting for another admin to approve it."
                  : "Waiting for approval."
                : "Nothing saved yet."}
          </p>
          {error && <Notice tone="error"><span className="whitespace-pre-wrap">{error}</span></Notice>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" disabled={!dirty || m.saveSnippet.isPending} onClick={() => void save()}>
            Save draft
          </Button>
          {canApprove && (
            <Button disabled={m.approveSnippet.isPending} onClick={() => void approve()}>
              {m.approveSnippet.isPending && <Loader2 className="size-4 animate-spin" />}
              Approve and apply
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteSiteDialog({ node, site, onClose }: { node: InfraNode; site: HostSite; onClose: () => void }) {
  const m = useSiteMutations(node.id);
  const [typed, setTyped] = useState("");
  async function remove() {
    try {
      await m.remove.mutateAsync(site.id);
      toast.success(`${site.name} removed`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not remove the site"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Remove {site.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            {site.hosts.join(", ")} stop being served by this host. The site’s files
            {site.kind === "php" ? " and its Linux user" : ""} are kept.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="site-confirm" className="text-[11px] font-normal text-fg-subtle">
              Type <span className="tabular-nums text-foreground">{site.name}</span> to confirm
            </Label>
            <Input id="site-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="bg-error text-background hover:bg-error/90"
            disabled={typed !== site.name || m.remove.isPending}
            onClick={() => void remove()}
          >
            {m.remove.isPending && <Loader2 className="size-4 animate-spin" />}
            Remove site
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- why the page cannot act ------------------------------------------------------------------

export function WebBlockNotice({ node, support }: { node: InfraNode; support: WebSupport }) {
  const isAdmin = useCanGovernEgress();
  const policy = useNodePolicy(node.id);
  const update = useUpdateNodePolicy(node.id);
  const block = support.manageBlock;
  if (!block) return null;

  async function allow() {
    const current = policy.data?.allowedActions ?? [];
    const adding = WEB_ACTIONS.filter((a) => !current.includes(a));
    if (
      !(await confirmAction({
        title: `Allow web actions on ${node.name}?`,
        description: `Adds ${(adding.length ? adding : WEB_ACTIONS).join(", ")} to this node's command policy, so members who manage web hosting can install software and change sites on this host.`,
        confirmLabel: "Allow",
        tone: "danger",
      }))
    )
      return;
    try {
      await update.mutateAsync({ allowedActions: [...new Set([...current, ...WEB_ACTIONS])] });
      toast.success("Web actions allowed on this node");
    } catch (err) {
      toast.error(errText(err, "Could not update the policy"));
    }
  }

  if (block.code === "web_not_enabled") {
    return (
      <Notice tone="info">
        <div className="space-y-2">
          <p>
            You can see what runs here, but installing software and managing sites needs the host owner’s consent on
            the host itself. Re-run the agent install there with <code className="font-mono">--allow-web</code>,
            repeating any other <code className="font-mono">--allow-*</code> flags it already has:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">
            {`sudo ibrahim-agent install --url ${API_BASE} --allow-web`}
          </pre>
          <p className="text-[12px] text-muted-foreground">The host keeps its enrollment; no join token is needed.</p>
        </div>
      </Notice>
    );
  }
  if (block.code === "policy") {
    return (
      <Notice tone="info">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            The agent allows web hosting, but this node’s command policy does not list{" "}
            {(block.missingActions ?? WEB_ACTIONS).join(", ")} yet.
          </span>
          {isAdmin && (
            <Button size="sm" variant="outline" disabled={update.isPending || !policy.data} onClick={() => void allow()}>
              {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Allow web actions
            </Button>
          )}
        </div>
      </Notice>
    );
  }
  return <Notice tone="warn">{block.message}</Notice>;
}
