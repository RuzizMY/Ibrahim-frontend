"use client";

// docs/TEAMS.md TM3 — who may open ONE object. No grants: open to everyone with
// access to its module. The first grant restricts it to its grantees (admins
// always keep it). Shown only to admins and module managers — the GET refuses
// anyone else, and then this renders nothing.
import { useState } from "react";
import { Loader2, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Frame, Notice, StatusPill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useGrantObject, useObjectAccess, useRevokeObjectGrant } from "@/hooks/api/useTeams";
import { isApiError } from "@/lib/api";
import type { RestrictableType } from "@/lib/api/endpoints/teams";
import { SubjectPicker, fmtDate, levelTone, useActorRole, type Subject } from "./shared";

const NOUN: Record<RestrictableType, string> = {
  application: "application",
  environment: "environment",
  k8s_cluster: "cluster",
  infra_node: "node",
};

export function ObjectAccess({
  resourceType,
  resourceId,
  className,
}: {
  resourceType: RestrictableType;
  resourceId: string | null | undefined;
  className?: string;
}) {
  const role = useActorRole();
  // a viewer can never manage access; skip the request entirely
  const q = useObjectAccess(resourceType, resourceId, role !== null && role !== "viewer");
  const grant = useGrantObject();
  const revoke = useRevokeObjectGrant();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [level, setLevel] = useState<"view" | "operate">("operate");

  if (!resourceId || !q.data) return null;
  const data = q.data;
  const noun = NOUN[resourceType];

  const add = async () => {
    if (!subject) return;
    if (
      !data.restricted &&
      !(await confirmAction({
        title: `Restrict this ${noun} to the people you grant?`,
        description: `The first grant restricts this ${noun}: only its grantees (and admins) will see it.`,
        confirmLabel: "Grant and restrict",
        tone: "danger",
      }))
    )
      return;
    try {
      await grant.mutateAsync({ type: resourceType, id: resourceId, subjectKind: subject.kind, subjectId: subject.id, level });
      setSubject(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not grant access.");
    }
  };

  return (
    <Frame
      className={className}
      crumbs={[noun, "Who can open it"]}
      right={
        data.restricted ? (
          <StatusPill status="warn">
            <Lock className="size-3" /> restricted
          </StatusPill>
        ) : (
          <StatusPill status="ok">
            <LockOpen className="size-3" /> open
          </StatusPill>
        )
      }
      bodyClassName="space-y-2"
    >
      {data.grants.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Open to everyone with module access.</p>
      ) : (
        <ul className="divide-y divide-border">
          {data.grants.map((g) => (
            <li key={g.id} className="flex items-center gap-3 py-1.5 text-[13px]">
              <span className="w-12 text-[11px] text-fg-subtle">{g.subjectKind}</span>
              <span className="min-w-0 flex-1 truncate">{g.subjectName ?? g.subjectId}</span>
              <StatusPill status={g.expired ? "warn" : levelTone(g.level)} className="w-[74px] justify-center">
                {g.expired ? "expired" : g.level}
              </StatusPill>
              {g.expiresAt && <span className="hidden text-[11px] tabular-nums text-fg-subtle sm:block">until {fmtDate(g.expiresAt)}</span>}
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-fg-subtle hover:text-error"
                title={data.grants.length === 1 ? `Removing the last grant opens this ${noun} again` : "Remove"}
                onClick={async () => {
                  const who = g.subjectName ?? g.subjectId;
                  const last = data.grants.length === 1;
                  const ok = await confirmAction({
                    title: `Remove ${who}'s access to this ${noun}?`,
                    description: last
                      ? `This is the last grant, so the ${noun} becomes unrestricted: open to every member whose workspace role and module access allow it.`
                      : `${who} can no longer open this ${noun} through this grant. Admins always keep access.`,
                    confirmLabel: last ? "Remove and open" : "Remove",
                    tone: last ? "danger" : "default",
                  });
                  if (!ok) return;
                  revoke.mutate(g.id, { onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove.") });
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!data.restricted && (
        <Notice tone="warn">Granting access to a team or person restricts this {noun} to its grantees. Admins always keep access.</Notice>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
        <SubjectPicker value={subject} onChange={setSubject} />
        <Select value={level} onValueChange={(v) => setLevel((v as "view" | "operate" | null) ?? "operate")}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="view">View</SelectItem>
            <SelectItem value="operate">Operate</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" className="h-8" onClick={add} disabled={!subject || grant.isPending}>
          {grant.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          Grant
        </Button>
      </div>
    </Frame>
  );
}
