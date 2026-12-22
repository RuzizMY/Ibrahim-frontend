"use client";

// PLAN_6 A4 §16 — the variable editor, runtime AND build in one list.
//
// Two stores sit underneath: an environment's variables (what the running app
// reads, per environment) and the pipeline's build secrets (what the build
// reads, shared by every environment). Asking somebody which SCREEN a value
// belongs on was the confusing part, so — as in the New Application wizard —
// each row says where it is needed (Runtime · Build · Both) and Save files it in
// whichever stores that means. A key present in both stores reads as "Both".
//
// Rules the UI keeps, because the API keeps them too:
//   · a secret's value is never shown, ever again after it is written. The field
//     reads "••••••••" and an empty field means "leave it as it was". A build
//     secret is always a secret.
//   · only edited rows are sent. Re-sending untouched rows would rewrite every
//     secret in the environment on every save.
//   · a value that cannot be read back cannot be copied: moving a stored secret
//     into the other store needs the value typed again, and Save says so.
//   · a production change asks for the environment's name (§38 Rule 8).
//   · a change without a deploy is stored, not running — the badge says so and
//     offers the deploy rather than pretending it already happened.

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Eye, EyeOff, FileUp, KeyRound, Loader2, Plus, Rocket, Save, Trash2 } from "lucide-react";
import { EmptyState, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import { ConfigImportDialog, type ImportedVar } from "@/components/apps/ConfigImportDialog";
import {
  ImportScopePicker,
  VarScopeToggle,
  importedScope,
  suggestedScope,
  type ImportScope,
} from "@/components/apps/var-scope";
import { useDeleteAppVar, usePutAppVars } from "@/hooks/api/useApplications";
import { useDeleteProjectSecret, useSetProjectSecret } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { AppEnvironment, AppVar, AppVarInput, AppVarScope } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

interface Draft {
  /** the key as stored, so a rename is a delete + add rather than a silent move */
  originalKey: string | null;
  key: string;
  value: string;
  /** the runtime copy's flag — a build copy is always a secret */
  isSecret: boolean;
  /** what the runtime copy held when loaded, so an untouched one is not re-sent */
  origValue: string;
  origSecret: boolean;
  scope: AppVarScope;
  /** what is stored under `originalKey` right now */
  inRuntime: boolean;
  inBuild: boolean;
  /** the value on screen is not the stored one (a secret, or a build-only key) */
  valueHidden: boolean;
  touched: boolean;
  scopeTouched: boolean;
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const scopeOf = (runtime: boolean, build: boolean): AppVarScope =>
  runtime && build ? "both" : build ? "build" : "runtime";

function toDrafts(vars: AppVar[], buildKeys: string[]): Draft[] {
  const build = new Set(buildKeys);
  const rows: Draft[] = vars.map((v) => ({
    originalKey: v.key,
    key: v.key,
    // a stored secret has no readable value — empty means "unchanged"
    value: v.isSecret ? "" : (v.value ?? ""),
    isSecret: v.isSecret,
    origValue: v.isSecret ? "" : (v.value ?? ""),
    origSecret: v.isSecret,
    scope: scopeOf(true, build.has(v.key)),
    inRuntime: true,
    inBuild: build.has(v.key),
    valueHidden: v.isSecret,
    touched: false,
    scopeTouched: true,
  }));
  const runtime = new Set(vars.map((v) => v.key));
  for (const key of buildKeys) {
    if (runtime.has(key)) continue;
    rows.push({
      originalKey: key,
      key,
      value: "",
      isSecret: true,
      origValue: "",
      origSecret: false,
      scope: "build",
      inRuntime: false,
      inBuild: true,
      valueHidden: true,
      touched: false,
      scopeTouched: true,
    });
  }
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

/** What one Save does, worked out before anything is sent. */
interface Plan {
  put: AppVarInput[];
  deleteRuntime: string[];
  setBuild: { key: string; value: string }[];
  deleteBuild: string[];
  errors: string[];
}

function planSave(changed: Draft[], canBuild: boolean): Plan {
  const plan: Plan = { put: [], deleteRuntime: [], setBuild: [], deleteBuild: [], errors: [] };
  for (const d of changed) {
    const key = d.key.trim();
    const renamed = d.originalKey !== null && d.originalKey !== key;
    const scope = canBuild ? d.scope : "runtime";
    const wantRuntime = scope !== "build";
    const wantBuild = scope !== "runtime";
    // stored under the SAME key, so it can be kept rather than rewritten
    const runtimeHeld = d.inRuntime && !renamed;
    const buildHeld = d.inBuild && !renamed;
    const typed = d.value !== "";

    // the runtime copy is exactly as loaded — a scope change alone (Runtime → Both)
    // must not rewrite it, or production would ask to confirm a change that is not one
    const runtimeSame =
      runtimeHeld && d.isSecret === d.origSecret && (d.isSecret ? !typed : d.value === d.origValue);

    if (wantRuntime && !runtimeSame) {
      if (runtimeHeld && d.isSecret && !typed) plan.put.push({ key, isSecret: true });
      else if (!runtimeHeld && !typed && d.valueHidden)
        plan.errors.push(`Type the value of ${key} again — a stored secret cannot be copied to the running app`);
      else plan.put.push({ key, value: d.value, isSecret: d.isSecret });
    }
    if (d.inRuntime && (!wantRuntime || renamed)) plan.deleteRuntime.push(d.originalKey!);

    if (wantBuild) {
      if (typed) plan.setBuild.push({ key, value: d.value });
      else if (!buildHeld)
        plan.errors.push(
          d.valueHidden
            ? `Type the value of ${key} again — a stored secret cannot be copied to the build`
            : `${key} needs a value to be a build secret`,
        );
      // held and nothing typed: the stored build secret stays as it is
    }
    if (d.inBuild && (!wantBuild || renamed)) plan.deleteBuild.push(d.originalKey!);
  }
  return plan;
}

/**
 * A row as the server now holds it, after a successful Save. Applied locally
 * because the refetch does not always change what the list was loaded from (a
 * build secret re-set under the same key lists exactly as before), and waiting
 * on it left every saved row looking unsaved.
 */
function committed(d: Draft, canBuild: boolean): Draft {
  if (!d.touched || !d.key.trim()) return d;
  const key = d.key.trim();
  const scope = canBuild ? d.scope : "runtime";
  const runtime = scope !== "build";
  const build = scope !== "runtime";
  const isSecret = runtime ? d.isSecret : true;
  return {
    ...d,
    key,
    originalKey: key,
    scope,
    isSecret,
    inRuntime: runtime,
    inBuild: build,
    // a secret is never shown again once written — the same rule as a reload
    value: isSecret ? "" : d.value,
    valueHidden: isSecret,
    origValue: isSecret ? "" : d.value,
    origSecret: runtime ? d.isSecret : false,
    touched: false,
    scopeTouched: true,
  };
}

const touchesRuntime = (p: Plan) => p.put.length > 0 || p.deleteRuntime.length > 0;

export function EnvVarEditor({
  appId,
  environment,
  vars,
  projectId,
  buildKeys,
  pendingRestart,
  onDeploy,
  deploying,
}: {
  appId: string;
  environment: AppEnvironment;
  vars: AppVar[];
  /** the pipeline the build secrets belong to; null when the app has no build */
  projectId: string | null;
  buildKeys: string[];
  pendingRestart: boolean;
  /**
   * starts the deploy; calls `onStarted` once the server has accepted it.
   * `unsaved` = rows edited but not saved, which leaving the page would lose
   */
  onDeploy: (onStarted: () => void, unsaved: boolean) => void;
  deploying: boolean;
}) {
  const canBuild = !!projectId;
  const [drafts, setDrafts] = useState<Draft[]>(() => toDrafts(vars, buildKeys));
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importScope, setImportScope] = useState<ImportScope>("auto");
  const [saving, setSaving] = useState(false);
  /** the last Save landed and nothing has been edited since — the button says so */
  const [justSaved, setJustSaved] = useState(false);
  // read by the re-seed effect: a refetch landing mid-save must not wipe the draft
  const savingRef = useRef(false);
  /** row awaiting a production delete confirmation */
  const [deleting, setDeleting] = useState<Draft | null>(null);
  /**
   * The deploy was accepted for the values on screen. The banner hides at once
   * rather than waiting on a refetch — a repository app builds first, so the
   * server-side flag can lag the click — and comes back on the next save.
   */
  const [deployStarted, setDeployStarted] = useState(false);
  const put = usePutAppVars();
  const remove = useDeleteAppVar();
  const setSecret = useSetProjectSecret();
  const removeSecret = useDeleteProjectSecret();

  // switching environment (or a save landing) re-seeds the form from the server
  const signature = useMemo(
    () =>
      `${environment.id}:${vars.map((v) => `${v.key}:${v.isSecret}:${v.updatedAt}`).join("|")}#${buildKeys.join("|")}`,
    [environment.id, vars, buildKeys],
  );
  useEffect(() => {
    if (savingRef.current) return;
    setDrafts(toDrafts(vars, buildKeys));
    setReveal({});
    setDeployStarted(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const update = (index: number, patch: Partial<Draft>) => {
    setJustSaved(false);
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch, touched: true } : d)));
  };

  /**
   * An import lands in the DRAFT, not on the server: the imported rows arrive
   * touched and unsaved, so the production confirmation, the key validation and
   * the "only changed rows are sent" rule all still apply exactly as they do to
   * a row somebody typed. A key already in the form is overwritten in place
   * rather than added twice.
   */
  const applyImport = (imported: ImportedVar[]) => {
    setJustSaved(false);
    setDrafts((prev) => {
      const next = [...prev];
      for (const v of imported) {
        const at = next.findIndex((d) => d.key.trim() === v.key);
        const held = at >= 0 ? next[at]! : null;
        const row: Draft = {
          originalKey: held?.originalKey ?? null,
          inRuntime: held?.inRuntime ?? false,
          inBuild: held?.inBuild ?? false,
          key: v.key,
          value: v.value,
          isSecret: v.isSecret,
          origValue: held?.origValue ?? "",
          origSecret: held?.origSecret ?? false,
          scope: importedScope(importScope, v.key, canBuild),
          valueHidden: false,
          touched: true,
          scopeTouched: true,
        };
        if (at >= 0) next[at] = row;
        else next.push(row);
      }
      return next;
    });
    setImporting(false);
    toast.success(`${imported.length} value${imported.length === 1 ? "" : "s"} filled in — review, then Save`);
  };

  const changed = drafts.filter((d) => d.touched && d.key.trim().length > 0);
  const invalid = changed.filter((d) => !KEY_RE.test(d.key.trim()));
  const duplicate = (() => {
    const seen = new Set<string>();
    for (const d of drafts) {
      const k = d.key.trim();
      if (!k) continue;
      if (seen.has(k)) return k;
      seen.add(k);
    }
    return null;
  })();
  const plan = planSave(changed, canBuild);

  /** Runtime first (it is the one production guards), then the build store. */
  const save = async (confirmEnvironment?: string) => {
    setSaving(true);
    savingRef.current = true;
    const done: string[] = [];
    try {
      let pendingDeploy = false;
      if (plan.put.length > 0) {
        const result = await put.mutateAsync({
          id: appId,
          envId: environment.id,
          body: { vars: plan.put, confirmEnvironment },
        });
        pendingDeploy = result.pendingRestart;
        done.push(`${result.updated} for the running app`);
      }
      for (const key of plan.deleteRuntime) {
        await remove.mutateAsync({ id: appId, envId: environment.id, key, confirmEnvironment });
      }
      if (projectId) {
        for (const s of plan.setBuild) await setSecret.mutateAsync({ id: projectId, key: s.key, value: s.value });
        for (const key of plan.deleteBuild) await removeSecret.mutateAsync({ id: projectId, key });
      }
      if (plan.setBuild.length > 0) done.push(`${plan.setBuild.length} for the build`);
      setConfirming(false);
      setDrafts((prev) => prev.map((d) => committed(d, canBuild)));
      setReveal({});
      setJustSaved(true);
      toast.success(
        `Saved${done.length ? ` — ${done.join(", ")}` : ""}${
          pendingDeploy || plan.setBuild.length > 0 ? ". Deploy to apply" : ""
        }`,
      );
    } catch (err) {
      toast.error(
        `${isApiError(err) ? err.message : "Could not save variables"}${
          done.length ? ` — ${done.join(", ")} saved before it stopped` : ""
        }`,
      );
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const submit = () => {
    if (changed.length === 0) return;
    if (invalid.length > 0) {
      toast.error(`"${invalid[0]!.key}" is not a valid variable name`);
      return;
    }
    if (duplicate) {
      toast.error(`${duplicate} is listed twice`);
      return;
    }
    if (plan.errors.length > 0) {
      toast.error(plan.errors[0]!);
      return;
    }
    if (touchesRuntime(plan) && needsConfirmation(environment)) setConfirming(true);
    else void save();
  };

  /**
   * Deleting is immediate — there is no draft state to save — so production
   * asks for its name here rather than at save time. The UI must not type the
   * confirmation on the user's behalf; that would turn the guard into a no-op.
   */
  const deleteRow = async (draft: Draft, confirmEnvironment?: string) => {
    const key = draft.originalKey!;
    try {
      if (draft.inRuntime) await remove.mutateAsync({ id: appId, envId: environment.id, key, confirmEnvironment });
      if (draft.inBuild && projectId) await removeSecret.mutateAsync({ id: projectId, key });
      setDeleting(null);
      toast.success(`${key} removed`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove the variable");
    }
  };

  const requestDelete = (draft: Draft, index: number) => {
    if (!draft.originalKey) {
      // a row that was never saved is just a row: dropping it touches nothing
      setDrafts((prev) => prev.filter((_, i) => i !== index));
      setReveal({});
      return;
    }
    if (draft.inRuntime && needsConfirmation(environment)) setDeleting(draft);
    else
      void (async () => {
        if (
          !(await confirmAction({
            title: `Remove ${draft.originalKey} from ${environment.name}?`,
            description: draft.inBuild
              ? "The application loses this value on its next deploy, and the build loses it for every environment. There is no copy of a secret to restore."
              : "The application loses this value on its next deploy, and there is no copy of a secret to restore.",
            confirmLabel: "Remove variable",
            tone: "danger",
          }))
        )
          return;
        await deleteRow(draft);
      })();
  };

  const busy = saving || remove.isPending || removeSecret.isPending;

  return (
    <div className="space-y-4">
      {pendingRestart && !deployStarted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warn/12 p-3">
          <div className="flex items-center gap-2 text-xs text-warn">
            <AlertCircle className="h-3.5 w-3.5" />
            Saved, but not running yet — {environment.name} still uses the values from its last deploy.
          </div>
          <Button size="xs" disabled={deploying} onClick={() => onDeploy(() => setDeployStarted(true), changed.length > 0)}>
            {deploying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            Deploy now
          </Button>
        </div>
      )}

      <div className="space-y-2">
        {drafts.map((draft, index) => {
          const shown = reveal[index] ?? false;
          // a build secret is always vaulted, so "plain" would be a promise we do not keep
          const forcedSecret = draft.scope === "build";
          const secret = forcedSecret || draft.isSecret;
          const key = draft.key.trim();
          return (
            <div key={`${draft.originalKey ?? "new"}-${index}`} className="flex flex-wrap items-center gap-2">
              <Input
                value={draft.key}
                placeholder="DATABASE_URL"
                className={cn("w-full font-mono text-xs sm:w-56", key && !KEY_RE.test(key) && "border-error")}
                onChange={(e) =>
                  update(index, {
                    key: e.target.value,
                    ...(draft.scopeTouched ? {} : { scope: suggestedScope(e.target.value.trim(), canBuild) }),
                  })
                }
              />
              <Input
                value={draft.value}
                type={secret && !shown ? "password" : "text"}
                placeholder={draft.valueHidden && draft.originalKey ? "•••••••• (unchanged)" : "value"}
                className="min-w-48 flex-1 font-mono text-xs"
                onChange={(e) => update(index, { value: e.target.value })}
              />
              <VarScopeToggle
                value={draft.scope}
                canBuild={canBuild}
                onChange={(scope) => update(index, { scope, scopeTouched: true })}
              />
              <Button
                variant={secret ? "outline" : "ghost"}
                size="xs"
                disabled={forcedSecret}
                className={cn(
                  "w-14",
                  secret && "border-transparent bg-warn/12 text-warn hover:bg-warn/20 hover:text-warn",
                )}
                onClick={() => update(index, { isSecret: !draft.isSecret })}
                title={
                  forcedSecret
                    ? "A build secret is always stored in the vault"
                    : secret
                      ? "Stored in the vault"
                      : "Stored in plain text"
                }
              >
                {secret ? "secret" : "plain"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={!secret}
                onClick={() => setReveal((prev) => ({ ...prev, [index]: !shown }))}
                title={shown ? "Hide what you typed" : "Show what you typed"}
              >
                {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-fg-subtle hover:text-error"
                disabled={busy}
                onClick={() => requestDelete(draft, index)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        })}

        {drafts.length === 0 && (
          <EmptyState
            icon={<KeyRound />}
            title={`No variables in ${environment.name} yet`}
            description="Add one, or copy them from another environment."
            className="py-8"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setJustSaved(false);
            setDrafts((prev) => [
              ...prev,
              {
                originalKey: null,
                key: "",
                value: "",
                isSecret: false,
                origValue: "",
                origSecret: false,
                scope: "runtime",
                inRuntime: false,
                inBuild: false,
                valueHidden: false,
                touched: true,
                scopeTouched: false,
              },
            ]);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add variable
        </Button>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <FileUp className="h-3.5 w-3.5" />
          Import file
        </Button>
        {justSaved && changed.length === 0 ? (
          <span className="inline-flex h-8 items-center gap-1.5 px-2 text-xs text-ok">
            <Check className="h-3.5 w-3.5" />
            Saved
          </span>
        ) : (
          <Button size="sm" disabled={changed.length === 0 || busy} onClick={submit}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Saving…" : "Save"}
            {changed.length > 0 && !saving && (
              <span className="rounded-full bg-background/15 px-1.5 text-[11px] tabular-nums">{changed.length}</span>
            )}
          </Button>
        )}
        {needsConfirmation(environment) && touchesRuntime(plan) && (
          <span className="text-[11px] text-fg-subtle">This is production — you will be asked to confirm.</span>
        )}
      </div>

      {/* .env · application.properties · application.yml · appsettings.json →
          draft rows. Parsed in the browser; nothing is stored until Save. */}
      <ConfigImportDialog
        open={importing}
        onOpenChange={setImporting}
        onImport={applyImport}
        existingKeys={drafts.map((d) => d.key.trim()).filter(Boolean)}
        destination={environment.name}
        extra={canBuild && <ImportScopePicker value={importScope} onChange={setImportScope} />}
      />

      <ConfirmEnvironmentDialog
        environment={environment}
        open={confirming}
        pending={saving}
        title={`Change ${environment.name}?`}
        description={`${plan.put.length + plan.deleteRuntime.length} variable${
          plan.put.length + plan.deleteRuntime.length === 1 ? "" : "s"
        } will change on the environment that serves your users.`}
        confirmLabel="Save changes"
        onConfirm={(typed) => void save(typed)}
        onOpenChange={setConfirming}
      />

      <ConfirmEnvironmentDialog
        environment={environment}
        open={deleting !== null}
        pending={busy}
        title={`Remove ${deleting?.originalKey} from ${environment.name}?`}
        description={
          deleting?.inBuild
            ? "The application loses this value on its next deploy, and the build loses it for every environment. There is no copy of a secret to restore."
            : "The application loses this value on its next deploy, and there is no copy of a secret to restore."
        }
        confirmLabel="Remove variable"
        onConfirm={(typed) => deleting && void deleteRow(deleting, typed)}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </div>
  );
}
