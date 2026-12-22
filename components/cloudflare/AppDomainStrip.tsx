"use client";

// The Cloudflare strip on an application's domain card (CLOUDFLARE.md C5).
//
// This is the seam between the two halves of the product: an app domain the
// platform published is *also* a DNS record in a zone this connector manages. The
// strip surfaces the four things an app owner asks about that hostname — is it
// proxied, is TLS healthy, what is the edge seeing, and can I flush its cache —
// without becoming a second zone screen. Creating zones, changing nameservers and
// editing arbitrary DNS stay on /cloudflare (§5.6).
//
// Two deliberate restraints:
//
//   - **Everything resolves from the binding the app already stored.** The domain
//     row carries `cloudAccountId` + `zoneId` + `recordId`; there is no second
//     place to bind a domain to a zone, and no picker here.
//   - **The expensive reads are behind the expander.** Cloudflare's GraphQL budget
//     is per token and shared with the app-domain publish path, so a list of five
//     domains must not fire five analytics queries on mount.

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmAction, Pill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import {
  useCloudflareDns,
  useCloudflareSsl,
  useCloudflareZone,
  usePurgeCloudflareCache,
  useUpdateDnsRecord,
} from "@/hooks/api/useCloudflare";
import { isApiError } from "@/lib/api";
import type { AppDomain } from "@/lib/api/endpoints/applications";
import type { CfCertificatePack } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronRight, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { ZoneTrafficTiles } from "./AnalyticsCharts";
import { CloudflareMark, PlanBadge } from "./shared";

/** Does this certificate pack cover the hostname, wildcards included? */
function covers(pack: CfCertificatePack, host: string): boolean {
  return pack.hosts.some((h) => h === host || (h.startsWith("*.") && host.endsWith(h.slice(1))));
}

const SSL_MODE_LABEL: Record<string, string> = {
  off: "Off — plain HTTP",
  flexible: "Flexible — origin leg unencrypted",
  full: "Full",
  strict: "Full (strict)",
  full_strict: "Full (strict)",
};

