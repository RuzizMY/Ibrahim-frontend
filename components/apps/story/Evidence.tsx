"use client";

// docs/APPS.md — "each sentence must open the exact evidence". One link
// component so every sentence on an app page lands the same way: the route comes
// from `evidenceHref`, with the app's service name, environment and range applied.

import type { ReactNode } from "react";
import Link from "next/link";
import { useApplication } from "@/hooks/api/useApplications";
import type { Application, EvidenceLink } from "@/lib/api/endpoints/applications";
import { beforeEvidenceNavigate, evidenceHref, useAppScope, type LinkContext } from "@/lib/app-context";
import { cn } from "@/lib/utils";

/** The link context for one application — its slug is the telemetry `service.name`. */
export function useLinkContext(appId: string): LinkContext {
  const app = useApplication(appId).data as Application | undefined;
  const scope = useAppScope(appId);
  const env =
    app?.environments?.find((e) => e.id === scope.environmentId) ??
    app?.environments?.find((e) => e.slot === "production") ??
    app?.environments?.[0];
  return {
    appId,
    serviceName: app?.slug ?? "",
    ...(env ? { environmentSlot: env.slot } : {}),
    range: scope.range,
  };
}

export function Evidence({
  link,
  ctx,
  children,
  className,
}: {
  link: EvidenceLink | null;
  ctx: LinkContext;
  children: ReactNode;
  className?: string;
}) {
  if (!link) return <span className={className}>{children}</span>;
  return (
    <Link
      href={evidenceHref(link, ctx)}
      onClick={() => beforeEvidenceNavigate(link)}
      className={cn("transition-colors hover:text-foreground hover:underline", className)}
    >
      {children}
    </Link>
  );
}
