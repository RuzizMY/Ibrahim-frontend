"use client";

// Settings → Access (docs/TEAMS.md TM2 + SCIM). One row per module: open by
// default, restricted on purpose. A restricted module is used only through a grant
// to a team or a person, and the workspace role is still the ceiling.
import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Lock, LockOpen, Plus, ShieldCheck, Trash2, UserSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, Frame, Notice, StatusPill, confirmAction } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useGrantModule,
  useModuleAccess,
  useRevokeModuleGrant,
  useSetModuleRestricted,
  useSimulateAccess,
} from "@/hooks/api/useTeams";
import { API_ORIGIN, isApiError } from "@/lib/api";
import type { GrantLevel, ModuleAccessRow } from "@/lib/api/endpoints/teams";
import {
  LEVEL_HINT,
  LEVEL_WORDS,
  SubjectPicker,
  fmtDate,
  fromLocalInput,
  levelTone,
  useIsAdmin,
  usePeople,
  type Subject,
} from "@/components/teams/shared";

const lbl = "text-[11px] font-normal text-fg-subtle";
const errMsg = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

function LevelSelect({ value, onChange }: { value: GrantLevel; onChange: (l: GrantLevel) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange((v as GrantLevel | null) ?? value)}>
      <SelectTrigger className="h-8 w-32 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(["view", "operate", "manage"] as const).map((l) => (
          <SelectItem key={l} value={l}>
            <span className="capitalize">{l}</span>
            <span className="ml-2 text-[11px] text-fg-subtle">{LEVEL_HINT[l]}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ModuleRow({ row }: { row: ModuleAccessRow }) {
  const [open, setOpen] = useState(false);
  const setRestricted = useSetModuleRestricted();
  const grant = useGrantModule();
  const revoke = useRevokeModuleGrant();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [level, setLevel] = useState<GrantLevel>("view");
  const [expires, setExpires] = useState("");

  const toggle = async () => {
    const next = !row.restricted;
    if (
      next &&
      row.grants.length === 0 &&
      !(await confirmAction({
        title: `Restrict ${row.name}?`,
        description: "Nobody but admins can use it until you grant it to a team or person.",
        confirmLabel: "Restrict",
        tone: "danger",
      }))
    )
      return;
    try {
      await setRestricted.mutateAsync({ module: row.key, restricted: next });
    } catch (err) {
      toast.error(errMsg(err, "Could not change the module."));
    }
  };

  const add = async () => {
    if (!subject) return;
    try {
      await grant.mutateAsync({
        subjectKind: subject.kind,
        subjectId: subject.id,
        module: row.key,
        level,
        expiresAt: expires ? fromLocalInput(expires) : null,
      });
      setSubject(null);
      setExpires("");
    } catch (err) {
      toast.error(errMsg(err, "Could not grant access."));
    }
  };

  return (
    <li className="py-2">
      <div className="flex items-center gap-3 px-1.5">
        <button type="button" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {open ? <ChevronDown className="size-4 text-fg-subtle" /> : <ChevronRight className="size-4 text-fg-subtle" />}
          <div className="min-w-0">
            <p className="truncate text-[13px] text-foreground">{row.name}</p>
            <p className="truncate text-[11px] text-fg-subtle">{row.description}</p>
          </div>
        </button>
        {row.grants.length > 0 && (
          <span className="tabular-nums text-[11px] text-fg-subtle">
            {row.grants.length} grant{row.grants.length === 1 ? "" : "s"}
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-8 w-[118px] shrink-0 text-xs"
          role="switch"
          aria-checked={row.restricted}
          onClick={toggle}
          disabled={setRestricted.isPending}
        >
          {setRestricted.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : row.restricted ? (
            <Lock className="size-3.5 text-warn" />
          ) : (
            <LockOpen className="size-3.5 text-fg-subtle" />
          )}
          {row.restricted ? "Restricted" : "Open"}
        </Button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-border bg-card p-3">
          {!row.restricted && (
            <p className="text-[12px] text-muted-foreground">
              Open: everyone uses {row.name} as far as their workspace role allows. Grants only take effect once it is restricted.
            </p>
          )}
          {row.grants.length === 0 ? (
            <p className="text-[12px] text-fg-subtle">No grants.</p>
          ) : (
            <ul className="divide-y divide-border">
              {row.grants.map((g) => (
                <li key={g.id} className="flex items-center gap-3 py-1.5 text-[13px]">
                  <span className="w-12 text-[11px] text-fg-subtle">{g.subjectKind}</span>
                  <span className="min-w-0 flex-1 truncate">{g.subjectName ?? g.subjectId}</span>
                  <StatusPill status={g.expired ? "warn" : levelTone(g.level)} className="w-[74px] justify-center">
                    {g.expired ? "expired" : g.level}
                  </StatusPill>
                  <span className="hidden w-40 text-right text-[11px] tabular-nums text-fg-subtle sm:block">
                    {g.expiresAt ? `until ${fmtDate(g.expiresAt)}` : "no expiry"}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-fg-subtle hover:text-error"
                    onClick={async () => {
                      const who = g.subjectName ?? g.subjectId;
                      const last = row.grants.filter((x) => !x.expired).length <= 1 && !g.expired;
                      const ok = await confirmAction({
                        title: `Revoke ${who}'s access to ${row.name}?`,
                        description: !row.restricted
                          ? `${row.name} is open, so this grant has no effect yet; it would apply once the module is restricted.`
                          : last
                            ? `This is the last grant: nobody but admins can use ${row.name} until you grant it again.`
                            : `${who} can no longer use ${row.name} through this grant (their workspace role or another grant may still allow it).`,
                        confirmLabel: "Revoke",
                        tone: row.restricted ? "danger" : "default",
                      });
                      if (!ok) return;
                      revoke.mutate(g.id, { onError: (err) => toast.error(errMsg(err, "Could not revoke.")) });
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-2">
            <SubjectPicker value={subject} onChange={setSubject} />
            <LevelSelect value={level} onChange={setLevel} />
            <div className="space-y-1">
              <Label className={lbl}>Expires (optional)</Label>
              <Input type="datetime-local" className="h-8 w-48 text-xs" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </div>
            <Button size="sm" className="h-8" onClick={add} disabled={!subject || grant.isPending}>
              {grant.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Grant
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function SimulateAccess() {
  const { people } = usePeople();
  const [userId, setUserId] = useState<string | null>(null);
  const q = useSimulateAccess(userId);
  return (
    <Frame crumbs={["access", "Check access as…"]} bodyClassName="space-y-3">
      <div className="flex items-center gap-2">
        <UserSearch className="size-4 text-fg-subtle" />
        <Select value={userId ?? ""} onValueChange={(v) => setUserId(v || null)}>
          <SelectTrigger className="h-8 w-72 text-xs">
            <SelectValue placeholder="Pick a member" />
          </SelectTrigger>
          <SelectContent>
            {people.map((p) => (
              <SelectItem key={p.userId} value={p.userId}>
                {p.name || p.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {userId && (
        <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
          {q.data && (
            <div className="space-y-2">
              <p className="text-[12px] text-muted-foreground">
                Workspace role <span className="text-foreground">{q.data.role}</span>
                {q.data.privileged && " — admins and owners use every module"}
                {q.data.teams.length > 0 && ` · teams: ${q.data.teams.map((t) => t.name).join(", ")}`}
              </p>
              <ul className="divide-y divide-border">
                {q.data.modules.map((m) => (
                  <li key={m.key} className="flex items-center gap-3 py-1.5 text-[13px]">
                    <span className="min-w-0 flex-1 truncate">
                      {m.name}
                      {m.restricted && <Lock className="ml-1.5 inline size-3 text-warn" />}
                    </span>
                    <span className="hidden min-w-0 flex-1 truncate text-[11px] text-fg-subtle sm:block">
                      {m.via.length === 0
                        ? "no grant"
                        : m.via.map((v) => (v.kind === "role" ? `role ${v.name}` : `${v.kind} ${v.name ?? ""} · ${v.level}`)).join(", ")}
                    </span>
                    <StatusPill status={levelTone(m.level)} className="w-[74px] justify-center">
                      {LEVEL_WORDS[m.level]}
                    </StatusPill>
                  </li>
                ))}
              </ul>
              {Object.values(q.data.hiddenObjects).some((n) => n > 0) && (
                <p className="text-[11px] text-fg-subtle">
                  Also hidden from them:{" "}
                  {Object.entries(q.data.hiddenObjects)
                    .filter(([, n]) => n > 0)
                    .map(([t, n]) => `${n} ${t.replace("_", " ")}`)
                    .join(", ")}
                  .
                </p>
              )}
            </div>
          )}
        </QueryState>
      )}
    </Frame>
  );
}

function ScimSetup() {
  const base = `${API_ORIGIN}/api/v1/scim/v2`;
  return (
    <Frame crumbs={["access", "Identity provider (SCIM)"]} bodyClassName="space-y-2 text-[13px] text-muted-foreground">
      <p>
        Okta, Entra ID, Google and other identity providers can provision members and sync groups into teams. Synced teams
        are read-only here; provisioned members start as viewers.
      </p>
      <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-card p-3 text-xs">
        <dt className="text-fg-subtle">Base URL</dt>
        <dd>
          <code className="font-mono text-foreground">{base}</code>
        </dd>
        <dt className="text-fg-subtle">Authentication</dt>
        <dd>
          Bearer token — an API token with the <code className="font-mono">write:scim</code> scope, created by an admin on the{" "}
          <a href="/settings?tab=tokens" className="text-foreground underline underline-offset-2">
            API Tokens
          </a>{" "}
          tab. It stops working if its creator stops being an admin.
        </dd>
      </dl>
    </Frame>
  );
}

export function AccessPanel() {
  const isAdmin = useIsAdmin();
  const q = useModuleAccess();
  if (!isAdmin) {
    return (
      <div className="p-3 sm:p-4">
        <EmptyState icon={<ShieldCheck />} title="Admins manage access" description="Ask a workspace admin to restrict a module or grant it to your team." />
      </div>
    );
  }
  const rows = q.data?.items ?? [];
  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <Notice tone="info" icon={<ShieldCheck />}>
        <p>An open module follows the workspace role, exactly as before teams. Restrict one to limit it to the teams and people you grant.</p>
        <p className="mt-0.5">The role is the ceiling: a viewer stays a viewer whatever their team holds. Admins and owners always have access.</p>
      </Notice>
      <Frame crumbs={["workspace", "settings", "access", "Modules"]}>
        <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
          <ul className="-mx-1 divide-y divide-border">
            {rows.map((r) => (
              <ModuleRow key={r.key} row={r} />
            ))}
          </ul>
        </QueryState>
      </Frame>
      <SimulateAccess />
      <ScimSetup />
    </div>
  );
}
