"use client";

// Workspace members management (Settings → Members). Membership is path-scoped
// to the active workspace; only admins/owners can mutate.
import { useState } from "react";
import { Loader2, Plus, Trash2, UserRound, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useMembers,
  useAddMember,
  useUpdateMemberRole,
  useRemoveMember,
} from "@/hooks/api/useWorkspaces";
import { useAuthStore } from "@/lib/auth-store";
import type { Member } from "@/lib/api/endpoints/workspaces";
import type { Role } from "@/lib/api/types";
import { isApiError } from "@/lib/api";

const ASSIGNABLE_ROLES: Role[] = ["viewer", "editor", "admin", "owner"];

const ROLE_BADGE: Record<Role, string> = {
  owner: "border-primary text-primary",
  admin: "border-emerald-500 text-emerald-500",
  editor: "border-sky-500 text-sky-500",
  viewer: "border-border text-muted-foreground",
};

function InviteForm({ workspaceId }: { workspaceId: string }) {
  const add = useAddMember();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");

  const canAdd = /.+@.+\..+/.test(email.trim()) && !add.isPending;

  const handleAdd = async () => {
    if (!canAdd) return;
    try {
      await add.mutateAsync({ workspaceId, email: email.trim(), role });
      toast.success(`Added ${email.trim()}.`);
      setEmail("");
      setRole("viewer");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not add member.");
    }
  };

  return (
    <div className="rounded-xl border border-border/60 p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Plus className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">Invite member</h3>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_160px_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label className="text-xs">Email</Label>
          <Input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@company.com"
            type="email"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Role</Label>
          <Select value={role} onValueChange={(v) => setRole((v as Role) ?? "viewer")}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSIGNABLE_ROLES.map((r) => (
                <SelectItem key={r} value={r} className="capitalize">
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={handleAdd} disabled={!canAdd}>
          {add.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Add
        </Button>
      </div>
    </div>
  );
}

function MemberRow({ member, workspaceId }: { member: Member; workspaceId: string }) {
  const updateRole = useUpdateMemberRole();
  const remove = useRemoveMember();

  const handleRole = async (role: Role) => {
    if (role === member.role) return;
    try {
      await updateRole.mutateAsync({ workspaceId, userId: member.userId, role });
      toast.success(`${member.email} is now ${role}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update role.");
    }
  };

  const handleRemove = async () => {
    if (!window.confirm(`Remove ${member.email} from this workspace?`)) return;
    try {
      await remove.mutateAsync({ workspaceId, userId: member.userId });
      toast.success(`Removed ${member.email}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove member.");
    }
  };

  const isOwner = member.role === "owner";

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/60 px-4 py-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
        <UserRound className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-medium">{member.name || member.email}</p>
          <Badge variant="outline" className={ROLE_BADGE[member.role]}>
            {member.role}
          </Badge>
        </div>
        <p className="truncate text-xs text-muted-foreground">{member.email}</p>
      </div>
      <Select
        value={member.role}
        onValueChange={(v) => handleRole((v as Role) ?? member.role)}
      >
        <SelectTrigger className="h-8 w-28 text-xs" disabled={isOwner || updateRole.isPending}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ASSIGNABLE_ROLES.map((r) => (
            <SelectItem key={r} value={r} className="capitalize">
              {r}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground hover:text-destructive"
        onClick={handleRemove}
        disabled={isOwner || remove.isPending}
        title={isOwner ? "Can't remove the owner" : "Remove member"}
      >
        {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
      </Button>
    </div>
  );
}

export function MembersPanel() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const query = useMembers(workspaceId ?? "");
  const members = query.data?.items ?? [];

  if (!workspaceId) {
    return (
      <div className="mx-auto max-w-2xl px-8 py-7 text-sm text-muted-foreground">
        No active workspace selected.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-8 py-7">
      <InviteForm workspaceId={workspaceId} />

      <div className="space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Members
        </p>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={members.length === 0}
          emptyIcon={Users}
          emptyTitle="No members yet"
          emptyText="Invite teammates by email to collaborate in this workspace."
          onRetry={() => query.refetch()}
        >
          <div className="space-y-2">
            {members.map((m) => (
              <MemberRow key={m.userId} member={m} workspaceId={workspaceId} />
            ))}
          </div>
        </QueryState>
      </div>
    </div>
  );
}
