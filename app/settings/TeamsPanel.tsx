"use client";

// Settings → Teams (docs/TEAMS.md TM1 + TM4). A team groups members and grants
// nothing by itself; what it may use is set on the Access tab, what it owns is set
// on each object. Admins create teams; a team's maintainers manage its members,
// on-call and service-account tokens.
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, FocusRow, Frame, Notice, Pill, StatusPill, confirmAction } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useAddTeamMember,
  useCreateTeam,
  useCreateTeamToken,
  useDeleteTeam,
  useDeleteTeamOncall,
  useImportLegacyTeams,
  useRemoveTeamMember,
  useRevokeTeamToken,
  useSaveTeamOncall,
  useTeam,
  useTeamOncall,
  useTeamTokens,
  useTeams,
  useUpdateTeamMember,
} from "@/hooks/api/useTeams";
import { isApiError } from "@/lib/api";
import type { OncallOverride, TeamDetail, TeamRole } from "@/lib/api/endpoints/teams";
import type { TokenScope } from "@/lib/api/endpoints/api-tokens";
import { useAuthStore } from "@/lib/auth-store";
import { fmtDate, fromLocalInput, levelTone, toLocalInput, useIsAdmin, usePeople } from "@/components/teams/shared";
import { ScopePicker } from "./ApiTokensPanel";

const lbl = "text-[11px] font-normal text-fg-subtle";
const errMsg = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

const OWNED_LABEL: Record<string, string> = {
  application: "applications",
  monitored_service: "services",
  infra_node: "nodes",
  k8s_cluster: "clusters",
  workflow: "workflows",
  dashboard: "dashboards",
  cloud_account: "cloud accounts",
  data_source: "data sources",
};

function CreateTeam() {
  const create = useCreateTeam();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const submit = async () => {
    try {
      await create.mutateAsync({ name: name.trim(), description: description.trim() || undefined });
      toast.success(`Created ${name.trim()}.`);
      setName("");
      setDescription("");
    } catch (err) {
      toast.error(errMsg(err, "Could not create the team."));
    }
  };
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
      <div className="space-y-1.5">
        <Label className={lbl} htmlFor="team-name">New team</Label>
        <Input id="team-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Platform" />
      </div>
      <div className="space-y-1.5">
        <Label className={lbl} htmlFor="team-desc">What it does (optional)</Label>
        <Input id="team-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Runs the fleet and the clusters" />
      </div>
      <Button onClick={submit} disabled={!name.trim() || create.isPending}>
        {create.isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Create
      </Button>
    </div>
  );
}

/** The one team-role picker — the member rows and the add row both use it, so they line up. */
function TeamRoleSelect({ value, onChange }: { value: TeamRole; onChange: (v: TeamRole) => void }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as TeamRole)}>
      <SelectTrigger className="h-8 w-32 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="member">Member</SelectItem>
        <SelectItem value="maintainer">Maintainer</SelectItem>
      </SelectContent>
    </Select>
  );
}

