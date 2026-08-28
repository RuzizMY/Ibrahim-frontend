"use client";

// Command history for one node (PLAN_2 P8). Live over SSE — every actuation shows
// who or what ran it, which is the acceptance criterion for this surface.

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Terminal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { QueryState } from "@/components/api/QueryState";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useNodeCommandStream, useNodeCommands } from "@/hooks/api/useInfra";
import { useAuthStore } from "@/lib/auth-store";
import type { CommandStatus, NodeCommand } from "@/lib/api/endpoints/infra";

const STATUS_CLASS: Record<CommandStatus, string> = {
  pending: "border-muted-foreground text-muted-foreground",
  dispatched: "border-primary text-primary",
  ok: "border-emerald-500 text-emerald-500",
  failed: "border-destructive text-destructive",
  rejected: "border-destructive text-destructive",
  timeout: "border-amber-500 text-amber-500",
  cancelled: "border-muted-foreground text-muted-foreground",
};

function when(iso: string | null): string {
  if (!iso) return "—";
  const diff = Date.now() - Date.parse(iso);
  if (diff < 60_000) return `${Math.max(1, Math.round(diff / 1000))}s ago`;
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString();
}

export function CommandHistory({ nodeId }: { nodeId: string }) {
  const commandsQuery = useNodeCommands(nodeId);
  useNodeCommandStream(nodeId);

  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const membersQuery = useMembers(workspaceId ?? "");
  const [expanded, setExpanded] = useState<string | null>(null);

  const items = commandsQuery.data?.items ?? [];

  /** Automated commands record the rule/schedule id as actor, not a user. */
  function actorLabel(command: NodeCommand): string {
    if (command.actor.type !== "user") return `${command.actor.type}:${command.actor.id ?? "—"}`;
    const member = membersQuery.data?.items.find((m) => m.userId === command.actor.id);
    return member?.name || member?.email || command.actor.id || "—";
  }

  return (
    <QueryState
      isLoading={commandsQuery.isLoading}
      isError={commandsQuery.isError}
      error={commandsQuery.error}
      isEmpty={items.length === 0}
      emptyIcon={Terminal}
      emptyTitle="No commands yet"
      emptyText="Commands issued to this node appear here, with their result and who ran them."
      onRetry={() => commandsQuery.refetch()}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>Action</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Actor</TableHead>
            <TableHead>Issued</TableHead>
            <TableHead className="text-right">Duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((command) => {
            const open = expanded === command.id;
            return (
              <Fragment key={command.id}>
                <TableRow
                  className="cursor-pointer"
                  onClick={() => setExpanded(open ? null : command.id)}
                >
                  <TableCell className="text-muted-foreground">
                    {open ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{command.action}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={STATUS_CLASS[command.status]}>
                      {command.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{actorLabel(command)}</TableCell>
                  <TableCell className="text-muted-foreground">{when(command.issuedAt)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {command.result?.durationMs != null ? `${command.result.durationMs}ms` : "—"}
                  </TableCell>
                </TableRow>
                {open && (
                  <TableRow>
                    <TableCell colSpan={6} className="bg-muted/30">
                      <div className="space-y-3 py-2 text-xs">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Field label="Command id" value={command.id} mono />
                          <Field
                            label="Approved by"
                            value={command.approvedBy ?? "— (not a dual-control action)"}
                          />
                          <Field label="Dispatched" value={when(command.dispatchedAt)} />
                          <Field label="Settled" value={when(command.settledAt)} />
                          <Field
                            label="Exit code"
                            value={command.result?.exitCode != null ? String(command.result.exitCode) : "—"}
                          />
                          <Field label="Agent" value={command.result?.agentVersion ?? "—"} />
                        </div>
                        <Block label="Params" body={JSON.stringify(command.params, null, 2)} />
                        {command.result?.stdout && <Block label="stdout" body={command.result.stdout} />}
                        {command.result?.stderr && <Block label="stderr" body={command.result.stderr} />}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </QueryState>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-muted-foreground">{label}</div>
      <div className={mono ? "font-mono break-all" : ""}>{value}</div>
    </div>
  );
}

function Block({ label, body }: { label: string; body: string }) {
  return (
    <div className="space-y-1">
      <div className="text-muted-foreground">{label}</div>
      <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono">
        {body}
      </pre>
    </div>
  );
}
