"use client";

// BURPSUITE Phase 3 — one target: what was approved, the plan a run would
// follow, and what its runs have found. Approving is the admin's act here.
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Frame, Notice, PageHeader, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import {
  useApproveSecurityTarget,
  useDeleteSecurityTarget,
  useSecurityFindings,
  useSecurityRole,
  useSecurityRuns,
  useSecurityTarget,
  useUpdateSecurityTarget,
} from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { PlanBuilder } from "@/components/security/PlanBuilder";
import { SpecDiffPanel } from "@/components/security/SpecDiffPanel";
import { TargetDialog } from "@/components/security/TargetDialog";
import {
  AUTH_LABEL,
  ApprovalPill,
  EndpointLabel,
  Field,
  SOURCE_LABEL,
  SecurityRunStatusPill,
  SeverityPill,
  when,
} from "@/components/security/shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

export default function SecurityTargetPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const slug = useWorkspaceSlug();
  const { canWrite, canApprove } = useSecurityRole();
  const { data: target, isLoading, error } = useSecurityTarget(id);
  const runs = useSecurityRuns({ targetId: id, limit: 5 });
  const findings = useSecurityFindings({ targetId: id, status: "open", limit: 8 });
  const update = useUpdateSecurityTarget();
  const approve = useApproveSecurityTarget();
  const remove = useDeleteSecurityTarget();
  const [editing, setEditing] = useState(false);

  if (isLoading) return <p className="p-6 text-xs text-fg-subtle">Loading…</p>;
  if (error || !target) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-xs text-error">{message(error, "Could not load the target")}</p>
        <Link href="/security" className="text-xs underline underline-offset-2">
          Back to targets
        </Link>
      </div>
    );
  }

  const onApprove = () => {
    const production = target.environment === "production" ? "\n\nThis is a PRODUCTION target." : "";
    if (!window.confirm(`Approve ${target.name} for security testing?\n\n${target.baseUrl}\nMethods: ${target.scope.allowedMethods.join(", ")}${production}\n\nThis says the workspace may test this target within that scope.`)) return;
    approve.mutate(target.id, {
      onSuccess: () => toast.success(`${target.name} approved`),
      onError: (err) => toast.error(message(err, "Could not approve the target")),
    });
  };

  const setStatus = (approvalStatus: "draft" | "archived") =>
    update.mutate(
      { id: target.id, body: { approvalStatus } },
      {
        onSuccess: () => toast.info(approvalStatus === "archived" ? "Archived — its runs and findings are kept" : "Back to draft — it needs approving before it can run"),
        onError: (err) => toast.error(message(err, "Could not update the target")),
      },
    );

  const onDelete = () => {
    if (!window.confirm(`Delete ${target.name}?\n\nThis also deletes every run and finding of this target, and cannot be undone. Archive it instead to keep them.`)) return;
    remove.mutate(target.id, {
      onSuccess: () => {
        toast.info(`${target.name} deleted`);
        router.push("/security");
      },
      onError: (err) => toast.error(message(err, "Could not delete the target")),
    });
  };

  const scope = target.scope;
  const openItems = findings.data?.items ?? [];
  const runItems = runs.data?.items ?? [];

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <PageHeader
        eyebrow={
          <Link href="/security" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            security · targets
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {target.name}
            <ApprovalPill status={target.approvalStatus} />
          </span>
        }
        description={target.description || undefined}
        actions={
          <>
            {canWrite && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="mr-1.5 size-4" />
                Edit
              </Button>
            )}
            {canWrite && target.approvalStatus !== "archived" && (
              <Button variant="outline" onClick={() => setStatus("archived")} disabled={update.isPending}>
                <Archive className="mr-1.5 size-4" />
                Archive
              </Button>
            )}
            {canWrite && target.approvalStatus === "archived" && (
              <Button variant="outline" onClick={() => setStatus("draft")} disabled={update.isPending}>
                <ArchiveRestore className="mr-1.5 size-4" />
                Restore to draft
              </Button>
            )}
            {canApprove && (
              <Button variant="ghost" size="icon" title="Delete target" onClick={onDelete} disabled={remove.isPending}>
                <Trash2 className="size-4 text-error" />
              </Button>
            )}
            {canApprove && target.approvalStatus === "draft" && (
              <Button onClick={onApprove} disabled={approve.isPending}>
                <ShieldCheck className="mr-1.5 size-4" />
                Approve
              </Button>
            )}
          </>
        }
      />

      {target.environment === "production" && (
        <Notice tone="warn">
          Production target. Passive runs read the specification and send nothing here. Anything that sends requests to production will
          need an admin-level workspace setting before it is allowed.
        </Notice>
      )}
      {target.approvalStatus === "draft" && !canApprove && (
        <Notice tone="neutral">This target is a draft. A workspace admin has to approve it before it can be run.</Notice>
      )}

      <Frame crumbs={[slug, "security", "targets", target.name]}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Panel title="Target">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Field label="Base URL" className="col-span-2">
                <span className="break-all font-mono text-xs">{target.baseUrl}</span>
              </Field>
              <Field label="Environment">{target.environment}</Field>
              <Field label="Source">
                {target.sourceKind === "catalog_api" && target.sourceRef ? (
                  <Link href={`/api-catalog/${target.sourceRef}`} className="hover:underline">
                    {SOURCE_LABEL[target.sourceKind]}
                  </Link>
                ) : (
                  SOURCE_LABEL[target.sourceKind]
                )}
              </Field>
              <Field label="Authentication">
                {AUTH_LABEL[target.authProfile.kind]}
                {target.authProfile.kind !== "none" && (
                  <span className={target.authProfile.hasSecret ? "text-xs text-fg-subtle" : "text-xs text-warn"}>
                    {" "}
                    · {target.authProfile.hasSecret ? "credential stored" : "no credential stored"}
                  </span>
                )}
              </Field>
              <Field label="Rate limit">
                <span className="tabular-nums">
                  {target.rateLimits.requestsPerSecond}/s · {target.rateLimits.concurrency} at once
                </span>
              </Field>
              <Field label="Approved">{target.approvedAt ? when(target.approvedAt) : "not approved"}</Field>
              <Field label="Tags">{target.tags.length > 0 ? target.tags.join(", ") : "—"}</Field>
            </div>
          </Panel>
          <Panel title="Scope" meta="what a run may touch">
            <div className="space-y-3">
              <Field label="Methods a run may send">
                <span className="font-mono text-xs">{scope.allowedMethods.join(" ")}</span>
              </Field>
              <Field label="Allowed paths">
                {scope.allowedPaths.length === 0 ? (
                  <span className="text-xs text-muted-foreground">every path that is not blocked</span>
                ) : (
                  <ul className="font-mono text-xs text-muted-foreground">
                    {scope.allowedPaths.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </Field>
              <Field label="Blocked paths">
                {scope.blockedPaths.length === 0 ? (
                  <span className="text-xs text-muted-foreground">none</span>
                ) : (
                  <ul className="font-mono text-xs text-muted-foreground">
                    {scope.blockedPaths.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </Field>
            </div>
          </Panel>
        </div>
      </Frame>

      <Frame crumbs={[slug, "security", target.name, "plan"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <PlanBuilder target={target} />
      </Frame>

      {(target.sourceKind === "catalog_api" || target.sourceKind === "catalog_spec_version") && (
        <Frame
          crumbs={[slug, "security", target.name, "specification changes"]}
          bodyClassName="p-0 space-y-0 sm:p-0"
          right={
            <>
              <Link href={`/security/schedules?target=${target.id}`} className="text-fg-subtle hover:text-foreground">
                Schedules
              </Link>
              <Link href={`/security/gates?target=${target.id}`} className="text-fg-subtle hover:text-foreground">
                Gates
              </Link>
            </>
          }
        >
          <SpecDiffPanel targetId={target.id} />
        </Frame>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Frame
          crumbs={[slug, "security", target.name, "open findings"]}
          bodyClassName="p-0 space-y-0 sm:p-0"
          right={
            <Link href={`/security/findings?target=${target.id}`} className="text-fg-subtle hover:text-foreground">
              All findings
            </Link>
          }
        >
          {openItems.length === 0 ? (
            <p className="p-4 text-xs text-fg-subtle">{findings.isLoading ? "Loading…" : "No open findings."}</p>
          ) : (
            <Table>
              <TableBody>
                {openItems.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="w-[82px]">
                      <SeverityPill severity={f.severity} />
                    </TableCell>
                    <TableCell className="max-w-0">
                      <Link href={`/security/findings?target=${target.id}&finding=${f.id}`} className="block truncate text-foreground hover:underline">
                        {f.title}
                      </Link>
                      <EndpointLabel method={f.method} path={f.path} className="text-[11px]" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Frame>

        <Frame
          crumbs={[slug, "security", target.name, "runs"]}
          bodyClassName="p-0 space-y-0 sm:p-0"
          right={
            <>
              <Link href={`/security/traffic?target=${target.id}`} className="text-fg-subtle hover:text-foreground">
                Traffic
              </Link>
              <Link href={`/security/runs?target=${target.id}`} className="text-fg-subtle hover:text-foreground">
                All runs
              </Link>
            </>
          }
        >
          {runItems.length === 0 ? (
            <p className="p-4 text-xs text-fg-subtle">{runs.isLoading ? "Loading…" : "Never run."}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Run</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">New</TableHead>
                  <TableHead className="text-right">Seen again</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runItems.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/security/runs/${r.id}`} className="text-xs tabular-nums text-foreground hover:underline">
                        {when(r.startedAt ?? r.createdAt)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <SecurityRunStatusPill status={r.status} />
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{r.summary?.findingsCreated ?? "—"}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{r.summary?.findingsUpdated ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Frame>
      </div>

      {editing && <TargetDialog target={target} onClose={() => setEditing(false)} />}
    </div>
  );
}