function MembersSection({ team }: { team: TeamDetail }) {
  const isAdmin = useIsAdmin();
  const actorId = useAuthStore((s) => s.user?.id ?? null);
  const { people } = usePeople();
  const add = useAddTeamMember();
  const update = useUpdateTeamMember();
  const remove = useRemoveTeamMember();
  const [pick, setPick] = useState<string>("");
  const [role, setRole] = useState<TeamRole>("member");
  const inTeam = new Set(team.members.map((m) => m.userId));
  const candidates = people.filter((p) => !inTeam.has(p.userId));
  const editable = team.canManage && !team.synced;

  const handleAdd = async () => {
    try {
      await add.mutateAsync({ teamId: team.id, userId: pick, teamRole: isAdmin ? role : "member" });
      setPick("");
      setRole("member");
    } catch (err) {
      toast.error(errMsg(err, "Could not add the member."));
    }
  };

  return (
    <Frame crumbs={["team", "Members"]} right={<span className="tabular-nums text-[11px] text-fg-subtle">{team.members.length}</span>}>
      {team.synced && (
        <Notice tone="info" className="mb-3">
          This team is synced from your identity provider. Change its members there — edits here would be undone on the next sync.
        </Notice>
      )}
      {team.members.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No members yet.</p>
      ) : (
        <ul className="-mx-1 divide-y divide-border">
          {team.members.map((m) => {
            const self = m.userId === actorId;
            return (
              <li key={m.userId} className="flex h-[48px] items-center gap-3 px-1.5 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground">
                    {m.name || m.email} {self && <span className="text-[11px] text-fg-subtle">you</span>}
                  </p>
                  <p className="truncate text-[11px] text-fg-subtle">
                    {m.email} · workspace {m.workspaceRole ?? "—"}
                  </p>
                </div>
                {isAdmin && !team.synced ? (
                  <TeamRoleSelect
                    value={m.teamRole}
                    onChange={(v) => {
                      if (v === m.teamRole) return;
                      update.mutate(
                        { teamId: team.id, userId: m.userId, teamRole: v },
                        { onError: (err) => toast.error(errMsg(err, "Could not change the role.")) },
                      );
                    }}
                  />
                ) : (
                  <Pill className="w-32 justify-center py-0.5 text-[11px]">{m.teamRole}</Pill>
                )}
                {(editable || (self && !team.synced)) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-fg-subtle hover:text-error"
                    title={self ? "Leave team" : "Remove from team"}
                    onClick={async () => {
                      const ok = await confirmAction(
                        self
                          ? {
                              title: `Leave ${team.name}?`,
                              description: "You lose whatever access this team's grants give you.",
                              confirmLabel: "Leave team",
                              tone: "danger",
                            }
                          : {
                              title: `Remove ${m.name || m.email} from ${team.name}?`,
                              description: "They lose whatever access this team's grants give them.",
                              confirmLabel: "Remove",
                              tone: "danger",
                            },
                      );
                      if (!ok) return;
                      remove.mutate(
                        { teamId: team.id, userId: m.userId },
                        { onError: (err) => toast.error(errMsg(err, "Could not remove the member.")) },
                      );
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editable && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border px-1.5 pt-3">
          <div className="min-w-56 flex-1 space-y-1.5">
            <Label className={lbl}>Add a workspace member</Label>
            <Select value={pick} onValueChange={(v) => setPick(v ?? "")}>
              <SelectTrigger className="h-8 w-full text-xs">
                <SelectValue placeholder={candidates.length ? "Pick someone" : "Everyone is already in this team"} />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((p) => (
                  <SelectItem key={p.userId} value={p.userId}>
                    {p.name || p.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isAdmin && (
            <div className="space-y-1.5">
              <Label className={lbl}>Team role</Label>
              <TeamRoleSelect value={role} onChange={setRole} />
            </div>
          )}
          <Button size="sm" className="h-8" onClick={handleAdd} disabled={!pick || add.isPending}>
            {add.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Add
          </Button>
        </div>
      )}
      {!isAdmin && team.canManage && !team.synced && (
        <p className="mt-2 text-[11px] text-fg-subtle">As a maintainer you can add and remove members; only an admin can name maintainers.</p>
      )}
    </Frame>
  );
}

function SummarySection({ team }: { team: TeamDetail }) {
  const owned = Object.entries(team.owned);
  return (
    <Frame crumbs={["team", "Owns & uses"]} bodyClassName="space-y-3">
      <div>
        <p className={lbl}>Owns</p>
        {owned.length === 0 ? (
          <p className="mt-1 text-[13px] text-muted-foreground">Nothing yet — set a team as the owner on an application, service, node or cluster.</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {owned.map(([type, n]) => (
              <Pill key={type} className="text-[11px]">
                <span className="tabular-nums">{n}</span> {OWNED_LABEL[type] ?? type}
              </Pill>
            ))}
          </div>
        )}
      </div>
      <div>
        <p className={lbl}>Module grants</p>
        {team.grants.length === 0 ? (
          <p className="mt-1 text-[13px] text-muted-foreground">
            None. A team needs a grant only for modules an admin has restricted — set them on the Access tab.
          </p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {team.grants.map((g) => (
              <StatusPill key={g.id} status={levelTone(g.level)}>
                {g.module} · {g.level}
              </StatusPill>
            ))}
          </div>
        )}
      </div>
    </Frame>
  );
}

function OncallSection({ team }: { team: TeamDetail }) {
  const q = useTeamOncall(team.id);
  const save = useSaveTeamOncall();
  const remove = useDeleteTeamOncall();
  const isAdmin = useIsAdmin();
  const [draft, setDraft] = useState<{ rotation: string[]; handoffHours: number; startsAt: string; overrides: OncallOverride[] } | null>(null);

  const schedule = q.data?.schedule;
  const editing = draft !== null;
  const nameOf = (id: string) => team.members.find((m) => m.userId === id)?.name ?? team.members.find((m) => m.userId === id)?.email ?? "Former member";

  const begin = () =>
    setDraft(
      schedule
        ? { rotation: schedule.rotation, handoffHours: schedule.handoffHours, startsAt: schedule.startsAt, overrides: schedule.overrides }
        : { rotation: team.members.map((m) => m.userId), handoffHours: 168, startsAt: new Date().toISOString(), overrides: [] },
    );

  const move = (i: number, d: -1 | 1) => {
    if (!draft) return;
    const r = [...draft.rotation];
    const j = i + d;
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j]!, r[i]!];
    setDraft({ ...draft, rotation: r });
  };

  const submit = async () => {
    if (!draft) return;
    try {
      await save.mutateAsync({ teamId: team.id, ...draft });
      toast.success("On-call saved.");
      setDraft(null);
    } catch (err) {
      toast.error(errMsg(err, "Could not save the rotation."));
    }
  };

  return (
    <Frame
      crumbs={["team", "On-call"]}
      right={
        team.canManage && !editing ? (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={begin} disabled={team.members.length === 0}>
            {schedule ? "Edit rotation" : "Set up on-call"}
          </Button>
        ) : undefined
      }
      bodyClassName="space-y-3"
    >
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {!editing && !schedule && (
          <p className="text-[13px] text-muted-foreground">
            No rotation. With one, an incident on a service this team owns is assigned to whoever is on call when it opens.
          </p>
        )}
        {!editing && schedule && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[13px]">
              <CalendarClock className="size-4 text-fg-subtle" />
              {q.data?.now ? (
                <span>
                  <span className="text-foreground">{q.data.now.userName ?? nameOf(q.data.now.userId)}</span> is on call until{" "}
                  {fmtDate(q.data.now.to)}
                  {q.data.now.override && <span className="text-fg-subtle"> (cover)</span>}
                </span>
              ) : (
                <span className="text-muted-foreground">Nobody yet — the rotation starts {fmtDate(schedule.startsAt)}.</span>
              )}
            </div>
            <ol className="space-y-1 text-[12px]">
              {(q.data?.upcoming ?? []).filter(Boolean).map((s) => (
                <li key={s!.from} className="flex justify-between gap-3 rounded-md bg-card px-2.5 py-1.5">
                  <span className="text-foreground">
                    {s!.userName ?? nameOf(s!.userId)}
                    {s!.override && <span className="text-fg-subtle"> · cover</span>}
                  </span>
                  <span className="tabular-nums text-fg-subtle">
                    {fmtDate(s!.from)} → {fmtDate(s!.to)}
                  </span>
                </li>
              ))}
            </ol>
            <p className="text-[11px] text-fg-subtle">Hand-off every {schedule.handoffHours} hours.</p>
          </div>
        )}
        {editing && draft && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className={lbl} htmlFor="oncall-start">Rotation starts</Label>
                <Input
                  id="oncall-start"
                  type="datetime-local"
                  value={toLocalInput(draft.startsAt)}
                  onChange={(e) => setDraft({ ...draft, startsAt: fromLocalInput(e.target.value) || draft.startsAt })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className={lbl} htmlFor="oncall-handoff">Hand-off every (hours)</Label>
                <Input
                  id="oncall-handoff"
                  type="number"
                  min={1}
                  max={672}
                  value={draft.handoffHours}
                  onChange={(e) => setDraft({ ...draft, handoffHours: Math.max(1, Number(e.target.value) || 1) })}
                />
              </div>
            </div>
            <div>
              <p className={lbl}>Order (first is on call first)</p>
              <ul className="mt-1 space-y-1">
                {draft.rotation.map((id, i) => (
                  <li key={id} className="flex items-center gap-2 rounded-md bg-card px-2 py-1 text-[13px]">
                    <span className="w-5 tabular-nums text-fg-subtle">{i + 1}</span>
                    <span className="flex-1 truncate">{nameOf(id)}</span>
                    <Button variant="ghost" size="icon" className="size-6" onClick={() => move(i, -1)} disabled={i === 0}>
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-6" onClick={() => move(i, 1)} disabled={i === draft.rotation.length - 1}>
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6 hover:text-error"
                      onClick={() => setDraft({ ...draft, rotation: draft.rotation.filter((r) => r !== id) })}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
              {team.members.some((m) => !draft.rotation.includes(m.userId)) && (
                <Select
                  value=""
                  onValueChange={(v) => v && setDraft({ ...draft, rotation: [...draft.rotation, v] })}
                >
                  <SelectTrigger className="mt-1.5 h-8 w-56 text-xs">
                    <SelectValue placeholder="Add to the rotation" />
                  </SelectTrigger>
                  <SelectContent>
                    {team.members
                      .filter((m) => !draft.rotation.includes(m.userId))
                      .map((m) => (
                        <SelectItem key={m.userId} value={m.userId}>
                          {m.name || m.email}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div>
              <p className={lbl}>Covers (someone takes a shift)</p>
              <ul className="mt-1 space-y-1">
                {draft.overrides.map((o, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <Select
                      value={o.userId}
                      onValueChange={(v) => {
                        if (!v) return;
                        const next = [...draft.overrides];
                        next[i] = { ...o, userId: v };
                        setDraft({ ...draft, overrides: next });
                      }}
                    >
                      <SelectTrigger className="h-8 w-44 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {team.members.map((m) => (
                          <SelectItem key={m.userId} value={m.userId}>
                            {m.name || m.email}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {(["from", "to"] as const).map((k) => (
                      <Input
                        key={k}
                        type="datetime-local"
                        className="h-8 w-48 text-xs"
                        value={toLocalInput(o[k])}
                        onChange={(e) => {
                          const v = fromLocalInput(e.target.value)
                          if (!v) return;
                          const next = [...draft.overrides];
                          next[i] = { ...o, [k]: v };
                          setDraft({ ...draft, overrides: next });
                        }}
                      />
                    ))}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 hover:text-error"
                      onClick={() => setDraft({ ...draft, overrides: draft.overrides.filter((_, j) => j !== i) })}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                variant="outline"
                size="sm"
                className="mt-1.5 h-7 text-xs"
                onClick={() => {
                  const from = new Date();
                  const to = new Date(from.getTime() + 12 * 3_600_000);
                  setDraft({
                    ...draft,
                    overrides: [...draft.overrides, { userId: team.members[0]!.userId, from: from.toISOString(), to: to.toISOString() }],
                  });
                }}
              >
                <Plus className="size-3.5" /> Add a cover
              </Button>
            </div>
            <div className="flex justify-between gap-2 border-t border-border pt-3">
              {schedule && isAdmin ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-error"
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: `Remove ${team.name}'s on-call rotation?`,
                        description: "The schedule and its overrides are deleted.",
                        confirmLabel: "Remove rotation",
                        tone: "danger",
                      }))
                    )
                      return;
                    remove.mutate(team.id, { onSuccess: () => setDraft(null) });
                  }}
                >
                  Remove rotation
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={submit} disabled={draft.rotation.length === 0 || save.isPending}>
                  {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
                  Save
                </Button>
              </div>
            </div>
          </div>
        )}
      </QueryState>
    </Frame>
  );
}

function TokensSection({ team }: { team: TeamDetail }) {
  const q = useTeamTokens(team.id, team.canManage);
  const create = useCreateTeamToken();
  const revoke = useRevokeTeamToken();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<TokenScope[]>(["read:*"]);
  const [plain, setPlain] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!team.canManage) return null;

  const submit = async () => {
    try {
      const res = await create.mutateAsync({ teamId: team.id, name: name.trim(), scopes: scopes.filter((s) => s !== "write:scim") });
      setPlain(res.token);
      setName("");
    } catch (err) {
      toast.error(errMsg(err, "Could not create the token."));
    }
  };

  return (
    <Frame crumbs={["team", "Service-account tokens"]} bodyClassName="space-y-3">
      <p className="text-[13px] text-muted-foreground">
        Tokens owned by the team, not a person — they keep working when someone leaves. A team token acts as an editor
        limited to what the team may use.
      </p>
      {plain && (
        <Notice tone="warn" icon={<KeyRound />}>
          <p>Copy this token now — it is not shown again.</p>
          <div className="mt-1.5 flex gap-2">
            <code className="flex-1 truncate rounded bg-card px-2 py-1 font-mono text-[11px]">{plain}</code>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              onClick={async () => {
                await navigator.clipboard.writeText(plain);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
            </Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setPlain(null)}>
              Done
            </Button>
          </div>
        </Notice>
      )}
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {(q.data?.items ?? []).length > 0 && (
          <ul className="-mx-1 divide-y divide-border">
            {q.data!.items.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-1.5 py-2 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground">{t.name}</p>
                  <p className="truncate text-[11px] text-fg-subtle">
                    {t.scopes.join(", ")} · last used {t.lastUsedAt ? fmtDate(t.lastUsedAt) : "never"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-fg-subtle hover:text-error"
                  title="Revoke"
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: `Revoke the team token "${t.name}"?`,
                        description: "Anything using it stops working.",
                        confirmLabel: "Revoke token",
                        tone: "danger",
                      }))
                    )
                      return;
                    revoke.mutate({ teamId: team.id, tokenId: t.id });
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <div className="space-y-2 border-t border-border pt-3">
        <div className="space-y-1.5">
          <Label className={lbl} htmlFor="team-token-name">New token</Label>
          <Input id="team-token-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ci-deploy" />
        </div>
        <ScopePicker value={scopes} onChange={setScopes} />
        <Button size="sm" onClick={submit} disabled={!name.trim() || scopes.length === 0 || create.isPending}>
          {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Create token
        </Button>
      </div>
    </Frame>
  );
}

function TeamDetailView({ teamId, onDeleted }: { teamId: string; onDeleted: () => void }) {
  const q = useTeam(teamId);
  const isAdmin = useIsAdmin();
  const del = useDeleteTeam();
  const team = q.data;
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {team && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-semibold">{team.name}</h2>
                {team.synced && <StatusPill status="info">synced</StatusPill>}
              </div>
              <p className="text-[12px] text-fg-subtle">
                {team.slug}
                {team.description && ` · ${team.description}`}
              </p>
            </div>
            {isAdmin && (
              <Button
                variant="ghost"
                size="sm"
                className="text-error"
                onClick={async () => {
                  if (
                    !(await confirmAction({
                      title: `Delete the team ${team.name}?`,
                      description: "Its grants go with it, so its members lose the access they had through it, and what it owns becomes unowned.",
                      confirmLabel: "Delete team",
                      tone: "danger",
                      typed: team.name,
                    }))
                  )
                    return;
                  del.mutate(team.id, {
                    onSuccess: () => {
                      toast.success(`Deleted ${team.name}.`);
                      onDeleted();
                    },
                    onError: (err) => toast.error(errMsg(err, "Could not delete the team.")),
                  });
                }}
              >
                <Trash2 className="size-3.5" /> Delete
              </Button>
            )}
          </div>
          <MembersSection team={team} />
          <SummarySection team={team} />
          <OncallSection team={team} />
          <TokensSection team={team} />
        </div>
      )}
    </QueryState>
  );
}

export function TeamsPanel() {
  const q = useTeams();
  const isAdmin = useIsAdmin();
  const importLegacy = useImportLegacyTeams();
  const [selected, setSelected] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const active = selected ?? items[0]?.id ?? null;

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {isAdmin && (
        <Frame
          crumbs={["workspace", "settings", "teams", "New team"]}
          right={
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={importLegacy.isPending}
              title="Turn the free-text team labels on services and pipelines into real teams"
              onClick={async () => {
                try {
                  const r = await importLegacy.mutateAsync();
                  toast.success(
                    r.teamsCreated.length || r.ownersSet
                      ? `Created ${r.teamsCreated.length} team(s) and set ${r.ownersSet} owner(s).`
                      : "Nothing to import — no team labels found.",
                  );
                } catch (err) {
                  toast.error(errMsg(err, "Could not import team labels."));
                }
              }}
            >
              {importLegacy.isPending ? <RefreshCw className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              Import existing team labels
            </Button>
          }
        >
          <CreateTeam />
        </Frame>
      )}
      <div className="grid gap-3 lg:grid-cols-[280px_1fr]">
        <Frame crumbs={["workspace", "Teams"]} right={<span className="tabular-nums text-[11px] text-fg-subtle">{items.length}</span>}>
          <QueryState
            isLoading={q.isLoading}
            isError={q.isError}
            error={q.error}
            isEmpty={items.length === 0}
            emptyIcon={Users}
            emptyTitle="No teams yet"
            emptyText={isAdmin ? "Create one above, or import the team labels you already use." : "An admin creates teams."}
            onRetry={() => q.refetch()}
          >
            <div className="space-y-0.5">
              {items.map((t) => (
                <FocusRow
                  key={t.id}
                  status={t.myTeamRole ? "ok" : "neutral"}
                  name={t.name}
                  secondary={`${t.memberCount ?? 0} member${t.memberCount === 1 ? "" : "s"}${t.myTeamRole ? ` · you: ${t.myTeamRole}` : ""}`}
                  chip={t.synced ? "synced" : undefined}
                  active={t.id === active}
                  onSelect={() => setSelected(t.id)}
                />
              ))}
            </div>
          </QueryState>
        </Frame>
        <div>
          {active ? (
            <TeamDetailView key={active} teamId={active} onDeleted={() => setSelected(null)} />
          ) : (
            !q.isLoading && <EmptyState icon={<Users />} title="Pick a team" description="Its members, ownership, on-call and tokens show here." />
          )}
        </div>
      </div>
    </div>
  );
}
