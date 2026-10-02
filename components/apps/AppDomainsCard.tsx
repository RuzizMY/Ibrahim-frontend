"use client";

// Domains on the application's overview, and the "change this hostname" control.
//
// There is no rename on the backend, and there should not be one: a domain row
// carries a DNS record, a certificate and (with Cloudflare) a published record
// id, and every one of those belongs to the OLD hostname. So a change is what it
// really is — add the new hostname, then remove the old one — in that order, so a
// new name that is refused (already taken, not a hostname) leaves the working
// domain untouched.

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

const clean = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

/** Pencil → input → Save. Adds the new hostname, then removes the old one. */
export function ChangeDomain({ appId, domain }: { appId: string; domain: AppDomain }) {
  const [draft, setDraft] = useState<string | null>(null);
  const create = useCreateAppDomain();
  const remove = useDeleteAppDomain();
  const busy = create.isPending || remove.isPending;

  if (draft === null) {
    return (
      <Button variant="outline" size="xs" onClick={() => setDraft(domain.domain)}>
        <Pencil className="size-3" />
        Change
      </Button>
    );
  }

  const next = clean(draft);
  const save = async () => {
    if (!next || next === domain.domain) {
      setDraft(null);
      return;
    }
    let created: AppDomain;
    try {
      created = await create.mutateAsync({
        id: appId,
        body: {
          domain: next,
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
          ? `Changed to ${created.domain} — publish its DNS record to make it live`
          : `Changed to ${created.domain}`,
      );
    } catch (err) {
      toast.error(
        `${created.domain} was added, but ${domain.domain} could not be removed: ${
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
        className="h-7 w-56 text-xs tabular-nums"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void save();
          if (e.key === "Escape") setDraft(null);
        }}
      />
      <Button size="xs" disabled={busy || !next} onClick={() => void save()}>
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
    const domain = clean(adding ?? "");
    if (!domain) return;
    create.mutate(
      { id: appId, body: { domain } },
      {
        onSuccess: (created) => {
          setAdding(null);
          toast.success(
            created.record
              ? `${created.domain} added — open Domains for the DNS record to publish`
              : `${created.domain} added`,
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
                  href={`https://${domain.domain}`}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-[13px] tabular-nums text-foreground hover:text-primary"
                >
                  {domain.domain}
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
                className="h-7 w-56 text-xs tabular-nums"
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                  if (e.key === "Escape") setAdding(null);
                }}
              />
              <Button size="xs" disabled={create.isPending || !clean(adding)} onClick={add}>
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
