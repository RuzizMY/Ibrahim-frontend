"use client";

// BURPSUITE Phase 3 — protected apps (security targets): what this workspace may
// check, and where each one stands. Target → plan → run → finding underneath;
// the screen says it as app → check → issue.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, KpiRow, KpiTile, PageHeader, Pill } from "@/components/ops";
import { useSecurityRole, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityApprovalStatus } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { ProtectAppDialog } from "@/components/security/ProtectAppDialog";
import { APPROVAL_LABEL, ApprovalPill, SOURCE_LABEL, SecurityRunStatusPill, day } from "@/components/security/shared";

type Filter = "all" | SecurityApprovalStatus;

export default function ProtectedAppsPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const { canWrite } = useSecurityRole();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  // one unfiltered read feeds the tiles and the chip counts; the chips filter it locally
  const { data, isLoading, error } = useSecurityTargets({ limit: 200 });
  const all = data?.items ?? [];
  const items = filter === "all" ? all.filter((t) => t.approvalStatus !== "archived") : all.filter((t) => t.approvalStatus === filter);
  const count = (status: SecurityApprovalStatus) => all.filter((t) => t.approvalStatus === status).length;
  const live = all.filter((t) => t.approvalStatus !== "archived");
  const openFindings = live.reduce((n, t) => n + t.openFindings, 0);
  const neverRun = live.filter((t) => t.approvalStatus === "approved" && !t.lastRun).length;

  const newButton = canWrite ? (
    <Button onClick={() => setCreating(true)} className="cta">
      <Plus className="mr-1 size-4" />
      Protect an app
    </Button>
  ) : null;

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Protected apps"
        description="The apps you own and want kept safe. We only check an app after an admin approves it, and only in the way you chose."
        empty={!isLoading && !error && all.length === 0}
        actions={newButton}
      />

      {all.length > 0 && (
        <KpiRow>
          <KpiTile label="Ready to check" value={count("approved")} hint={`${live.length} protected in total`} />
          <KpiTile label="Needs approval" value={count("draft")} status={count("draft") > 0 ? "warn" : undefined} hint="an admin approves before any check" />
          <KpiTile label="Issues to resolve" value={openFindings} status={openFindings > 0 ? "warn" : "ok"} hint="across all apps" />
          <KpiTile label="Ready for a first check" value={neverRun} hint="open one and start a check" />
        </KpiRow>
      )}

      <Frame crumbs={[slug, "security", "Protected apps"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Active", count: live.length || undefined },
            { value: "approved", label: "Ready to check", count: count("approved") || undefined },
            { value: "draft", label: APPROVAL_LABEL.draft[0].toUpperCase() + APPROVAL_LABEL.draft.slice(1), count: count("draft") || undefined },
            { value: "archived", label: "Archived", count: count("archived") || undefined },
          ]}
        />
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load your protected apps"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<ShieldCheck />}
            title={all.length === 0 ? "No protected apps yet" : "Nothing here"}
            description={
              all.length === 0
                ? "Add an app you own — from this workspace, the API catalog, or by its address. You will see exactly what we check before anything runs."
                : "Nothing matches this filter."
            }
            action={all.length === 0 ? newButton : undefined}
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>App</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>What we may check</TableHead>
                <TableHead>Safe to check?</TableHead>
                <TableHead>Last check</TableHead>
                <TableHead className="text-right">Issues</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((target) => (
                <TableRow key={target.id}>
                  <TableCell>
                    <Link href={`/security/targets/${target.id}`} className="font-medium text-foreground hover:underline">
                      {target.name}
                    </Link>
                    <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
                      {target.environment === "production" ? <Pill className="bg-warn/12 text-warn">production</Pill> : target.environment}
                      <span>· {SOURCE_LABEL[target.sourceKind]}</span>
                    </p>
                  </TableCell>
                  <TableCell className="max-w-[280px] truncate font-mono text-xs text-muted-foreground">{target.baseUrl}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <span>
                      {target.scope.allowedMethods.every((m) => ["GET", "HEAD", "OPTIONS"].includes(m)) ? "Read only" : "Read and change"}
                    </span>
                    {(target.scope.allowedPaths.length > 0 || target.scope.blockedPaths.length > 0) && (
                      <p className="tabular-nums text-fg-subtle">
                        {target.scope.allowedPaths.length > 0 ? `${target.scope.allowedPaths.length} allowed` : "all paths"}
                        {target.scope.blockedPaths.length > 0 ? ` · ${target.scope.blockedPaths.length} blocked` : ""}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <ApprovalPill status={target.approvalStatus} />
                  </TableCell>
                  <TableCell>
                    {target.lastRun ? (
                      <Link href={`/security/runs/${target.lastRun.id}`} className="inline-flex items-center gap-2">
                        <SecurityRunStatusPill status={target.lastRun.status} />
                        <span className="text-xs tabular-nums text-fg-subtle">{day(target.lastRun.createdAt)}</span>
                      </Link>
                    ) : (
                      <span className="text-xs text-fg-subtle">not checked yet</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {target.openFindings > 0 ? (
                      <Link href={`/security/findings?target=${target.id}`} className="text-warn hover:underline">
                        {target.openFindings}
                      </Link>
                    ) : (
                      <span className="text-fg-subtle">0</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Frame>
      {creating && <ProtectAppDialog onClose={() => setCreating(false)} onSaved={(target) => router.push(`/security/targets/${target.id}`)} />}
    </div>
  );
}
