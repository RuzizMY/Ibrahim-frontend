"use client";

// Workspace members management (Settings → Members). Membership is path-scoped
// to the active workspace; only admins/owners can mutate. Controls follow the
// caller's own role so nobody is offered a button the API would refuse.
import { useState } from "react";
import { Check, Copy, KeyRound, Loader2, Plus, Trash2, UserRound, Users, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useMembers,
  useAddMember,
  useUpdateMemberRole,
  useRemoveMember,
  useResetMemberPassword,
} from "@/hooks/api/useWorkspaces";
import { useAuthStore } from "@/lib/auth-store";
import type { Member } from "@/lib/api/endpoints/workspaces";
import type { Role } from "@/lib/api/types";
import { isApiError } from "@/lib/api";

const ALL_ROLES: Role[] = ["viewer", "editor", "admin", "owner"];
const MIN_PASSWORD = 8;

const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };

const ROLE_BADGE: Record<Role, string> = {
  owner: "border-primary text-primary",
  admin: "border-emerald-500 text-emerald-500",
  editor: "border-sky-500 text-sky-500",
  viewer: "border-border text-muted-foreground",
};

/** Only an owner grants or takes away the owner role (§4.2). */
const assignableRoles = (actor: Role | null): Role[] =>
  actor === "owner" ? ALL_ROLES : ALL_ROLES.filter((r) => r !== "owner");

