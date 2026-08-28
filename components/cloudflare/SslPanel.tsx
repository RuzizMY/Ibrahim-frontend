"use client";

// Certificates and TLS posture for one zone (CLOUDFLARE.md C1).
//
// Cloudflare assembles this from four endpoints behind four separate token
// permissions, so any part can come back `null` — meaning "this token cannot read
// it". Rendering that as "no certificates" would be a lie, so every missing part
// is named with the permission that would fix it.
//
// Read-only here by design: the SSL mode and TLS floor are zone settings, and the
// Cache & Settings tab (C2) is where settings are written — including the
// acknowledgement flow for downgrades like Flexible SSL.

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareSsl } from "@/hooks/api/useCloudflare";
import type { CfCertificatePack } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { AlertTriangle, EyeOff, ShieldCheck } from "lucide-react";

/** Cloudflare's SSL modes, worst to best — `flexible` is insecure and should say so. */
const MODE_META: Record<string, { label: string; cls: string; note: string }> = {
  off: {
    label: "Off",
    cls: "border-destructive text-destructive",
    note: "Traffic is served over plain HTTP.",
  },
  flexible: {
    label: "Flexible",
    cls: "border-destructive text-destructive",
    note: "Cloudflare→origin is unencrypted. Anyone on the path can read the traffic.",
  },
  full: {
    label: "Full",
    cls: "border-amber-500 text-amber-500",
    note: "Encrypted to the origin, but the origin certificate is not validated.",
  },
  strict: {
    label: "Full (strict)",
    cls: "border-emerald-500 text-emerald-500",
    note: "Encrypted and the origin certificate is validated.",
  },
  full_strict: {
    label: "Full (strict)",
    cls: "border-emerald-500 text-emerald-500",
    note: "Encrypted and the origin certificate is validated.",
  },
};

function expiryBadge(pack: CfCertificatePack) {
  const days = pack.daysToExpiry;
  if (days === null) return <span className="text-xs text-muted-foreground">—</span>;
  const cls =
    days < 0
      ? "border-destructive text-destructive"
      : days <= 14
        ? "border-amber-500 text-amber-500"
        : "border-border/60 text-muted-foreground";
  return (
    <Badge variant="outline" className={cls}>
      {days < 0 ? `expired ${Math.abs(days)}d ago` : `${days}d left`}
    </Badge>
  );
}

function statusBadge(status: string) {
  const cls =
    status === "active"
      ? "border-emerald-500 text-emerald-500"
      : status.includes("pending")
        ? "border-amber-500 text-amber-500"
        : "border-destructive text-destructive";
  return (
    <Badge variant="outline" className={cls}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}

/** A part the token could not read. Never rendered as an empty result. */
function Unreadable({ what }: { what: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <EyeOff className="h-3 w-3" />
      {what}
    </span>
  );
}

export function SslPanel({ accountId, zoneId }: { accountId: string; zoneId: string }) {
  const query = useCloudflareSsl(accountId, zoneId);

  return (
    <QueryState
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {query.data && (
        <div className="space-y-6">
          {query.data.unavailable.length > 0 && (
            <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3 space-y-1.5">
              <p className="text-sm font-medium">Some of this could not be read</p>
              {query.data.unavailable.map((u) => (
                <p key={u.part} className="text-xs text-muted-foreground">
                  <span className="text-foreground">{u.part}</span> — {u.reason}
                </p>
              ))}
            </div>
          )}

          {/* TLS posture */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Encryption</CardTitle>
              <CardDescription>How Cloudflare talks to visitors and to your origin.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">SSL mode</dt>
                  <dd className="mt-1.5">
                    {query.data.mode === null ? (
                      <Unreadable what="not readable with this token" />
                    ) : (
                      <>
                        <Badge
                          variant="outline"
                          className={MODE_META[query.data.mode]?.cls ?? "border-border/60"}
                        >
                          {MODE_META[query.data.mode]?.label ?? query.data.mode}
                        </Badge>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {MODE_META[query.data.mode]?.note ?? ""}
                        </p>
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    Minimum TLS
                  </dt>
                  <dd className="mt-1.5">
                    {query.data.minTlsVersion === null ? (
                      <Unreadable what="not readable with this token" />
                    ) : (
                      <Badge
                        variant="outline"
                        className={cn(
                          Number(query.data.minTlsVersion) >= 1.2
                            ? "border-emerald-500 text-emerald-500"
                            : "border-amber-500 text-amber-500",
                        )}
                      >
                        TLS {query.data.minTlsVersion}
                      </Badge>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    Always use HTTPS
                  </dt>
                  <dd className="mt-1.5 text-sm">
                    {query.data.alwaysUseHttps === null ? (
                      <Unreadable what="not readable with this token" />
                    ) : query.data.alwaysUseHttps ? (
                      <span className="text-emerald-500">On</span>
                    ) : (
                      <span className="text-amber-500">Off — HTTP is not redirected</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    Universal SSL
                  </dt>
                  <dd className="mt-1.5 text-sm">
                    {query.data.universalSslEnabled === null ? (
                      <Unreadable what="not readable with this token" />
                    ) : query.data.universalSslEnabled ? (
                      <span className="text-emerald-500">Enabled</span>
                    ) : (
                      <span className="text-amber-500">Disabled</span>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-[11px] text-muted-foreground">
                These are zone settings — change them on the Cache &amp; Settings tab.
              </p>
            </CardContent>
          </Card>

          {/* Certificates */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Certificates</CardTitle>
              <CardDescription>Soonest to expire first.</CardDescription>
            </CardHeader>
            <CardContent>
              {query.data.certificatePacks === null && (
                <Unreadable what="Certificates are not readable with this token — add Zone:SSL and Certificates:Read." />
              )}

              {query.data.certificatePacks?.length === 0 && (
                <div className="py-8 text-center">
                  <ShieldCheck className="mx-auto h-7 w-7 text-muted-foreground" />
                  <p className="mt-2 text-sm">No certificate packs on this zone.</p>
                </div>
              )}

              <div className="space-y-3">
                {query.data.certificatePacks?.map((pack) => (
                  <div
                    key={pack.id}
                    className="rounded-lg border border-border/60 px-4 py-3 flex items-start gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium capitalize">{pack.type}</span>
                        {statusBadge(pack.status)}
                        {pack.authority && (
                          <span className="text-[11px] text-muted-foreground">
                            {pack.authority.replace(/_/g, " ")}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground break-all">
                        {pack.hosts.join(", ")}
                      </p>
                      {pack.expiresOn && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          expires {new Date(pack.expiresOn).toLocaleDateString()}
                          {pack.validityDays ? ` · ${pack.validityDays}-day certificate` : ""}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      {pack.daysToExpiry !== null && pack.daysToExpiry <= 14 && (
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                      )}
                      {expiryBadge(pack)}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Validation */}
          {query.data.verification && query.data.verification.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Validation</CardTitle>
                <CardDescription>Per-hostname certificate validation state.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {query.data.verification.map((v) => (
                  <div key={v.hostname} className="flex items-center justify-between gap-4">
                    <span className="font-mono text-xs truncate">{v.hostname}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {v.method && (
                        <span className="text-[11px] text-muted-foreground uppercase">{v.method}</span>
                      )}
                      {statusBadge(v.status)}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </QueryState>
  );
}