export function AppDomainStrip({ domain }: { domain: AppDomain }) {
  const accountId = domain.cloudAccountId ?? "";
  const zoneId = domain.zoneId ?? "";
  const [open, setOpen] = useState(false);
  const [confirmProxy, setConfirmProxy] = useState(false);
  // The checkbox edits a draft; Apply writes it. null = "as the record says".
  const [proxiedDraft, setProxiedDraft] = useState<boolean | null>(null);

  const zoneQuery = useCloudflareZone(accountId, zoneId, !!accountId && !!zoneId);
  // The record itself is only needed for the proxy state, so it waits for the
  // expander like everything else that costs a call.
  const dnsQuery = useCloudflareDns(
    accountId,
    zoneId,
    { name: domain.domain },
    open && !!accountId && !!zoneId,
  );
  const sslQuery = useCloudflareSsl(accountId, zoneId, open && !!accountId && !!zoneId);

  const updateM = useUpdateDnsRecord(accountId, zoneId);
  const purgeM = usePurgeCloudflareCache(accountId, zoneId);

  if (!accountId || !zoneId) return null;

  const zone = zoneQuery.data;
  const record =
    dnsQuery.data?.items.find((r) => r.id === domain.recordId) ??
    dnsQuery.data?.items.find((r) => r.name === domain.domain) ??
    null;
  const ssl = sslQuery.data;
  const pack = ssl?.certificatePacks?.filter((p) => covers(p, domain.domain))[0] ?? null;
  const proxiedWanted = proxiedDraft ?? record?.proxied ?? false;
  const proxyDirty = !!record && proxiedWanted !== record.proxied;

  const setProxied = async (proxied: boolean, acknowledgeProxyBreaksAcme = false) => {
    if (!record) return;
    // Proxying terminates TLS at Cloudflare, so cert-manager's HTTP-01 renewal
    // stops reaching the origin — weeks later, silently. Warn before the click;
    // the backend 409 is the backstop (§8.4). That dialog IS the confirmation for
    // this path, so it is not asked twice.
    if (proxied && !acknowledgeProxyBreaksAcme && domain.acmeState !== "none") {
      setConfirmProxy(true);
      return;
    }
    if (!acknowledgeProxyBreaksAcme) {
      const ok = proxied
        ? await confirmAction({
            title: `Proxy ${domain.domain} through Cloudflare?`,
            description:
              "Traffic to this hostname is routed through Cloudflare's edge, and its DNS answers return Cloudflare's addresses instead of your origin's.",
            confirmLabel: "Proxy",
          })
        : await confirmAction({
            title: `Switch ${domain.domain} to DNS only?`,
            description:
              "Cloudflare stops sitting in front of this hostname: its DNS answers expose your origin's IP address, and the edge's caching and firewall no longer apply to it.",
            confirmLabel: "Switch to DNS only",
            tone: "danger",
          });
      if (!ok) return;
    }
    updateM.mutate(
      {
        recordId: record.id,
        body: { proxied, acknowledgeProxyBreaksAcme: acknowledgeProxyBreaksAcme || undefined },
      },
      {
        onSuccess: () => {
          setConfirmProxy(false);
          setProxiedDraft(null);
          toast.success(proxied ? "Proxied through Cloudflare" : "Serving DNS only");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not change the record"),
      },
    );
  };

  return (
    <div className="rounded-md border border-border bg-card">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-2 rounded-md px-3 py-2 text-left transition-colors duration-200 hover:bg-elev-3"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-fg-subtle" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-fg-subtle" />
        )}
        <CloudflareMark className="h-4 w-4" />
        <span className="text-xs font-medium text-foreground">{zone?.name ?? "Cloudflare"}</span>
        {zone && <PlanBadge plan={zone.plan} />}
        {record && (
          <Pill className={cn("text-[11px]", record.proxied && "text-foreground")}>
            {record.proxied ? "proxied" : "DNS only"}
          </Pill>
        )}
        <span className="ml-auto text-[11px] text-fg-subtle">
          {open ? "hide edge details" : "edge details"}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border px-3 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            {/* Proxy */}
            <label className="flex items-center gap-1.5 text-muted-foreground">
              <input
                type="checkbox"
                checked={proxiedWanted}
                disabled={!record || updateM.isPending || !record.proxiable}
                onChange={(e) => setProxiedDraft(e.target.checked)}
              />
              Proxy through Cloudflare
            </label>
            <Button
              size="xs"
              variant="outline"
              disabled={!proxyDirty || updateM.isPending}
              onClick={() => void setProxied(proxiedWanted)}
            >
              {updateM.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
              Apply
            </Button>
            {proxyDirty && !updateM.isPending && (
              <button
                type="button"
                className="text-fg-subtle underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => setProxiedDraft(null)}
              >
                discard
              </button>
            )}

            {record && !record.proxiable && (
              <span className="text-fg-subtle">
                this record type cannot be proxied
              </span>
            )}

            {/* TLS */}
            {ssl?.mode && (
              <span className="text-fg-subtle">
                SSL mode:{" "}
                <span
                  className={cn(
                    ssl.mode === "off" || ssl.mode === "flexible"
                      ? "text-error"
                      : "text-foreground",
                  )}
                >
                  {SSL_MODE_LABEL[ssl.mode] ?? ssl.mode}
                </span>
              </span>
            )}

            {pack && (
              <span className="text-fg-subtle">
                certificate{" "}
                <span
                  className={cn(
                    pack.daysToExpiry !== null && pack.daysToExpiry <= 14
                      ? "text-warn"
                      : "text-foreground",
                    "tabular-nums",
                  )}
                >
                  {pack.daysToExpiry !== null
                    ? pack.daysToExpiry < 0
                      ? `expired ${Math.abs(pack.daysToExpiry)}d ago`
                      : `${pack.daysToExpiry}d left`
                    : pack.status}
                </span>
              </span>
            )}

            <Link
              href={`/cloudflare/${zoneId}`}
              className="ml-auto inline-flex items-center gap-1 text-primary hover:underline"
            >
              Manage zone
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>

          <ZoneTrafficTiles accountId={accountId} zoneId={zoneId} host={domain.domain} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-fg-subtle">
              Purging drops this hostname&apos;s cached responses only — the rest of the zone keeps
              serving from cache.
            </p>
            <Button
              size="xs"
              variant="outline"
              className="gap-1.5"
              disabled={purgeM.isPending}
              onClick={async () => {
                if (
                  !(await confirmAction({
                    title: `Purge the cache for ${domain.domain}?`,
                    description:
                      "Its cached responses are dropped, so the next requests go to the origin until the cache refills.",
                    confirmLabel: "Purge cache",
                  }))
                )
                  return;
                purgeM.mutate(
                  { scope: "hosts", values: [domain.domain] },
                  {
                    onSuccess: (result) => toast.success(result.message),
                    onError: (err) =>
                      toast.error(isApiError(err) ? err.message : "Could not purge the cache"),
                  },
                );
              }}
            >
              {purgeM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Purge cache for {domain.domain}
            </Button>
          </div>
        </div>
      )}

      {/* Proxy-on breaks certificate renewal (§8.4) */}
      <Dialog open={confirmProxy} onOpenChange={(o) => !o && setConfirmProxy(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Proxying breaks this certificate&apos;s renewal</DialogTitle>
            <DialogDescription>
              This application&apos;s certificate renews over HTTP-01, which needs Cloudflare to pass
              the challenge through to the origin. With the orange cloud on, Cloudflare terminates
              TLS itself and the renewal fails — silently, weeks from now, when the current
              certificate expires.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-fg-subtle">
            Turn it on only if you have moved this hostname to a DNS-01 issuer or to Cloudflare&apos;s
            own certificate.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmProxy(false)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void setProxied(true, true)} disabled={updateM.isPending}>
              Proxy it anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
