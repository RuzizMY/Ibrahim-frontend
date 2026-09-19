"use client";

// Command history for one node (PLAN_2 P8). Live over SSE — every actuation shows
// who or what ran it, which is the acceptance criterion for this surface.

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Terminal } from "lucide-react";

import { StatusPill, type Status } from "@/components/ops";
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
import { cn } from "@/lib/utils";
import type { CommandStatus, NodeCommand } from "@/lib/api/endpoints/infra";

const STATUS_TONE: Record<CommandStatus, Status> = {
  pending: "neutral",
  dispatched: "info",
  ok: "ok",
  failed: "error",
  rejected: "error",
  timeout: "warn",
  cancelled: "neutral",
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
            <TableHead>action</TableHead>
            <TableHead>status</TableHead>
            <TableHead>actor</TableHead>
            <TableHead>issued</TableHead>
            <TableHead className="text-right">duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((command) => {
            const open = expanded === command.id;
            return (
              <Fragment key={command.id}>
                <TableRow
                  className={cn("cursor-pointer hover:bg-elev-3", open && "bg-elev-3")}
                  onClick={() => setExpanded(open ? null : command.id)}
                >
                  <TableCell className="text-fg-subtle">
                    {open ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-foreground">{command.action}</TableCell>
                  <TableCell>
                    <StatusPill status={STATUS_TONE[command.status]} className="w-[74px] justify-center">
                      {command.status}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{actorLabel(command)}</TableCell>
                  <TableCell className="font-mono text-[11px] tabular-nums text-fg-subtle">
                    {when(command.issuedAt)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {command.result?.durationMs != null ? `${command.result.durationMs}ms` : "—"}
                  </TableCell>
                </TableRow>
                {open && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="bg-elev-2 whitespace-normal">
                      <div className="space-y-3 py-2 text-xs">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Field label="Command id" value={command.id} mono />
                          <Field
                            label="Approved by"
                            value={command.approvedBy ?? "— (not a dual-control action)"}
                          />
                          <Field label="Dispatched" value={when(command.dispatchedAt)} mono />
                          <Field label="Settled" value={when(command.settledAt)} mono />
                          <Field
                            label="Exit code"
                            value={command.result?.exitCode != null ? String(command.result.exitCode) : "—"}
                            mono
                            tone={
                              command.result?.exitCode == null
                                ? undefined
                                : command.result.exitCode === 0
                                  ? "text-ok"
                                  : "text-error"
                            }
                          />
                          <Field label="Agent" value={command.result?.agentVersion ?? "—"} mono />
                        </div>
                        <Block label="Params" body={JSON.stringify(command.params, null, 2)} />
                        {command.result?.stdout && <Block label="stdout" body={command.result.stdout} />}
                        {command.result?.stderr && (
                          <Block label="stderr" body={command.result.stderr} className="text-error" />
                        )}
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

function Field({
  label,
  value,
  mono,
  tone,
}: {
  label: string;
  value: string;
  mono?: boolean;
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-fg-subtle">{label}</div>
      <div className={cn("text-foreground", mono && "font-mono break-all tabular-nums", tone)}>{value}</div>
    </div>
  );
}

function Block({ label, body, className }: { label: string; body: string; className?: string }) {
  return (
    <div className="space-y-1">
      <div className="font-mono text-[11px] text-fg-subtle">{label}</div>
      <pre
        className={cn(
          "max-h-48 overflow-auto rounded-md border border-border bg-card p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap break-all text-muted-foreground",
          className,
        )}
      >
        {body}
      </pre>
    </div>
  );
}