/** 16 characters from an unambiguous alphabet — no 0/O or 1/l/I to misread when sharing it. */
function generatePassword(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function PasswordField({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  id: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`At least ${MIN_PASSWORD} characters`}
        autoComplete="new-password"
        className="font-mono"
      />
      <Button type="button" variant="outline" size="icon" onClick={() => onChange(generatePassword())} title="Generate">
        <Wand2 className="h-4 w-4" />
      </Button>
      <Button type="button" variant="outline" size="icon" onClick={copy} disabled={!value} title="Copy">
        {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  );
}

function InviteForm({ workspaceId, actorRole }: { workspaceId: string; actorRole: Role | null }) {
  const add = useAddMember();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  // Opened when the API answers user_not_found: nobody has an account under this
  // email, so the admin names them and issues a starting password.
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  const emailOk = /.+@.+\..+/.test(email.trim());
  const canAdd =
    emailOk && !add.isPending && (!creating || (name.trim().length > 0 && password.length >= MIN_PASSWORD));

  const reset = () => {
    setEmail("");
    setRole("viewer");
    setCreating(false);
    setName("");
    setPassword("");
  };

  const handleAdd = async () => {
    if (!canAdd) return;
    const who = email.trim();
    try {
      const res = await add.mutateAsync({
        workspaceId,
        email: who,
        role,
        ...(creating ? { name: name.trim(), password } : {}),
      });
      toast.success(
        res.accountCreated
          ? `Created an account for ${who}. Share the starting password with them privately.`
          : `Added ${who}.`,
      );
      reset();
    } catch (err) {
      if (isApiError(err) && err.code === "user_not_found") {
        setCreating(true);
        return;
      }
      toast.error(isApiError(err) ? err.message : "Could not add member.");
    }
  };

  return (
    <div className="rounded-xl border border-border/60 p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Plus className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">Add member</h3>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_160px_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="member-email">Email</Label>
          <Input
            id="member-email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              // a different address may well have an account — ask again
              if (creating) setCreating(false);
            }}
            placeholder="teammate@company.com"
            type="email"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Role</Label>
          <Select value={role} onValueChange={(v) => setRole((v as Role | null) ?? "viewer")}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {assignableRoles(actorRole).map((r) => (
                <SelectItem key={r} value={r} className="capitalize">
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!creating && (
          <Button onClick={handleAdd} disabled={!canAdd}>
            {add.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Add
          </Button>
        )}
      </div>

      {creating && (
        <div className="space-y-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
          <p className="text-xs text-muted-foreground">
            No account uses <span className="font-medium text-foreground">{email.trim()}</span> yet. Create one with
            a starting password and give it to them privately. The account only joins this workspace.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="member-name">Name</Label>
              <Input id="member-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="member-password">Starting password</Label>
              <PasswordField id="member-password" value={password} onChange={setPassword} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreating(false)} disabled={add.isPending}>
              Cancel
            </Button>
            <Button onClick={handleAdd} disabled={!canAdd}>
              {add.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create account &amp; add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ResetPasswordDialog({
  member,
  workspaceId,
  onClose,
}: {
  member: Member;
  workspaceId: string;
  onClose: () => void;
}) {
  const resetPassword = useResetMemberPassword();
  const [password, setPassword] = useState("");

  const handleReset = async () => {
    try {
      await resetPassword.mutateAsync({ workspaceId, userId: member.userId, password });
      toast.success(`Password reset. ${member.email} was signed out everywhere.`);
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not reset password.");
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Set a new password for {member.name || member.email}. They are signed out everywhere and must use the
            new password. Share it with them privately.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="reset-password">New password</Label>
          <PasswordField id="reset-password" value={password} onChange={setPassword} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={resetPassword.isPending}>
            Cancel
          </Button>
          <Button onClick={handleReset} disabled={password.length < MIN_PASSWORD || resetPassword.isPending}>
            {resetPassword.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Reset password
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemberRow({
  member,
  workspaceId,
  actorRole,
  actorId,
  ownerCount,
}: {
  member: Member;
  workspaceId: string;
  actorRole: Role | null;
  actorId: string | null;
  ownerCount: number;
}) {
  const updateRole = useUpdateMemberRole();
  const remove = useRemoveMember();
  const [resetting, setResetting] = useState(false);

  const isSelf = member.userId === actorId;
  const isOwner = member.role === "owner";
  const isAdmin = actorRole !== null && ROLE_RANK[actorRole] >= ROLE_RANK.admin;
  const lastOwner = isOwner && ownerCount <= 1;

  // Mirrors the API: admins manage members, only owners touch owner rows, and
  // the workspace always keeps one owner.
  const roleLock = !isAdmin
    ? "Only an admin or owner can change roles"
    : isOwner && actorRole !== "owner"
      ? "Only an owner can change an owner's role"
      : lastOwner
        ? "The workspace must keep at least one owner"
        : null;
  const removeLock = lastOwner
    ? "The workspace must keep at least one owner"
    : isSelf
      ? null
      : !isAdmin
        ? "Only an admin or owner can remove members"
        : isOwner && actorRole !== "owner"
          ? "Only an owner can remove an owner"
          : null;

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
    const prompt = isSelf ? "Leave this workspace?" : `Remove ${member.email} from this workspace?`;
    if (!window.confirm(prompt)) return;
    try {
      await remove.mutateAsync({ workspaceId, userId: member.userId });
      toast.success(isSelf ? "You left the workspace." : `Removed ${member.email}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove member.");
    }
  };

  // an owner row can be moved to any role; everyone else only among the roles the actor may grant
  const roleOptions = assignableRoles(actorRole);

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
          {isSelf && <span className="text-[10px] uppercase tracking-wider text-muted-foreground">you</span>}
        </div>
        <p className="truncate text-xs text-muted-foreground">{member.email}</p>
      </div>
      <span title={roleLock ?? undefined}>
        <Select value={member.role} onValueChange={(v) => handleRole((v as Role | null) ?? member.role)}>
          <SelectTrigger className="h-8 w-28 text-xs" disabled={roleLock !== null || updateRole.isPending}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(roleOptions.includes(member.role) ? roleOptions : [member.role, ...roleOptions]).map((r) => (
              <SelectItem key={r} value={r} className="capitalize">
                {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
      {isAdmin && (
        <span title={member.passwordReset.allowed ? "Reset password" : (member.passwordReset.reason ?? undefined)}>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            onClick={() => setResetting(true)}
            disabled={!member.passwordReset.allowed}
          >
            <KeyRound className="h-4 w-4" />
          </Button>
        </span>
      )}
      <span title={removeLock ?? (isSelf ? "Leave workspace" : "Remove member")}>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive"
          onClick={handleRemove}
          disabled={removeLock !== null || remove.isPending}
        >
          {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </Button>
      </span>
      {resetting && (
        <ResetPasswordDialog member={member} workspaceId={workspaceId} onClose={() => setResetting(false)} />
      )}
    </div>
  );
}

export function MembersPanel() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const actorId = useAuthStore((s) => s.user?.id ?? null);
  const actorRole = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role ?? null);
  const query = useMembers(workspaceId ?? "");
  const members = query.data?.items ?? [];
  const ownerCount = members.filter((m) => m.role === "owner").length;
  const isAdmin = actorRole !== null && ROLE_RANK[actorRole] >= ROLE_RANK.admin;

  if (!workspaceId) {
    return (
      <div className="mx-auto max-w-2xl px-8 py-7 text-sm text-muted-foreground">
        No active workspace selected.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-8 py-7">
      {isAdmin ? (
        <InviteForm workspaceId={workspaceId} actorRole={actorRole} />
      ) : (
        <p className="rounded-xl border border-border/60 p-5 text-xs text-muted-foreground">
          You are {actorRole ? `a ${actorRole}` : "not an admin"} here. Ask an admin or owner to add people or change
          roles.
        </p>
      )}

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
          emptyText="Add teammates by email to collaborate in this workspace."
          onRetry={() => query.refetch()}
        >
          <div className="space-y-2">
            {members.map((m) => (
              <MemberRow
                key={m.userId}
                member={m}
                workspaceId={workspaceId}
                actorRole={actorRole}
                actorId={actorId}
                ownerCount={ownerCount}
              />
            ))}
          </div>
        </QueryState>
      </div>
    </div>
  );
}
