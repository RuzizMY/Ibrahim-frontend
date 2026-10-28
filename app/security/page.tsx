"use client";

// BURPSUITE Phase 3 — security targets: what this workspace may test, within
// which scope, and where each one stands. Target → plan → run → finding.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crosshair, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, KpiRow, KpiTile, PageHeader, Pill } from "@/components/ops";
import { useSecurityRole, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityApprovalStatus } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { SettingsDialog } from "@/components/security/SettingsDialog";
import { TargetDialog } from "@/components/security/TargetDialog";
import { ApprovalPill, SOURCE_LABEL, SecurityRunStatusPill, day } from "@/components/security/shared";

type Filter = "all" | SecurityApprovalStatus;

export default function SecurityTargetsPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const { canWrite } = useSecurityRole();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState(false);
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
      New target
    </Button>
  ) : null;

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <PageHeader
        eyebrow="security · targets"
        title="Security"
        description="Scoped, approved security testing of your own applications and APIs. A target says what may be tested; nothing runs against one until an admin approves it."
        actions={
          <>
            <Button variant="outline" onClick={() => setSettings(true)}>
              <Settings2 className="mr-1.5 size-4" />
              Settings
            </Button>
            {newButton}
          </>
        }
      />

      {all.length > 0 && (
        <KpiRow>
          <KpiTile label="Approved targets" value={count("approved")} hint={`${live.length} in total`} />
          <KpiTile label="Awaiting approval" value={count("draft")} status={count("draft") > 0 ? "warn" : undefined} hint="drafts cannot be run" />
          <KpiTile label="Open findings" value={openFindings} status={openFindings > 0 ? "warn" : "ok"} hint="across all targets" />
          <KpiTile label="Approved, never run" value={neverRun} hint="open one and run its plan" />
        </KpiRow>
      )}

      <Frame crumbs={[slug, "security", "targets"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Active", count: live.length || undefined },
            { value: "approved", label: "Approved", count: count("approved") || undefined },
            { value: "draft", label: "Draft", count: count("draft") || undefined },
            { value: "archived", label: "Archived", count: count("archived") || undefined },
          ]}
        />
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load targets"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<Crosshair />}
            title={all.length === 0 ? "No security targets yet" : "No targets here"}
            description={
              all.length === 0
                ? "Add an API from the catalog or a URL you operate. The plan shows what would be checked before anything runs."
                : "Nothing matches this filter."
            }
            action={all.length === 0 ? newButton : undefined}
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Target</TableHead>
                <TableHead>Base URL</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead className="text-right">Open findings</TableHead>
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
                    <span className="font-mono">{target.scope.allowedMethods.join(" ")}</span>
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
                      <span className="text-xs text-fg-subtle">never run</span>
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
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
      {creating && <TargetDialog onClose={() => setCreating(false)} onSaved={(target) => router.push(`/security/targets/${target.id}`)} />}
    </div>
  );
}
