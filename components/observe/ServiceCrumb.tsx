"use client";

// Topbar scope on a monitored service's page: `workspace / checkout-api ● healthy ⌄`.
// The menu lists the other services, so switching is one click from the page —
// the job the in-page "services / <name>" breadcrumb used to half-do.

import { useState } from "react";
import { EntityCrumb } from "@/components/layout/EntityNav";
import { useService, useServices } from "@/hooks/api/useObserve";
import { SERVICE_STATUS, normalizeServiceStatus } from "@/components/observe/service-status";

/** `/observe/<id>` (and anything under it) → the service id. */
export function serviceIdFromPath(pathname: string): string | null {
  const m = /^\/observe\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

export function ServiceCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const service = useService(id).data;
  // the list is only read while the menu is open
  const list = useServices({ limit: 100 }, { enabled: open });
  const state = service ? SERVICE_STATUS[normalizeServiceStatus(service.status)] : null;

  return (
    <EntityCrumb
      title={service?.name ?? "Service"}
      status={state}
      currentId={id}
      items={(list.data?.items ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        hint: s.env,
        status: SERVICE_STATUS[normalizeServiceStatus(s.status)].tone,
      }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={(sid) => `/observe/${sid}`}
      listHref="/observe"
      listLabel="All services"
      noun="services"
    />
  );
}
