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

import type { ReactNode } from "react";
import { EmptyState, Frame, Panel, StatusPill, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareSsl } from "@/hooks/api/useCloudflare";
import type { CfCertificatePack } from "@/lib/api/endpoints/cloudflare";
import { EyeOff, ShieldCheck } from "lucide-react";
import { Notice } from "./shared";

/** Cloudflare's SSL modes, worst to best — `flexible` is insecure and should say so. */
const MODE_META: Record<string, { label: string; status: Status; note: string }> = {
  off: {
    label: "off",
    status: "error",
    note: "Traffic is served over plain HTTP.",
  },
  flexible: {
    label: "flexible",
    status: "error",
    note: "Cloudflare→origin is unencrypted. Anyone on the path can read the traffic.",
  },
  full: {
    label: "full",
    status: "warn",
    note: "Encrypted to the origin, but the origin certificate is not validated.",
  },
  strict: {
    label: "full (strict)",
    status: "ok",
    note: "Encrypted and the origin certificate is validated.",
  },
  full_strict: {
    label: "full (strict)",
    status: "ok",
    note: "Encrypted and the origin certificate is validated.",
  },
};

function expiryBadge(pack: CfCertificatePack) {
  const days = pack.daysToExpiry;
  if (days === null) return <span className="text-xs text-fg-subtle">—</span>;
  const status: Status = days < 0 ? "error" : days <= 14 ? "warn" : "neutral";
  return (
    <StatusPill status={status} className="w-[92px] justify-center">
      {days < 0 ? `expired ${Math.abs(days)}d ago` : `${days}d left`}
    </StatusPill>
  );
}

function statusBadge(status: string) {
  const tone: Status = status === "active" ? "ok" : status.includes("pending") ? "warn" : "error";
  return (
    <StatusPill status={tone} className="justify-center">
      {status.replace(/_/g, " ")}
    </StatusPill>
  );
}

/** A part the token could not read. Never rendered as an empty result. */
function Unreadable({ what }: { what: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
      <EyeOff className="h-3 w-3" />
      {what}
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] text-fg-subtle">{label}</dt>
      <dd className="mt-1.5 text-xs">{children}</dd>
    </div>
  );
}

export function SslPanel({
  accountId,
  zoneId,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  /** Frame breadcrumb; defaults to `cloudflare / ssl`. */
  crumbs?: ReactNode[];
}) {
  const query = useCloudflareSsl(accountId, zoneId);

  return (
    <Frame crumbs={crumbs ?? ["cloudflare", "ssl"]}>
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {query.data && (
          <div className="space-y-3">
            {query.data.unavailable.length > 0 && (
              <Notice tone="neutral" icon={<EyeOff />}>
                <p className="font-medium text-foreground">Some of this could not be read</p>
                {query.data.unavailable.map((u) => (
                  <p key={u.part} className="mt-0.5">
                    <span className="text-foreground">{u.part}</span> — {u.reason}
                  </p>
                ))}
              </Notice>
            )}

            {/* TLS posture */}
            <Panel title="Encryption" meta="how Cloudflare talks to visitors and to your origin">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="SSL mode">
                  {query.data.mode === null ? (
                    <Unreadable what="not readable with this token" />
                  ) : (
                    <>
                      <StatusPill status={MODE_META[query.data.mode]?.status ?? "neutral"}>
                        {MODE_META[query.data.mode]?.label ?? query.data.mode}
                      </StatusPill>
                      <p className="mt-1.5 text-muted-foreground">{MODE_META[query.data.mode]?.note ?? ""}</p>
                    </>
                  )}
                </Field>
                <Field label="Minimum TLS">
                  {query.data.minTlsVersion === null ? (
                    <Unreadable what="not readable with this token" />
                  ) : (
                    <StatusPill status={Number(query.data.minTlsVersion) >= 1.2 ? "ok" : "warn"}>
                      TLS {query.data.minTlsVersion}
                    </StatusPill>
                  )}
                </Field>
                <Field label="Always use HTTPS">
                  {query.data.alwaysUseHttps === null ? (
                    <Unreadable what="not readable with this token" />
                  ) : query.data.alwaysUseHttps ? (
                    <StatusPill status="ok">on</StatusPill>
                  ) : (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <StatusPill status="warn">off</StatusPill>
                      <span className="text-muted-foreground">HTTP is not redirected</span>
                    </span>
                  )}
                </Field>
                <Field label="Universal SSL">
                  {query.data.universalSslEnabled === null ? (
                    <Unreadable what="not readable with this token" />
                  ) : query.data.universalSslEnabled ? (
                    <StatusPill status="ok">enabled</StatusPill>
                  ) : (
                    <StatusPill status="warn">disabled</StatusPill>
                  )}
                </Field>
              </dl>
              <p className="mt-4 text-[11px] text-fg-subtle">
                These are zone settings — change them on the Cache &amp; Settings tab.
              </p>
            </Panel>

            {/* Certificates */}
            <Panel title="Certificates" meta="soonest to expire first">
              {query.data.certificatePacks === null && (
                <Unreadable what="Certificates are not readable with this token — add Zone:SSL and Certificates:Read." />
              )}

              {query.data.certificatePacks?.length === 0 && (
                <EmptyState icon={<ShieldCheck />} title="No certificate packs on this zone" className="py-8" />
              )}

              <ul className="-mx-1 divide-y divide-border">
                {query.data.certificatePacks?.map((pack) => (
                  <li key={pack.id} className="flex items-start gap-3 px-1 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] text-foreground">{pack.type}</span>
                        {statusBadge(pack.status)}
                        {pack.authority && (
                          <span className="text-[11px] text-fg-subtle">
                            {pack.authority.replace(/_/g, " ")}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 break-all text-[11px] text-muted-foreground">
                        {pack.hosts.join(", ")}
                      </p>
                      {pack.expiresOn && (
                        <p className="mt-0.5 tabular-nums text-[11px] text-fg-subtle">
                          expires {new Date(pack.expiresOn).toLocaleDateString()}
                          {pack.validityDays ? ` · ${pack.validityDays}-day certificate` : ""}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">{expiryBadge(pack)}</div>
                  </li>
                ))}
              </ul>
            </Panel>

            {/* Validation */}
            {query.data.verification && query.data.verification.length > 0 && (
              <Panel title="Validation" meta="per-hostname certificate validation state">
                <ul className="-mx-1 divide-y divide-border">
                  {query.data.verification.map((v) => (
                    <li key={v.hostname} className="flex h-9 items-center justify-between gap-4 px-1 text-xs">
                      <span className="truncate text-foreground">{v.hostname}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        {v.method && <span className="text-[11px] text-fg-subtle">{v.method.toLowerCase()}</span>}
                        {statusBadge(v.status)}
                      </div>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        )}
      </QueryState>
    </Frame>
  );
}
