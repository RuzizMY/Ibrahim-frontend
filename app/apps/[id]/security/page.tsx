"use client";

// docs/APPS.md "Security & testing → Security" — app-level posture in one place: what
// the build scans found in the release that is live, and the open findings on the
// security targets made from this environment. Managing a finding stays on
// /security; this page is scoped so nobody searches for the application there.

import { use } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta, StatusPill, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AppSection } from "@/components/apps/story/AppSection";
import { SafetySetupAction } from "@/components/apps/story/SafetySetupSheet";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
import { useAppOverview } from "@/hooks/api/useApplications";
import { useSecurityFindings } from "@/hooks/api/useSecurity";
import type { AppRelation } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";

const SEVERITY_TONE: Record<string, Status> = { critical: "error", high: "error", medium: "warn", low: "info", info: "neutral" };

export default function AppSecurityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const scope = useAppScope(id);
  const ctx = useLinkContext(id);
  const overview = useAppOverview(id, { ...(scope.environmentId ? { environmentId: scope.environmentId } : {}), range: scope.range });
  const { query, items } = useScopedRelations(id, "security_target");
  const build = overview.data?.confidence.filter((c) => c.id === "scan" || c.id === "signature") ?? [];
  const affecting = overview.data?.attention.filter((a) => a.area === "security") ?? [];

  return (
    <AppSection
      appId={id}
      eyebrow="protect & test · security"
      title="Security"
      description="Build findings in the live release, plus open findings from testing this environment — and which of them affect what is serving."
    >
      <Frame crumbs={["security", "what affects this release"]}>
        {affecting.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing high or critical affects what is live in this environment.</p>
        ) : (
          <ul className="space-y-2">
            {affecting.map((a) => (
              <li key={a.id} className="text-xs">
                <Evidence link={a.link} ctx={ctx} className="text-foreground">
                  {a.title}
                </Evidence>
                {a.evidence && <div className="text-[11px] text-fg-subtle">{a.evidence}</div>}
              </li>
            ))}
          </ul>
        )}
        {build.length > 0 && (
          <Meta className="mt-3 block text-[11px]" parts={build.map((c) => `${c.label}: ${c.detail}`)} />
        )}
        {build.some((c) => c.setup) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {build.map((c) => (
              <SafetySetupAction key={c.id} appId={id} item={c} />
            ))}
          </div>
        )}
      </Frame>

      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error}>
        {items.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="No security target for this environment"
            description="Create one from this environment on /security and its findings appear here, matched by id."
            action={
              <Button variant="outline" size="sm" render={<Link href="/security/targets" />}>
                Security targets
              </Button>
            }
          />
        ) : (
          items.map((t) => <TargetFindings key={t.key} target={t} />)
        )}
      </QueryState>
    </AppSection>
  );
}

function TargetFindings({ target }: { target: AppRelation }) {
  const findings = useSecurityFindings({ targetId: target.entity.id, status: "open", limit: 50 });
  const rows = findings.data?.items ?? [];
  return (
    <Frame
      crumbs={["security", target.entity.name]}
      right={
        <Link href={`/security/targets/${target.entity.id}`} className="text-xs text-fg-subtle hover:text-foreground">
          Open target →
        </Link>
      }
    >
      <QueryState
        isLoading={findings.isLoading}
        isError={findings.isError}
        error={findings.error}
        isEmpty={rows.length === 0}
        emptyIcon={ShieldCheck}
        emptyTitle="No open findings"
        className="py-6"
      >
        <ul className="-mx-1">
          {rows.map((f) => (
            <li key={f.id} className="flex h-9 items-center gap-3 border-b border-border px-1 text-xs last:border-b-0">
              <StatusPill status={SEVERITY_TONE[f.severity] ?? "neutral"} className="w-[74px] justify-center">
                {f.severity}
              </StatusPill>
              <Link
                href={`/security/findings?target=${target.entity.id}&finding=${f.id}`}
                className="min-w-0 flex-1 truncate text-foreground hover:underline"
              >
                {f.title}
              </Link>
              {f.path && <span className="hidden truncate text-fg-subtle sm:inline">{f.method} {f.path}</span>}
            </li>
          ))}
        </ul>
      </QueryState>
    </Frame>
  );
}
