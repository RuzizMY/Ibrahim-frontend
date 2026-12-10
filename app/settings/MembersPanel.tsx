"use client";

// Workspace members management (Settings → Members). Membership is path-scoped
// to the active workspace; only admins/owners can mutate. Controls follow the
// caller's own role so nobody is offered a button the API would refuse.
import { useState } from "react";
import Image from "next/image";
import { Check, Copy, KeyRound, Loader2, Plus, Trash2, Users, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, Frame, Pill, confirmAction } from "@/components/ops";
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
import { useTeams } from "@/hooks/api/useTeams";
import type { Member } from "@/lib/api/endpoints/workspaces";
import type { Role } from "@/lib/api/types";
import { isApiError } from "@/lib/api";

const ALL_ROLES: Role[] = ["viewer", "editor", "admin", "owner"];
const MIN_PASSWORD = 8;

const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };

const lbl = "text-[11px] font-normal text-fg-subtle";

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
        className="font-mono text-xs"
      />
      <Button type="button" variant="outline" size="icon" onClick={() => onChange(generatePassword())} title="Generate">
        <Wand2 className="h-4 w-4" />
      </Button>
      <Button type="button" variant="outline" size="icon" onClick={copy} disabled={!value} title="Copy">
        {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />}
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
    <Frame crumbs={["workspace", "settings", "members", "Add a member"]} bodyClassName="space-y-4">
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <Plus className="size-4 text-fg-subtle" />
          Add member
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Invite an existing account by email, or create one with a starting password.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label className={lbl} htmlFor="member-email">Email</Label>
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
          <Label className={lbl}>Role</Label>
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
        <div className="space-y-4 rounded-lg border border-border bg-elev-2 p-3.5">
          <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            No account uses <span className="font-medium">{email.trim()}</span> yet. Create one with
            a starting password and give it to them privately. The account only joins this workspace.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={lbl} htmlFor="member-name">Name</Label>
              <Input id="member-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
            </div>
            <div className="space-y-1.5">
              <Label className={lbl} htmlFor="member-password">Starting password</Label>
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
    </Frame>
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
          <Label className={lbl} htmlFor="reset-password">New password</Label>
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
  teamName,
}: {
  teamName?: string;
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
  // docs/TEAMS.md TM4 — a team's service account is managed from its team, never here
  const isService = !!member.serviceTeamId;
  const isOwner = member.role === "owner";
  const isAdmin = actorRole !== null && ROLE_RANK[actorRole] >= ROLE_RANK.admin;
  const lastOwner = isOwner && ownerCount <= 1;

  // Mirrors the API: admins manage members, only owners touch owner rows, and
  // the workspace always keeps one owner.
  const roleLock = isService
    ? "A team service account stays an editor"
    : !isAdmin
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
    const who = member.name || member.email;
    const promoting = ROLE_RANK[role] > ROLE_RANK[member.role];
    // granting admin/owner, or taking it away, changes who controls the workspace
    const sensitive = ROLE_RANK[role] >= ROLE_RANK.admin || ROLE_RANK[member.role] >= ROLE_RANK.admin;
    const ok = await confirmAction({
      title: isSelf ? `Change your own role from ${member.role} to ${role}?` : `Change ${who}'s role from ${member.role} to ${role}?`,
      description:
        role === "owner"
          ? `${isSelf ? "You" : who} will be able to change any member's role, including other owners', and remove them.`
          : role === "admin"
            ? `${isSelf ? "You" : who} will be able to add and remove members and change their roles.`
            : ROLE_RANK[member.role] >= ROLE_RANK.admin
              ? `${isSelf ? "You" : who} will no longer be able to manage members${isSelf ? ", and cannot undo this yourself" : ""}.`
              : `${isSelf ? "You" : who} will have ${role} access across the workspace.`,
      confirmLabel: promoting ? "Promote" : "Change role",
      tone: sensitive ? "danger" : "default",
    });
    if (!ok) return;
    try {
      await updateRole.mutateAsync({ workspaceId, userId: member.userId, role });
      toast.success(`${member.email} is now ${role}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update role.");
    }
  };

  const handleRemove = async () => {
    const ok = await confirmAction(
      isSelf
        ? {
            title: "Leave this workspace?",
            description: "You lose access to everything in it until somebody adds you again.",
            confirmLabel: "Leave workspace",
            tone: "danger",
          }
        : {
            title: `Remove ${member.name || member.email} from this workspace?`,
            description: `${member.email} loses access to everything in it until somebody adds them again. Their account itself is not deleted.`,
            confirmLabel: "Remove member",
            tone: "danger",
            typed: member.email,
          },
    );
    if (!ok) return;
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
    <li className="flex h-[52px] items-center gap-3 px-2.5 text-[13px] transition-colors duration-200 hover:bg-elev-3">
      <div className="hidden size-7 shrink-0 overflow-hidden rounded-full bg-elev-3 sm:block">
        <Image src="/images/icon1.png" alt="" width={28} height={28} className="size-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-foreground">{member.name || member.email}</p>
          {isSelf && <span className="text-[11px] text-fg-subtle">you</span>}
        </div>
        <p className="truncate text-[11px] text-fg-subtle">
          {isService ? `Service account of ${teamName ?? "a team"} — manage it on the Teams tab` : member.email}
        </p>
      </div>
      <span title={roleLock ?? undefined}>
        {/* a role this viewer cannot change reads as a tag, not a dead control */}
        {roleLock !== null ? (
          <Pill className="w-28 justify-center py-0.5 text-[11px]">{member.role}</Pill>
        ) : (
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
        )}
      </span>
      {isAdmin && !isService && (
        <span title={member.passwordReset.allowed ? "Reset password" : (member.passwordReset.reason ?? undefined)}>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-fg-subtle hover:text-foreground"
            onClick={() => setResetting(true)}
            disabled={!member.passwordReset.allowed}
          >
            <KeyRound className="size-3.5" />
          </Button>
        </span>
      )}
      {!isService && <span title={removeLock ?? (isSelf ? "Leave workspace" : "Remove member")}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-fg-subtle hover:text-error"
          onClick={handleRemove}
          disabled={removeLock !== null || remove.isPending}
        >
          {remove.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
        </Button>
      </span>}
      {resetting && (
        <ResetPasswordDialog member={member} workspaceId={workspaceId} onClose={() => setResetting(false)} />
      )}
    </li>
  );
}

export function MembersPanel() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const actorId = useAuthStore((s) => s.user?.id ?? null);
  const actorRole = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role ?? null);
  const query = useMembers(workspaceId ?? "");
  const members = query.data?.items ?? [];
  const ownerCount = members.filter((m) => m.role === "owner").length;
  const teamsQuery = useTeams();
  const teamNames = new Map((teamsQuery.data?.items ?? []).map((t) => [t.id, t.name]));
  const isAdmin = actorRole !== null && ROLE_RANK[actorRole] >= ROLE_RANK.admin;

  if (!workspaceId) {
    return (
      <div className="@container w-full p-3 sm:p-4">
        <EmptyState icon={<Users />} title="No active workspace" description="Pick a workspace to manage its members." />
      </div>
    );
  }

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      {isAdmin ? (
        <InviteForm workspaceId={workspaceId} actorRole={actorRole} />
      ) : (
        <p className="rounded-lg border border-border bg-elev-2 px-3.5 py-3 text-[13px] text-muted-foreground">
          You are {actorRole ? `a ${actorRole}` : "not an admin"} here. Ask an admin or owner to add people or change
          roles.
        </p>
      )}

      <Frame
        crumbs={["workspace", "settings", "Members"]}
        right={
          members.length > 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {members.length} {members.length === 1 ? "member" : "members"}
            </span>
          ) : undefined
        }
      >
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
          <ul className="-mx-1 divide-y divide-border">
            {members.map((m) => (
              <MemberRow
                key={m.userId}
                member={m}
                workspaceId={workspaceId}
                actorRole={actorRole}
                actorId={actorId}
                ownerCount={ownerCount}
                teamName={m.serviceTeamId ? teamNames.get(m.serviceTeamId) : undefined}
              />
            ))}
          </ul>
        </QueryState>
      </Frame>
    </div>
  );
}
