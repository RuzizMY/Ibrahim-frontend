"use client";

// Domains on the application's overview, and the "change this hostname" control.
//
// There is no rename on the backend, and there should not be one: a domain row
// carries a DNS record, a certificate and (with Cloudflare) a published record
// id, and every one of those belongs to the OLD hostname. So a change is what it
// really is — add the new hostname, then remove the old one — in that order, so a
// new name that is refused (already taken, not a hostname) leaves the working
// domain untouched.
//
// An address is a hostname, or a hostname and a path: `api.mycompany.com/service-a`
// is how several applications share one hostname. Both are typed into the same
// box, because that is how the address is written everywhere else.

import { useState } from "react";
import Link from "next/link";
import { Check, Globe, Loader2, Pencil, Plus, X } from "lucide-react";
import { StatusPill, Widget, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { useAppDomains, useCreateAppDomain, useDeleteAppDomain } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppDomain, DomainStatus } from "@/lib/api/endpoints/applications";

const STATUS_META: Record<DomainStatus, { label: string; status: Status }> = {
  active: { label: "live", status: "ok" },
  pending: { label: "waiting for DNS", status: "warn" },
  error: { label: "not resolving", status: "error" },
};

const HOSTNAME = /^([a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
// the same rule the server applies: plain segments, nothing a router reads as a pattern
const PATH_PREFIX = /^(\/[A-Za-z0-9._~-]+)+$/;

export interface DomainAddress {
  host: string;
  /** `""` = the whole hostname */
  pathPrefix: string;
  valid: boolean;
}

/** `https://API.MyCompany.com/service-a/` → host `api.mycompany.com`, path `/service-a`. Paths keep their case. */
export function parseDomainAddress(input: string): DomainAddress {
  const raw = input.trim().replace(/^https?:\/\//i, "");
  const slash = raw.indexOf("/");
  const host = (slash === -1 ? raw : raw.slice(0, slash)).toLowerCase().replace(/\.$/, "");
  const pathPrefix = slash === -1 ? "" : raw.slice(slash).replace(/\/+$/, "");
  const pathOk =
    !pathPrefix ||
    (pathPrefix.length <= 200 &&
      PATH_PREFIX.test(pathPrefix) &&
      !pathPrefix.split("/").some((segment) => segment === "." || segment === ".."));
  return { host, pathPrefix, valid: HOSTNAME.test(host) && pathOk };
}

/** The address as people type it: the hostname, and the path when the app only has part of it. */
export const domainAddress = (domain: Pick<AppDomain, "domain" | "pathPrefix">): string =>
  `${domain.domain}${domain.pathPrefix ?? ""}`;

/** Pencil → input → Save. Adds the new hostname, then removes the old one. */
export function ChangeDomain({ appId, domain }: { appId: string; domain: AppDomain }) {
  const [draft, setDraft] = useState<string | null>(null);
  const create = useCreateAppDomain();
  const remove = useDeleteAppDomain();
  const busy = create.isPending || remove.isPending;

  if (draft === null) {
    return (
      <Button variant="outline" size="xs" onClick={() => setDraft(domainAddress(domain))}>
        <Pencil className="size-3" />
        Change
      </Button>
    );
  }

  const next = parseDomainAddress(draft);
  const save = async () => {
    if (!next.host || `${next.host}${next.pathPrefix}` === domainAddress(domain)) {
      setDraft(null);
      return;
    }
    let created: AppDomain;
    try {
      created = await create.mutateAsync({
        id: appId,
        body: {
          domain: next.host,
          // a path that stays a path keeps what was chosen for it; a new one takes the default
          ...(next.pathPrefix
            ? { pathPrefix: next.pathPrefix, ...(domain.pathPrefix ? { stripPrefix: domain.stripPrefix } : {}) }
            : {}),
          environmentId: domain.environmentId ?? undefined,
          provider: domain.provider,
          cloudAccountId: domain.provider === "cloudflare" ? domain.cloudAccountId : null,
        },
      });
    } catch (err) {
      // nothing was changed: the old hostname is still in place
      toast.error(isApiError(err) ? err.message : "Could not add the new domain");
      return;
    }
    try {
      await remove.mutateAsync({ id: appId, domainId: domain.id });
      toast.success(
        created.record
          ? `Changed to ${domainAddress(created)} — publish its DNS record to make it live`
          : `Changed to ${domainAddress(created)}`,
      );
    } catch (err) {
      toast.error(
        `${domainAddress(created)} was added, but ${domainAddress(domain)} could not be removed: ${
          isApiError(err) ? err.message : "unknown error"
        }`,
      );
    }
    setDraft(null);
  };

  return (
    <span className="flex items-center gap-1.5">
      <Input
        autoFocus
        value={draft}
        disabled={busy}
        placeholder="app.mycompany.com"
        className="h-7 w-64 text-xs tabular-nums"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void save();
          if (e.key === "Escape") setDraft(null);
        }}
      />
      <Button size="xs" disabled={busy || !next.valid} onClick={() => void save()}>
        {busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
        Save
      </Button>
      <Button variant="ghost" size="xs" disabled={busy} onClick={() => setDraft(null)}>
        <X className="size-3" />
      </Button>
    </span>
  );
}

export function AppDomainsCard({ appId, provisioned }: { appId: string; provisioned: boolean }) {
  const query = useAppDomains(appId);
  const create = useCreateAppDomain();
  const [adding, setAdding] = useState<string | null>(null);
  const items = query.data?.items ?? [];

  const add = () => {
    const address = parseDomainAddress(adding ?? "");
    if (!address.valid) return;
    create.mutate(
      {
        id: appId,
        body: { domain: address.host, ...(address.pathPrefix ? { pathPrefix: address.pathPrefix } : {}) },
      },
      {
        onSuccess: (created) => {
          setAdding(null);
          toast.success(
            created.record
              ? `${domainAddress(created)} added — open Domains for the DNS record to publish`
              : `${domainAddress(created)} added`,
          );
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add the domain"),
      },
    );
  };

  return (
    <Widget
      title="Domains"
      icon={<Globe />}
      meta={items.length > 0 ? `${items.length} hostname${items.length === 1 ? "" : "s"}` : "none yet"}
    >
      <div className="space-y-2">
        {items.map((domain) => {
          const status = STATUS_META[domain.status];
          return (
            <div key={domain.id} className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <a
                  href={`https://${domainAddress(domain)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-[13px] tabular-nums text-foreground hover:text-primary"
                >
                  {domainAddress(domain)}
                </a>
                <StatusPill status={status.status}>{status.label}</StatusPill>
              </div>
              <ChangeDomain appId={appId} domain={domain} />
            </div>
          );
        })}

        {items.length === 0 && !query.isLoading && (
          <p className="text-xs text-muted-foreground">
            {provisioned
              ? "No hostname points at this application yet."
              : "Deploy once, then point a hostname you own at this application."}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {adding === null ? (
            <Button variant="outline" size="xs" disabled={!provisioned} onClick={() => setAdding("")}>
              <Plus className="size-3" />
              Add domain
            </Button>
          ) : (
            <>
              <Input
                autoFocus
                value={adding}
                placeholder="app.mycompany.com"
                className="h-7 w-64 text-xs tabular-nums"
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                  if (e.key === "Escape") setAdding(null);
                }}
              />
              <Button size="xs" disabled={create.isPending || !parseDomainAddress(adding).valid} onClick={add}>
                {create.isPending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                Add
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setAdding(null)}>
                <X className="size-3" />
              </Button>
            </>
          )}
          <Link
            href={`/apps/${appId}/domains`}
            className="ml-auto text-xs text-fg-subtle transition-colors hover:text-foreground"
          >
            DNS records, SSL, Cloudflare →
          </Link>
        </div>
      </div>
    </Widget>
  );
}
